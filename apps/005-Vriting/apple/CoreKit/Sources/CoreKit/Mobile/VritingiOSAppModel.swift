import Combine
import Foundation

@MainActor
public final class VritingiOSAppModel: ObservableObject {
    public static let waveformBarCount = 24

    @Published public private(set) var sessionState: DictationSessionState = .idle
    @Published public private(set) var isHUDPresented: Bool = false
    @Published public private(set) var waveformSamples: [Float] = Array(repeating: 0.08, count: waveformBarCount)
    @Published public private(set) var historyEntries: [HistoryEntry] = []
    @Published public var searchQuery: String = ""
    @Published public private(set) var promptPresets: [PromptPreset] = []
    @Published public private(set) var preferences: UserPreferences = UserPreferences()
    @Published public private(set) var playingEntryID: UUID?
    @Published public private(set) var retryingEntryIDs: Set<UUID> = []
    @Published public private(set) var copiedEntryID: UUID?
    @Published public private(set) var permissions: IOSPermissionsSnapshot = IOSPermissionsSnapshot()
    @Published public private(set) var isExtensionTriggeredSession: Bool = false
    @Published public private(set) var returnToAppOutput: String?
    @Published public private(set) var isBackgroundMicReady: Bool = false
    @Published public private(set) var showsManualReturnBanner: Bool = false
    @Published public var lastErrorMessage: String?

    public let isAPIKeyConfigured: Bool
    public var onSessionCompleted: ((String, Bool) -> Void)?
    public var onSnapshotNeedsPublish: (() -> Void)?

    private let coordinator: DictationSessionCoordinator
    private let repository: VritingStorageRepository
    private let clipboard: ClipboardAccessing
    private let audioPlayer: AudioPlaying
    private let permissionsChecker: IOSPermissionsChecking
    private let handoffCoordinator: HostHandoffCoordinator?
    private let backgroundStandby: BackgroundAudioStandbyControlling?
    private let backgroundTaskExecutor: BackgroundTaskExecuting
    private let previousAppReturner: PreviousAppReturning
    private let heartbeatIntervalNanoseconds: UInt64
    private let standbyIdleTimeoutNanoseconds: UInt64
    private let autoReturnDelayNanoseconds: UInt64
    private var copiedBadgeTask: Task<Void, Never>?
    private var heartbeatTask: Task<Void, Never>?
    private var standbyIdleTask: Task<Void, Never>?
    private var smoothedAudioLevel: Float = 0
    private var lastPublishedPresentationKey: String = ""
    private var pendingCompletionSync = false

    public init(
        audioCapture: AudioCapturing,
        generator: StructuredOutputGenerating,
        repository: VritingStorageRepository,
        audioFileStore: FailedAudioStoring,
        clipboard: ClipboardAccessing,
        audioPlayer: AudioPlaying,
        permissionsChecker: IOSPermissionsChecking,
        handoffCoordinator: HostHandoffCoordinator? = nil,
        backgroundStandby: BackgroundAudioStandbyControlling? = nil,
        backgroundTaskExecutor: BackgroundTaskExecuting? = nil,
        previousAppReturner: PreviousAppReturning? = nil,
        heartbeatIntervalNanoseconds: UInt64 = 10_000_000_000,
        standbyIdleTimeoutNanoseconds: UInt64 = 600_000_000_000,
        autoReturnDelayNanoseconds: UInt64 = 150_000_000,
        isAPIKeyConfigured: Bool,
        autoDismissNanoseconds: UInt64 = 1_600_000_000
    ) throws {
        self.repository = repository
        self.clipboard = clipboard
        self.audioPlayer = audioPlayer
        self.permissionsChecker = permissionsChecker
        self.handoffCoordinator = handoffCoordinator
        let resolvedStandby = backgroundStandby ?? (audioCapture as? BackgroundAudioStandbyControlling)
        self.backgroundStandby = resolvedStandby
        self.backgroundTaskExecutor = backgroundTaskExecutor ?? NoOpBackgroundTaskExecutor()
        self.previousAppReturner = previousAppReturner ?? NoOpPreviousAppReturner()
        self.heartbeatIntervalNanoseconds = heartbeatIntervalNanoseconds
        self.standbyIdleTimeoutNanoseconds = standbyIdleTimeoutNanoseconds
        self.autoReturnDelayNanoseconds = autoReturnDelayNanoseconds
        self.isAPIKeyConfigured = isAPIKeyConfigured

        var mirrorPreferenceProvider: () -> Bool = { true }
        var queueHandler: ((String) -> Bool)?

        let targetInserter = IOSTargetInserter(
            clipboard: clipboard,
            shouldMirrorToPasteboard: { mirrorPreferenceProvider() },
            onQueueForKeyboardInsertion: { output in
                queueHandler?(output) ?? false
            }
        )

        self.coordinator = try DictationSessionCoordinator(
            audioCapture: audioCapture,
            generator: generator,
            targetInserter: targetInserter,
            repository: repository,
            audioFileStore: audioFileStore,
            autoDismissNanoseconds: autoDismissNanoseconds
        )

        mirrorPreferenceProvider = { [weak self] in
            self?.preferences.mirrorOutputToPasteboard ?? true
        }
        queueHandler = { [weak self] output in
            guard let self else { return false }
            let fromExtension = self.isExtensionTriggeredSession
            self.onSessionCompleted?(output, fromExtension)
            if fromExtension {
                self.pendingCompletionSync = true
                self.returnToAppOutput = output
                let heartbeat: Date? = self.isBackgroundMicReady ? Date() : nil
                self.handoffCoordinator?.queuePendingInsertion(
                    structuredOutput: output,
                    activePrompt: self.activePrompt,
                    prompts: self.promptPresets,
                    historyEntries: self.historyEntries,
                    isBackgroundMicReady: self.isBackgroundMicReady,
                    hostHeartbeatAt: heartbeat
                )
            }
            return fromExtension
        }

        self.coordinator.onStateChange = { [weak self] newState in
            self?.handleSessionStateChange(newState)
        }
        self.coordinator.onHistoryDidChange = { [weak self] in
            guard let self else { return }
            self.reloadHistory()
            if !self.pendingCompletionSync {
                self.publishHandoffSnapshot()
                self.onSnapshotNeedsPublish?()
            }
        }
        self.coordinator.onPreferencesDidChange = { [weak self] prefs in
            self?.preferences = prefs
            self?.publishHandoffSnapshot()
            self?.onSnapshotNeedsPublish?()
        }

        try reloadAll()
        refreshPermissions()
        syncActivePromptFromExtensionIfNeeded()
        publishHandoffSnapshot()

        resolvedStandby?.onBackgroundStandbyChanged = { [weak self] active in
            self?.handleStandbyStateChanged(active)
        }

        handoffCoordinator?.startObservingExtensionChanges { [weak self] in
            guard let self else { return }
            self.syncActivePromptFromExtensionIfNeeded()
            if let command = self.handoffCoordinator?.consumeKeyboardCommand() {
                Task { @MainActor [weak self] in
                    await self?.handleKeyboardCommand(command)
                }
            }
            self.clearReturnPromptIfConsumed()
        }
    }

    deinit {
        copiedBadgeTask?.cancel()
        heartbeatTask?.cancel()
        standbyIdleTask?.cancel()
    }

    public var activePrompt: PromptPreset {
        promptPresets.first(where: { $0.id == preferences.activePromptID })
            ?? promptPresets.first(where: { $0.isBuiltIn })
            ?? .builtInDefault
    }

    public var filteredHistoryEntries: [HistoryEntry] {
        let trimmed = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return historyEntries }
        let query = trimmed.lowercased()
        return historyEntries.filter { entry in
            if entry.promptPresetName.lowercased().contains(query) { return true }
            if let output = entry.structuredOutput, output.lowercased().contains(query) { return true }
            if let error = entry.errorMessage, error.lowercased().contains(query) { return true }
            return false
        }
    }

    // MARK: - Reloading

    public func reloadAll() throws {
        promptPresets = try repository.fetchPromptPresets()
        preferences = try repository.loadPreferences()
        historyEntries = try repository.fetchHistoryEntries()
    }

    public func reloadHistory() {
        do {
            historyEntries = try repository.fetchHistoryEntries()
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    // MARK: - Dictation Session Controls

    public func startDictation(presetID: UUID? = nil, fromKeyboardExtension: Bool = false) async {
        guard !sessionState.isRecording && !sessionState.isProcessing else {
            return
        }

        isExtensionTriggeredSession = fromKeyboardExtension
        returnToAppOutput = nil
        showsManualReturnBanner = false
        isHUDPresented = true

        refreshPermissions()
        if permissions.microphone == .notDetermined {
            await requestMicrophonePermission()
        }
        if permissions.microphone == .denied {
            coordinator.reportPreCaptureFailure(
                "Microphone access is denied. Enable Microphone in iOS Settings -> Vriting."
            )
            return
        }

        await coordinator.startDictationSession(presetID: presetID)
    }

    public func stopDictation() async {
        await coordinator.stopDictationSession()
    }

    public func toggleDictation() async {
        if sessionState.isRecording {
            await stopDictation()
        } else if !sessionState.isProcessing {
            await startDictation(presetID: nil, fromKeyboardExtension: false)
        }
    }

    public func cancelDictation() async {
        await coordinator.cancelDictationSession()
        isExtensionTriggeredSession = false
        returnToAppOutput = nil
        showsManualReturnBanner = false
        isHUDPresented = false
    }

    public func handleAudioInterruption() {
        guard sessionState.isRecording else { return }
        coordinator.handleCaptureInterruption()
    }

    public func dismissHUD() {
        if sessionState.isRecording {
            Task { await cancelDictation() }
            return
        }
        if !sessionState.isProcessing {
            isExtensionTriggeredSession = false
            returnToAppOutput = nil
            showsManualReturnBanner = false
            isHUDPresented = false
            if case .failed = sessionState {
                Task { await coordinator.cancelDictationSession() }
            }
        }
    }

    public func retryFailedSessionFromHUD(entryID: UUID) async {
        await coordinator.retryFailedEntry(id: entryID, deliverViaTargetInsertion: true)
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
            publishHandoffSnapshot()
            onSnapshotNeedsPublish?()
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
            publishHandoffSnapshot()
            onSnapshotNeedsPublish?()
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

    // MARK: - Prompt Presets & Settings

    public func selectActivePrompt(id: UUID) {
        do {
            try coordinator.selectActivePrompt(id: id)
            preferences = try repository.loadPreferences()
            publishHandoffSnapshot()
            onSnapshotNeedsPublish?()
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
        publishHandoffSnapshot()
        onSnapshotNeedsPublish?()
        return preset
    }

    public func deletePromptPreset(id: UUID) {
        do {
            try repository.deletePromptPreset(id: id)
            promptPresets = try repository.fetchPromptPresets()
            preferences = try repository.loadPreferences()
            coordinator.refreshActivePromptFromStorage()
            publishHandoffSnapshot()
            onSnapshotNeedsPublish?()
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    public func updateTargetLanguage(_ language: TargetLanguage) {
        updatePreferences { $0.targetLanguage = language }
    }

    public func updateModelID(_ modelID: String) {
        let trimmed = modelID.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let normalized = UserPreferences.normalizedModelID(trimmed)
        updatePreferences { $0.modelID = normalized }
    }

    public func updateMirrorOutputToPasteboard(_ enabled: Bool) {
        updatePreferences { $0.mirrorOutputToPasteboard = enabled }
    }

    // MARK: - Deep Link & Handoff

    @discardableResult
    public func handleIncomingURL(_ url: URL) async -> Bool {
        let parsed = handoffCoordinator?.parseIncomingURL(url) ?? VritingDeepLink.parse(url)
        guard case let .dictate(presetID, _) = parsed else {
            return false
        }

        let resolvedPresetID: UUID?
        if let presetID, promptPresets.contains(where: { $0.id == presetID }) {
            resolvedPresetID = presetID
        } else {
            resolvedPresetID = nil
        }

        if !isBackgroundMicReady {
            _ = await enableBackgroundMicStandby()
        }

        await startDictation(presetID: resolvedPresetID, fromKeyboardExtension: true)
        if sessionState.isRecording {
            if autoReturnDelayNanoseconds > 0 {
                try? await Task.sleep(nanoseconds: autoReturnDelayNanoseconds)
            }
            if sessionState.isRecording {
                let returned = previousAppReturner.returnToPreviousApp()
                showsManualReturnBanner = !returned
            }
        }
        return true
    }

    @discardableResult
    public func enableBackgroundMicStandby() async -> Bool {
        refreshPermissions()
        if permissions.microphone == .notDetermined {
            await requestMicrophonePermission()
        }
        guard permissions.microphone == .granted else {
            lastErrorMessage = "Microphone access is required to keep Stay-in-App Keyboard Mic ready."
            return false
        }
        guard let backgroundStandby else {
            return false
        }

        do {
            try backgroundStandby.enableBackgroundStandby()
            isBackgroundMicReady = true
            startHeartbeatLoop()
            resetStandbyIdleTimerIfNeeded()
            publishHandoffSnapshot()
            onSnapshotNeedsPublish?()
            return true
        } catch {
            lastErrorMessage = error.localizedDescription
            isBackgroundMicReady = false
            return false
        }
    }

    public func disableBackgroundMicStandby() {
        heartbeatTask?.cancel()
        heartbeatTask = nil
        standbyIdleTask?.cancel()
        standbyIdleTask = nil
        backgroundStandby?.disableBackgroundStandby()
        isBackgroundMicReady = false
        handoffCoordinator?.recordHostHeartbeat(nil)
        publishHandoffSnapshot()
        onSnapshotNeedsPublish?()
    }

    public func handleKeyboardCommand(_ command: KeyboardCommand) async {
        resetStandbyIdleTimerIfNeeded()
        switch command.kind {
        case .startDictation:
            let resolvedPresetID = command.presetID.flatMap { targetID in
                promptPresets.contains(where: { $0.id == targetID }) ? targetID : nil
            }
            await startDictation(presetID: resolvedPresetID, fromKeyboardExtension: true)

        case .stopDictation:
            let bgTask = backgroundTaskExecutor.beginTask(named: "VritingBackgroundGemini") {}
            await stopDictation()
            backgroundTaskExecutor.endTask(bgTask)

        case .cancelDictation:
            await cancelDictation()
        }
    }

    public func publishHandoffSnapshot() {
        let heartbeat: Date? = isBackgroundMicReady ? Date() : nil
        if isBackgroundMicReady {
            handoffCoordinator?.recordHostHeartbeat(heartbeat)
        }
        handoffCoordinator?.publishSnapshot(
            sessionState: sessionState,
            activePrompt: activePrompt,
            prompts: promptPresets,
            historyEntries: historyEntries,
            isBackgroundMicReady: isBackgroundMicReady,
            hostHeartbeatAt: heartbeat
        )
    }

    public func syncActivePromptFromExtensionIfNeeded() {
        guard let extensionPromptID = handoffCoordinator?.extensionSelectedPromptID(),
              extensionPromptID != preferences.activePromptID,
              promptPresets.contains(where: { $0.id == extensionPromptID })
        else {
            return
        }
        do {
            try coordinator.selectActivePrompt(id: extensionPromptID)
            preferences = try repository.loadPreferences()
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    public func clearReturnPromptIfConsumed() {
        guard returnToAppOutput != nil,
              handoffCoordinator?.hasPendingInsertion == false
        else {
            return
        }
        returnToAppOutput = nil
        isExtensionTriggeredSession = false
        if case .idle = sessionState {
            isHUDPresented = false
        }
    }

    // MARK: - Permissions

    public func refreshPermissions() {
        permissions = permissionsChecker.currentStatus()
    }

    public func requestMicrophonePermission() async {
        let result = await permissionsChecker.requestMicrophoneAccess()
        permissions.microphone = result
        refreshPermissions()
    }

    public func openSystemSettings() {
        permissionsChecker.openSystemSettings()
    }

    // MARK: - Private

    private func updatePreferences(_ mutate: (inout UserPreferences) -> Void) {
        var updated = preferences
        mutate(&updated)
        do {
            try repository.savePreferences(updated)
            preferences = updated
            publishHandoffSnapshot()
            onSnapshotNeedsPublish?()
        } catch {
            lastErrorMessage = error.localizedDescription
        }
    }

    private func handleSessionStateChange(_ newState: DictationSessionState) {
        sessionState = newState
        switch newState {
        case let .recording(level, _):
            isHUDPresented = true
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
        case .processing:
            isHUDPresented = true
        case .failed, .completed, .noSpeechDetected:
            pendingCompletionSync = false
            isHUDPresented = true
            resetStandbyIdleTimerIfNeeded()
        case .idle:
            pendingCompletionSync = false
            smoothedAudioLevel = 0
            waveformSamples = Array(repeating: 0.08, count: Self.waveformBarCount)
            if returnToAppOutput == nil {
                isHUDPresented = false
            }
        }
        if newState.presentationKey != lastPublishedPresentationKey {
            lastPublishedPresentationKey = newState.presentationKey
            publishHandoffSnapshot()
            onSnapshotNeedsPublish?()
        }
    }

    private func handleStandbyStateChanged(_ active: Bool) {
        guard isBackgroundMicReady != active else { return }
        isBackgroundMicReady = active
        if active {
            startHeartbeatLoop()
            resetStandbyIdleTimerIfNeeded()
        } else {
            heartbeatTask?.cancel()
            heartbeatTask = nil
            standbyIdleTask?.cancel()
            standbyIdleTask = nil
            handoffCoordinator?.recordHostHeartbeat(nil)
        }
        publishHandoffSnapshot()
        onSnapshotNeedsPublish?()
    }

    private func startHeartbeatLoop() {
        heartbeatTask?.cancel()
        let interval = heartbeatIntervalNanoseconds
        guard interval > 0 else { return }
        heartbeatTask = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: interval)
                guard !Task.isCancelled, let self, self.isBackgroundMicReady else { break }
                self.handoffCoordinator?.recordHostHeartbeat(Date())
            }
        }
    }

    private func resetStandbyIdleTimerIfNeeded() {
        standbyIdleTask?.cancel()
        guard isBackgroundMicReady, standbyIdleTimeoutNanoseconds > 0 else {
            standbyIdleTask = nil
            return
        }
        let timeout = standbyIdleTimeoutNanoseconds
        standbyIdleTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: timeout)
            guard !Task.isCancelled, let self, self.isBackgroundMicReady else { return }
            guard !self.sessionState.isRecording && !self.sessionState.isProcessing else {
                self.resetStandbyIdleTimerIfNeeded()
                return
            }
            self.disableBackgroundMicStandby()
        }
    }
}
