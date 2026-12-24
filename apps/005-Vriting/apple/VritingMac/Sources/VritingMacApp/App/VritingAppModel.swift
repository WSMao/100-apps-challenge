import Combine
import CoreKit
import Foundation

public enum HistoryModeFilter: String, CaseIterable, Identifiable, Equatable, Sendable {
    case all
    case dictate
    case translate
    case askAI

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .all:
            return "All"
        case .dictate:
            return "Dictate"
        case .translate:
            return "Translate"
        case .askAI:
            return "Ask AI"
        }
    }

    public var sessionMode: SessionMode? {
        switch self {
        case .all:
            return nil
        case .dictate:
            return .dictate
        case .translate:
            return .translate
        case .askAI:
            return .askAI
        }
    }
}

public enum DictionarySourceFilter: String, CaseIterable, Identifiable, Equatable, Sendable {
    case all
    case auto
    case manual

    public var id: String { rawValue }

    public var displayLabel: String {
        switch self {
        case .all:
            return "All"
        case .auto:
            return "✦ Auto-added"
        case .manual:
            return "✎ Manually-added"
        }
    }

    public var entrySource: DictionaryEntrySource? {
        switch self {
        case .all:
            return nil
        case .auto:
            return .auto
        case .manual:
            return .manual
        }
    }
}

@MainActor
public final class VritingAppModel: ObservableObject {
    public static let waveformBarCount = 20

    @Published public private(set) var sessionState: DictationSessionState = .idle
    @Published public private(set) var waveformSamples: [Float] = Array(repeating: 0.08, count: waveformBarCount)
    @Published public private(set) var historyEntries: [HistoryEntry] = []
    @Published public var historyModeFilter: HistoryModeFilter = .all
    @Published public private(set) var promptPresets: [PromptPreset] = []
    @Published public private(set) var dictionaryEntries: [DictionaryEntry] = []
    @Published public var dictionarySearchQuery: String = ""
    @Published public var dictionarySourceFilter: DictionarySourceFilter = .all
    @Published public private(set) var preferences: UserPreferences = UserPreferences()
    @Published public private(set) var playingEntryID: UUID?
    @Published public private(set) var retryingEntryIDs: Set<UUID> = []
    @Published public private(set) var copiedEntryID: UUID?
    @Published public private(set) var activeAnswerPanelResult: AskAIResult?
    @Published public var recordingShortcutMode: SessionMode? = nil {
        didSet {
            let capturing = recordingShortcutMode != nil
            if isRecordingShortcut != capturing {
                isRecordingShortcut = capturing
            }
        }
    }
    @Published public var isRecordingShortcut: Bool = false {
        didSet {
            if !isRecordingShortcut && recordingShortcutMode != nil {
                recordingShortcutMode = nil
            }
            onShortcutCaptureStateChange?(isRecordingShortcut)
        }
    }
    @Published public var isAccessibilityTrusted: Bool = false
    @Published public var isMicrophoneAuthorized: Bool = false
    @Published public var lastErrorMessage: String?

    public let isAPIKeyConfigured: Bool
    public var onSessionStateChange: ((DictationSessionState) -> Void)?
    public var onShortcutChange: ((GlobalShortcut) -> Void)?
    public var onModeShortcutsChange: ((ModeShortcuts) -> Void)?
    public var onShortcutCaptureStateChange: ((Bool) -> Void)?
    public var onMenuNeedsUpdate: (() -> Void)?
    public var onPermissionsRefreshed: (() -> Void)?
    public var onShowAnswerPanel: ((AskAIResult) -> Void)?
    public var onDismissAnswerPanel: (() -> Void)?

    private let coordinator: DictationSessionCoordinator
    private let repository: VritingStorageRepository
    private let clipboard: ClipboardAccessing
    private let audioPlayer: AudioPlaying
    private var copiedBadgeTask: Task<Void, Never>?
    private var smoothedAudioLevel: Float = 0

    public init(
        coordinator: DictationSessionCoordinator,
        repository: VritingStorageRepository,
        clipboard: ClipboardAccessing,
        audioPlayer: AudioPlaying,
        isAPIKeyConfigured: Bool
    ) throws {
        self.coordinator = coordinator
        self.repository = repository
        self.clipboard = clipboard
        self.audioPlayer = audioPlayer
        self.isAPIKeyConfigured = isAPIKeyConfigured

        self.coordinator.onStateChange = { [weak self] newState in
            self?.handleSessionStateChange(newState)
        }
        self.coordinator.onHistoryDidChange = { [weak self] in
            self?.reloadHistory()
        }
        self.coordinator.onPreferencesDidChange = { [weak self] prefs in
            self?.preferences = prefs
            self?.onShortcutChange?(prefs.globalShortcut)
            self?.onModeShortcutsChange?(ModeShortcuts(from: prefs))
        }
        self.coordinator.onAskAIResult = { [weak self] result in
            self?.activeAnswerPanelResult = result
            self?.onShowAnswerPanel?(result)
        }

        try reloadAll()
    }

    public var activePrompt: PromptPreset {
        promptPresets.first(where: { $0.id == preferences.activePromptID })
            ?? promptPresets.first(where: { $0.isBuiltIn })
            ?? .builtInDefault
    }

    public var menuBarPresentation: MenuBarStatusPresentation {
        MenuBarStatusPresentation(state: sessionState)
    }

    public var filteredHistoryEntries: [HistoryEntry] {
        guard let requiredMode = historyModeFilter.sessionMode else {
            return historyEntries
        }
        return historyEntries.filter { $0.sessionMode == requiredMode }
    }

    public var filteredDictionaryEntries: [DictionaryEntry] {
        let trimmedQuery = dictionarySearchQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        let requiredSource = dictionarySourceFilter.entrySource
        return dictionaryEntries.filter { entry in
            if let requiredSource, entry.source != requiredSource {
                return false
            }
            if !trimmedQuery.isEmpty {
                let matchesTerm = entry.term.localizedCaseInsensitiveContains(trimmedQuery)
                let matchesNote = entry.note?.localizedCaseInsensitiveContains(trimmedQuery) ?? false
                return matchesTerm || matchesNote
            }
            return true
        }
    }

    // MARK: - Reloading

    public func reloadAll() throws {
        promptPresets = try repository.fetchPromptPresets()
        preferences = try repository.loadPreferences()
        historyEntries = try repository.fetchHistoryEntries()
        dictionaryEntries = try repository.fetchDictionaryEntries()
    }

    public func reloadDictionary() {
        do {
            dictionaryEntries = try repository.fetchDictionaryEntries()
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    public func reloadHistory() {
        do {
            historyEntries = try repository.fetchHistoryEntries()
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    // MARK: - Dictation Session Controls

    public func toggleDictationSession(mode: SessionMode = .dictate) async {
        await coordinator.toggleDictationSession(mode: mode)
    }

    public func stopActiveSession() async {
        await coordinator.stopActiveSession()
    }

    public func cancelDictationSession() async {
        await coordinator.cancelDictationSession()
    }

    public func retryFromPillOverlay(entryID: UUID) async {
        await coordinator.retryFailedEntry(id: entryID, deliverViaTargetInsertion: true)
    }

    // MARK: - Answer Panel Controls

    public func dismissAnswerPanel() {
        activeAnswerPanelResult = nil
        onDismissAnswerPanel?()
    }

    public func copyAskAIQuestion() {
        guard let question = activeAnswerPanelResult?.question else { return }
        clipboard.writeString(question)
    }

    public func copyAskAIAnswer() {
        guard let answer = activeAnswerPanelResult?.answer else { return }
        clipboard.writeString(answer)
    }

    // MARK: - History Entry Actions

    public func copyHistoryEntry(_ entry: HistoryEntry) {
        guard let output = entry.structuredOutput else { return }
        clipboard.writeString(output)
        copiedEntryID = entry.id
        copiedBadgeTask?.cancel()
        copiedBadgeTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            guard !Task.isCancelled, let self else { return }
            if self.copiedEntryID == entry.id {
                self.copiedEntryID = nil
            }
        }
    }

    public func updateHistoryEntryOutput(id: UUID, newOutput: String) {
        do {
            _ = try repository.updateHistoryEntryOutput(id: id, structuredOutput: newOutput)
            reloadHistory()
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    public func deleteHistoryEntry(id: UUID) {
        if playingEntryID == id {
            audioPlayer.stop()
            playingEntryID = nil
        }
        do {
            try repository.deleteHistoryEntry(id: id)
            reloadHistory()
            if case let .failed(shownID, _) = sessionState, shownID == id {
                Task { await coordinator.cancelDictationSession() }
            }
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    public func togglePlayback(for entry: HistoryEntry) {
        if playingEntryID == entry.id {
            audioPlayer.stop()
            playingEntryID = nil
            return
        }

        guard let audioURL = entry.failedAudioFileURL else { return }
        do {
            try audioPlayer.play(url: audioURL) { [weak self] in
                self?.playingEntryID = nil
            }
            playingEntryID = entry.id
        } catch {
            lastErrorMessage = "Unable to play audio: \(error.localizedDescription)"
            playingEntryID = nil
        }
    }

    public func retryHistoryEntry(_ id: UUID) async {
        guard !retryingEntryIDs.contains(id) else { return }
        if playingEntryID == id {
            audioPlayer.stop()
            playingEntryID = nil
        }
        retryingEntryIDs.insert(id)
        defer { retryingEntryIDs.remove(id) }
        await coordinator.retryFailedEntry(id: id, deliverViaTargetInsertion: false)
    }

    // MARK: - Dictionary Entries

    @discardableResult
    public func saveDictionaryEntry(
        id: UUID?,
        term: String,
        note: String?,
        source: DictionaryEntrySource = .manual
    ) throws -> DictionaryEntry {
        let existing = id.flatMap { targetID in dictionaryEntries.first(where: { $0.id == targetID }) }
        let entry = DictionaryEntry(
            id: existing?.id ?? UUID(),
            term: term,
            note: note,
            source: existing?.source ?? source,
            createdAt: existing?.createdAt ?? Date(),
            updatedAt: Date()
        )
        try repository.saveDictionaryEntry(entry)
        dictionaryEntries = try repository.fetchDictionaryEntries()
        return dictionaryEntries.first(where: { $0.id == entry.id }) ?? entry
    }

    public func deleteDictionaryEntry(id: UUID) {
        do {
            try repository.deleteDictionaryEntry(id: id)
            dictionaryEntries = try repository.fetchDictionaryEntries()
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    // MARK: - Prompt Presets & Preferences

    public func selectActivePrompt(id: UUID) {
        do {
            try coordinator.selectActivePrompt(id: id)
            preferences = try repository.loadPreferences()
            onMenuNeedsUpdate?()
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    @discardableResult
    public func savePromptPreset(id: UUID?, name: String, instructions: String) throws -> PromptPreset {
        let existing = id.flatMap { targetID in promptPresets.first(where: { $0.id == targetID }) }
        let preset = PromptPreset(
            id: existing?.id ?? UUID(),
            name: name,
            instructions: instructions,
            isBuiltIn: existing?.isBuiltIn ?? false,
            createdAt: existing?.createdAt ?? Date(),
            updatedAt: Date()
        )
        try repository.savePromptPreset(preset)
        promptPresets = try repository.fetchPromptPresets()
        coordinator.refreshActivePromptFromStorage()
        onMenuNeedsUpdate?()
        return preset
    }

    public func deletePromptPreset(id: UUID) {
        do {
            try repository.deletePromptPreset(id: id)
            promptPresets = try repository.fetchPromptPresets()
            preferences = try repository.loadPreferences()
            coordinator.refreshActivePromptFromStorage()
            onMenuNeedsUpdate?()
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    public func updateTargetLanguage(_ language: TargetLanguage) {
        updatePreferences { $0.targetLanguage = language }
        onMenuNeedsUpdate?()
    }

    public func updateTranslationTargetLanguage(_ language: TranslationTargetLanguage) {
        do {
            try coordinator.selectTranslationTargetLanguage(language)
            preferences = try repository.loadPreferences()
            onMenuNeedsUpdate?()
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    public func updateModelID(_ modelID: String) {
        let trimmed = modelID.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let normalized = UserPreferences.normalizedModelID(trimmed)
        updatePreferences { $0.modelID = normalized }
    }

    public func updateRestorePreviousClipboard(_ restore: Bool) {
        updatePreferences { $0.restorePreviousClipboard = restore }
    }

    public func updateShortcut(_ shortcut: GlobalShortcut, for mode: SessionMode) {
        updatePreferences { $0.setShortcut(shortcut, for: mode) }
        if mode == .dictate {
            onShortcutChange?(shortcut)
        }
        onModeShortcutsChange?(ModeShortcuts(from: preferences))
    }

    public func resetShortcutToDefault(for mode: SessionMode) {
        updateShortcut(GlobalShortcut.defaultShortcut(for: mode), for: mode)
    }

    public func updateGlobalShortcut(_ shortcut: GlobalShortcut) {
        updateShortcut(shortcut, for: .dictate)
    }

    public func resetGlobalShortcutToDefault() {
        resetShortcutToDefault(for: .dictate)
    }

    // MARK: - Private

    private func updatePreferences(_ mutate: (inout UserPreferences) -> Void) {
        var updated = preferences
        mutate(&updated)
        do {
            try repository.savePreferences(updated)
            preferences = updated
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    private func handleSessionStateChange(_ newState: DictationSessionState) {
        sessionState = newState
        switch newState {
        case let .recording(level, _, _):
            let clamped = max(0.0, min(1.0, level))
            if clamped > smoothedAudioLevel {
                smoothedAudioLevel = smoothedAudioLevel * 0.2 + clamped * 0.8
            } else {
                smoothedAudioLevel = smoothedAudioLevel * 0.65 + clamped * 0.35
            }
            var next = waveformSamples
            if next.count >= Self.waveformBarCount {
                next.removeFirst()
            }
            next.append(max(0.06, smoothedAudioLevel))
            waveformSamples = next
        case .idle, .noSpeechDetected:
            smoothedAudioLevel = 0
            waveformSamples = Array(repeating: 0.08, count: Self.waveformBarCount)
        case .processing, .completed, .failed:
            break
        }
        onSessionStateChange?(newState)
    }
}
