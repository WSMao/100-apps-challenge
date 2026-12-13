import AppKit
import CoreKit
import Foundation
import Testing
@testable import VritingMacApp

@MainActor
private final class MockAudioCapture: AudioCapturing {
    var audioToReturn = CapturedAudio(data: Data("RIFF-mac-test".utf8), mimeType: "audio/wav", duration: 1.0)
    private var levelCallback: (@Sendable (Float) -> Void)?

    func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws {
        levelCallback = onLevelUpdate
    }

    func emitLevel(_ level: Float) {
        levelCallback?(level)
    }

    func stopCapture() async throws -> CapturedAudio {
        levelCallback = nil
        return audioToReturn
    }

    func cancelCapture() async {
        levelCallback = nil
    }
}

@MainActor
private final class MockAudioPlayer: AudioPlaying {
    private(set) var playingURL: URL?
    private(set) var playCallCount = 0
    private(set) var stopCallCount = 0
    private var finishCallback: (@MainActor () -> Void)?

    func play(url: URL, onFinish: @escaping @MainActor () -> Void) throws {
        playCallCount += 1
        playingURL = url
        finishCallback = onFinish
    }

    func stop() {
        stopCallCount += 1
        playingURL = nil
        finishCallback = nil
    }

    func finishPlayback() {
        playingURL = nil
        let cb = finishCallback
        finishCallback = nil
        cb?()
    }
}

@MainActor
private final class MockClipboard: ClipboardAccessing {
    private(set) var changeCount = 0
    var lastWritten: String?
    func snapshot() -> ClipboardSnapshot { ClipboardSnapshot(items: []) }
    func writeString(_ text: String) {
        lastWritten = text
        changeCount += 1
    }
    func restore(_ snapshot: ClipboardSnapshot) {
        changeCount += 1
    }
}

@MainActor
private final class MockTargetInserter: TargetInserting {
    var mode: DeliveryMode = .pasted
    func deliver(structuredOutput: String, restorePreviousClipboard: Bool) async -> DeliveryMode {
        mode
    }
}

final class MockGenerator: StructuredOutputGenerating, @unchecked Sendable {
    struct RequestRecord: Equatable, Sendable {
        let sessionMode: SessionMode
        let translationTargetLanguage: TranslationTargetLanguage?
    }

    private let lock = NSLock()
    private var results: [Result<String, Error>] = []
    private(set) var requests: [RequestRecord] = []

    func enqueue(_ result: Result<String, Error>) {
        lock.withLock { results.append(result) }
    }

    func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String,
        sessionMode: SessionMode,
        translationTargetLanguage: TranslationTargetLanguage?
    ) async throws -> String {
        let next: Result<String, Error> = lock.withLock {
            requests.append(RequestRecord(
                sessionMode: sessionMode,
                translationTargetLanguage: translationTargetLanguage
            ))
            return results.isEmpty ? .success("Mock output") : results.removeFirst()
        }
        return try next.get()
    }
}

@Suite("Slice 5 — VritingAppModel, Menu Bar Status & Runtime Configuration")
@MainActor
struct VritingAppModelTests {
    @Test("MenuBarStatusPresentation maps each DictationSessionState to clear icon and status label")
    func menuBarStatusReflectsSessionState() {
        let idle = MenuBarStatusPresentation(state: .idle)
        let recording = MenuBarStatusPresentation(state: .recording(audioLevel: 0.4, activePrompt: .builtInDefault))
        let processing = MenuBarStatusPresentation(state: .processing(activePrompt: .builtInDefault))
        let failed = MenuBarStatusPresentation(state: .failed(historyEntryID: UUID(), errorMessage: "Network down"))

        #expect(idle.symbolName != recording.symbolName)
        #expect(recording.statusTitle.contains("Recording"))
        #expect(processing.statusTitle.contains("Processing"))
        #expect(failed.statusTitle.contains("Failed"))
        #expect(recording.canCancel == true)
        #expect(idle.canCancel == false)
    }

    @Test("RuntimeConfiguration resolves build-time Info.plist key or environment fallback and ignores placeholder")
    func resolvesAPIKeySecurely() {
        let fromPlist = RuntimeConfiguration.resolve(
            infoDictionary: ["GEMINI_API_KEY": "real-key-123"],
            environment: [:]
        )
        #expect(fromPlist.gemini.isConfigured == true)
        #expect(fromPlist.gemini.apiKey == "real-key-123")

        let placeholder = RuntimeConfiguration.resolve(
            infoDictionary: ["GEMINI_API_KEY": "your_gemini_api_key_here"],
            environment: [:]
        )
        #expect(placeholder.gemini.isConfigured == false)

        let unexpandedBuildVar = RuntimeConfiguration.resolve(
            infoDictionary: ["GEMINI_API_KEY": "$(GEMINI_API_KEY)"],
            environment: ["GEMINI_API_KEY": "env-key-456"]
        )
        #expect(unexpandedBuildVar.gemini.isConfigured == true)
        #expect(unexpandedBuildVar.gemini.apiKey == "env-key-456")
    }

    @Test("app model supports History copy, edit, failed audio play/stop, delete, and Prompt Preset CRUD")
    func managesHistoryAudioPlaybackAndPromptPresets() async throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-mac-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = MockAudioCapture()
        let generator = MockGenerator()
        let inserter = MockTargetInserter()
        let clipboard = MockClipboard()
        let player = MockAudioPlayer()

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: clipboard,
            audioPlayer: player,
            isAPIKeyConfigured: true
        )

        // 1. Trigger a failed session to verify failed audio play/stop and retry
        generator.enqueue(.failure(GeminiClientError.networkFailure("Offline")))
        await appModel.toggleDictationSession()
        capture.emitLevel(0.6)
        await Task.yield()
        #expect((appModel.waveformSamples.last ?? 0) >= 0.45)

        await appModel.toggleDictationSession()
        #expect(appModel.historyEntries.count == 1)
        let failedEntry = appModel.historyEntries[0]
        #expect(failedEntry.isFailed == true)

        // Play and stop raw audio
        appModel.togglePlayback(for: failedEntry)
        #expect(player.playCallCount == 1)
        #expect(appModel.playingEntryID == failedEntry.id)

        appModel.togglePlayback(for: failedEntry)
        #expect(player.stopCallCount >= 1)
        #expect(appModel.playingEntryID == nil)

        // Retry failed entry in-place
        generator.enqueue(.success("Retried structured text"))
        await appModel.retryHistoryEntry(failedEntry.id)
        #expect(appModel.historyEntries.count == 1)
        #expect(appModel.historyEntries[0].structuredOutput == "Retried structured text")

        // Copy & Edit completed entry
        appModel.copyHistoryEntry(appModel.historyEntries[0])
        #expect(clipboard.lastWritten == "Retried structured text")

        appModel.updateHistoryEntryOutput(id: failedEntry.id, newOutput: "Edited text")
        #expect(appModel.historyEntries[0].structuredOutput == "Edited text")

        // Create, select, edit, and delete a custom Prompt Preset
        let created = try appModel.savePromptPreset(
            id: nil,
            name: "Slack Update",
            instructions: "Turn into concise team bullet points."
        )
        #expect(appModel.promptPresets.contains(where: { $0.id == created.id }))

        appModel.selectActivePrompt(id: created.id)
        #expect(appModel.activePrompt.id == created.id)

        var menuUpdateCount = 0
        appModel.onMenuNeedsUpdate = { menuUpdateCount += 1 }
        appModel.updateModelID("gemini-4-neon")
        appModel.updateTargetLanguage(.traditionalChinese)
        #expect(menuUpdateCount == 1)
        appModel.updateRestorePreviousClipboard(true)
        appModel.updateGlobalShortcut(.keyCombo(keyCode: 49, modifiers: [.option], keyLabel: "Space"))
        #expect(appModel.preferences.modelID == "gemini-4-neon")
        #expect(appModel.preferences.targetLanguage == .traditionalChinese)
        #expect(appModel.preferences.restorePreviousClipboard == true)
        #expect(appModel.preferences.globalShortcut.displayLabel == "⌥Space")

        appModel.deletePromptPreset(id: created.id)
        #expect(appModel.activePrompt.id == PromptPreset.builtInDefaultID)

        // Delete History Entry
        appModel.deleteHistoryEntry(id: failedEntry.id)
        #expect(appModel.historyEntries.isEmpty)
    }

    @Test("app model manages independent per-mode shortcuts, translation target language, and multi-mode sessions")
    func managesMultiModeShortcutsAndSessionModes() async throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-mac-modes-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = MockAudioCapture()
        let generator = MockGenerator()
        let inserter = MockTargetInserter()
        let clipboard = MockClipboard()
        let player = MockAudioPlayer()

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: clipboard,
            audioPlayer: player,
            isAPIKeyConfigured: true
        )

        var capturedShortcuts: ModeShortcuts?
        appModel.onModeShortcutsChange = { capturedShortcuts = $0 }

        #expect(appModel.preferences.shortcut(for: .dictate) == .fnKey)
        #expect(appModel.preferences.shortcut(for: .translate) == .fnShift)
        #expect(appModel.preferences.shortcut(for: .askAI) == .fnSpace)

        let customTranslate = GlobalShortcut.keyCombo(keyCode: 17, modifiers: [.command, .shift], keyLabel: "T")
        appModel.updateShortcut(customTranslate, for: .translate)
        #expect(appModel.preferences.translateShortcut == customTranslate)
        #expect(capturedShortcuts?.translate == customTranslate)

        appModel.resetShortcutToDefault(for: .translate)
        #expect(appModel.preferences.translateShortcut == .fnShift)

        appModel.updateTranslationTargetLanguage(.japanese)
        #expect(appModel.preferences.translationTargetLanguage == .japanese)

        // Start Translate session and stop via stopActiveSession()
        generator.enqueue(.success("こんにちは"))
        await appModel.toggleDictationSession(mode: .translate)
        #expect(appModel.sessionState.activeRecordingMode == .translate)
        #expect(appModel.menuBarPresentation.statusTitle.contains("Translate"))

        await appModel.stopActiveSession()
        #expect(appModel.sessionState == .idle)
        #expect(appModel.historyEntries.first?.sessionMode == .translate)
        #expect(appModel.historyEntries.first?.translationTargetLanguage == .japanese)
    }

    @Test("app model manages Dictionary add, edit, delete, search, and source filter transitions")
    func managesDictionaryEntriesSearchAndSourceFilter() throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-mac-dict-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let coordinator = try DictationSessionCoordinator(
            audioCapture: MockAudioCapture(),
            generator: MockGenerator(),
            targetInserter: MockTargetInserter(),
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: MockClipboard(),
            audioPlayer: MockAudioPlayer(),
            isAPIKeyConfigured: true
        )

        #expect(appModel.dictionaryEntries.isEmpty)
        #expect(appModel.dictionarySourceFilter == .all)
        #expect(appModel.dictionarySearchQuery.isEmpty)

        // Add manual and auto entries
        let manual = try appModel.saveDictionaryEntry(
            id: nil,
            term: "Antigravity",
            note: "保留英文不翻譯"
        )
        let auto = try appModel.saveDictionaryEntry(
            id: nil,
            term: "Gemini Interactions API",
            note: "Google 新版生成式 API",
            source: .auto
        )
        #expect(appModel.dictionaryEntries.count == 2)
        #expect(appModel.filteredDictionaryEntries.count == 2)

        // Source filter transitions
        appModel.dictionarySourceFilter = .auto
        #expect(appModel.filteredDictionaryEntries.map(\.id) == [auto.id])

        appModel.dictionarySourceFilter = .manual
        #expect(appModel.filteredDictionaryEntries.map(\.id) == [manual.id])

        appModel.dictionarySourceFilter = .all
        #expect(appModel.filteredDictionaryEntries.count == 2)

        // Search query transitions (term and note, case-insensitive)
        appModel.dictionarySearchQuery = "google"
        #expect(appModel.filteredDictionaryEntries.map(\.id) == [auto.id])

        appModel.dictionarySearchQuery = "anti"
        #expect(appModel.filteredDictionaryEntries.map(\.id) == [manual.id])

        appModel.dictionarySearchQuery = ""
        #expect(appModel.filteredDictionaryEntries.count == 2)

        // Edit existing entry preserves id and source
        let edited = try appModel.saveDictionaryEntry(
            id: manual.id,
            term: "Vriting",
            note: "產品名稱，勿拼成 Writing"
        )
        #expect(edited.id == manual.id)
        #expect(edited.source == .manual)
        #expect(appModel.dictionaryEntries.first(where: { $0.id == manual.id })?.term == "Vriting")

        // Blank term rejected
        #expect(throws: StorageRepositoryError.invalidDictionaryTerm) {
            try appModel.saveDictionaryEntry(id: nil, term: "   ", note: nil)
        }

        // Delete entry
        appModel.deleteDictionaryEntry(id: auto.id)
        #expect(appModel.dictionaryEntries.map(\.id) == [manual.id])
    }

    @Test("Ask AI updates Answer Panel state without touching clipboard, supports explicit copy/replace/dismiss, and retries into Answer Panel")
    func askAIManagesAnswerPanelAndClipboardSafety() async throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-mac-askai-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = MockAudioCapture()
        let generator = MockGenerator()
        let inserter = MockTargetInserter()
        let clipboard = MockClipboard()
        let player = MockAudioPlayer()

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: clipboard,
            audioPlayer: player,
            isAPIKeyConfigured: true
        )

        var shownResults: [AskAIResult] = []
        var dismissCount = 0
        appModel.onShowAnswerPanel = { shownResults.append($0) }
        appModel.onDismissAnswerPanel = { dismissCount += 1 }

        // 1. First Ask AI session
        generator.enqueue(.success("[[QUESTION]]\n今天的美股狀況如何？\n[[ANSWER]]\n美股休市，**標普 500** 上漲 0.28%。"))
        await appModel.toggleDictationSession(mode: .askAI)
        #expect(appModel.sessionState.activeRecordingMode == .askAI)

        await appModel.stopActiveSession()
        #expect(appModel.sessionState == .idle)
        #expect(clipboard.changeCount == 0)
        #expect(clipboard.lastWritten == nil)
        #expect(appModel.activeAnswerPanelResult?.question == "今天的美股狀況如何？")
        #expect(appModel.activeAnswerPanelResult?.answer == "美股休市，**標普 500** 上漲 0.28%。")
        #expect(shownResults.count == 1)
        #expect(appModel.historyEntries.first?.sessionMode == .askAI)
        #expect(appModel.historyEntries.first?.askAIQuestion == "今天的美股狀況如何？")

        // 2. Explicit user copy actions write to clipboard only on click
        appModel.copyAskAIQuestion()
        #expect(clipboard.changeCount == 1)
        #expect(clipboard.lastWritten == "今天的美股狀況如何？")

        appModel.copyAskAIAnswer()
        #expect(clipboard.changeCount == 2)
        #expect(clipboard.lastWritten == "美股休市，**標普 500** 上漲 0.28%。")

        // 3. Second Ask AI session replaces Answer Panel content cleanly without touching clipboard
        generator.enqueue(.success("[[QUESTION]]\nSwift 6 有什麼新特性？\n[[ANSWER]]\n嚴格並行檢查。"))
        await appModel.toggleDictationSession(mode: .askAI)
        await appModel.stopActiveSession()
        #expect(clipboard.changeCount == 2)
        #expect(shownResults.count == 2)
        #expect(appModel.activeAnswerPanelResult?.question == "Swift 6 有什麼新特性？")
        #expect(appModel.activeAnswerPanelResult?.answer == "嚴格並行檢查。")

        // 4. Dismiss clears state and invokes callback
        appModel.dismissAnswerPanel()
        #expect(appModel.activeAnswerPanelResult == nil)
        #expect(dismissCount == 1)

        // 5. Failed Ask AI retry from History opens Answer Panel without touching clipboard
        generator.enqueue(.failure(GeminiClientError.networkFailure("Offline")))
        await appModel.toggleDictationSession(mode: .askAI)
        await appModel.stopActiveSession()
        let failedEntry = try #require(appModel.historyEntries.first(where: { $0.isFailed }))
        #expect(failedEntry.sessionMode == .askAI)

        generator.enqueue(.success("[[QUESTION]]\n重試問題\n[[ANSWER]]\n重試回答"))
        await appModel.retryHistoryEntry(failedEntry.id)
        #expect(clipboard.changeCount == 2)
        #expect(appModel.activeAnswerPanelResult?.question == "重試問題")
        #expect(appModel.activeAnswerPanelResult?.answer == "重試回答")
        #expect(shownResults.count == 3)
    }

    @Test("switching TranslationTargetLanguage mid-recording updates preferences, submits new language, and failed Translate retry preserves original language")
    func switchingTranslationTargetLanguageMidRecordingAndRetryingFailedTranslate() async throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-mac-translate-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = MockAudioCapture()
        let generator = MockGenerator()
        let inserter = MockTargetInserter()
        let clipboard = MockClipboard()
        let player = MockAudioPlayer()

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: clipboard,
            audioPlayer: player,
            isAPIKeyConfigured: true
        )

        var menuUpdates = 0
        appModel.onMenuNeedsUpdate = { menuUpdates += 1 }
        appModel.updateTranslationTargetLanguage(.english)

        // 1. Start Translate session and switch language mid-recording from English -> Traditional Chinese
        generator.enqueue(.success("你好，世界"))
        await appModel.toggleDictationSession(mode: .translate)
        #expect(appModel.sessionState.activeRecordingMode == .translate)

        appModel.updateTranslationTargetLanguage(.traditionalChinese)
        #expect(appModel.preferences.translationTargetLanguage == .traditionalChinese)
        #expect(try repo.loadPreferences().translationTargetLanguage == .traditionalChinese)
        #expect(menuUpdates >= 2)

        await appModel.stopActiveSession()
        #expect(generator.requests.last == .init(sessionMode: .translate, translationTargetLanguage: .traditionalChinese))
        #expect(appModel.historyEntries.first?.sessionMode == .translate)
        #expect(appModel.historyEntries.first?.translationTargetLanguage == .traditionalChinese)

        // 2. Failed Translate session retains original language on retry from Pill Overlay
        appModel.updateTranslationTargetLanguage(.french)
        generator.enqueue(.failure(GeminiClientError.networkFailure("Offline")))
        generator.enqueue(.success("Salut"))

        await appModel.toggleDictationSession(mode: .translate)
        await appModel.stopActiveSession()

        guard case let .failed(maybeID, _) = appModel.sessionState, let failedID = maybeID else {
            Issue.record("Expected failed state with saved entry ID")
            return
        }

        // Switch preference to German before retrying; retry must still use French
        appModel.updateTranslationTargetLanguage(.german)
        await appModel.retryFromPillOverlay(entryID: failedID)

        #expect(generator.requests.last == .init(sessionMode: .translate, translationTargetLanguage: .french))
        let retried = appModel.historyEntries.first(where: { $0.id == failedID })
        #expect(retried?.isFailed == false)
        #expect(retried?.sessionMode == .translate)
        #expect(retried?.translationTargetLanguage == .french)
        #expect(retried?.structuredOutput == "Salut")
    }

    @Test("app model filters HistoryEntry list by All, Dictate, Translate, and Ask AI including legacy Phase 1 entries")
    func filtersHistoryEntriesBySessionMode() throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-mac-hist-filter-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)

        // Legacy Phase 1 entry (uses default sessionMode = .dictate)
        let legacyDictate = HistoryEntry.completed(
            createdAt: Date(timeIntervalSince1970: 1_700_000_001),
            promptPresetID: PromptPreset.builtInDefaultID,
            promptPresetName: PromptPreset.builtInDefault.name,
            targetLanguage: .auto,
            modelID: UserPreferences.defaultModelID,
            structuredOutput: "Legacy Phase 1 dictation entry.",
            deliveryMode: .pasted
        )
        let translateEntry = HistoryEntry.completed(
            createdAt: Date(timeIntervalSince1970: 1_700_000_002),
            promptPresetID: nil,
            promptPresetName: SessionMode.translate.displayName,
            targetLanguage: .auto,
            modelID: UserPreferences.defaultModelID,
            structuredOutput: "Translated English output.",
            deliveryMode: .pasted,
            sessionMode: .translate,
            translationTargetLanguage: .english
        )
        let askAIEntry = HistoryEntry.completed(
            createdAt: Date(timeIntervalSince1970: 1_700_000_003),
            promptPresetID: nil,
            promptPresetName: SessionMode.askAI.displayName,
            targetLanguage: .auto,
            modelID: UserPreferences.defaultModelID,
            structuredOutput: "S&P 500 rose 0.28%.",
            deliveryMode: nil,
            sessionMode: .askAI,
            askAIQuestion: "How is the US stock market today?"
        )
        let failedTranslate = HistoryEntry.failed(
            createdAt: Date(timeIntervalSince1970: 1_700_000_004),
            promptPresetID: nil,
            promptPresetName: SessionMode.translate.displayName,
            targetLanguage: .auto,
            modelID: UserPreferences.defaultModelID,
            audioFilePath: tempDir.appendingPathComponent("failed.wav").path,
            audioMimeType: "audio/wav",
            errorMessage: "Timed out",
            sessionMode: .translate,
            translationTargetLanguage: .japanese
        )

        try repo.saveHistoryEntry(legacyDictate)
        try repo.saveHistoryEntry(translateEntry)
        try repo.saveHistoryEntry(askAIEntry)
        try repo.saveHistoryEntry(failedTranslate)

        let coordinator = try DictationSessionCoordinator(
            audioCapture: MockAudioCapture(),
            generator: MockGenerator(),
            targetInserter: MockTargetInserter(),
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: MockClipboard(),
            audioPlayer: MockAudioPlayer(),
            isAPIKeyConfigured: true
        )

        #expect(HistoryModeFilter.allCases == [.all, .dictate, .translate, .askAI])
        #expect(HistoryModeFilter.allCases.map(\.displayLabel) == ["All", "Dictate", "Translate", "Ask AI"])
        #expect(appModel.historyModeFilter == .all)
        #expect(appModel.filteredHistoryEntries.count == 4)

        appModel.historyModeFilter = .dictate
        #expect(appModel.filteredHistoryEntries.map(\.id) == [legacyDictate.id])

        appModel.historyModeFilter = .translate
        #expect(appModel.filteredHistoryEntries.map(\.id) == [failedTranslate.id, translateEntry.id])

        appModel.historyModeFilter = .askAI
        #expect(appModel.filteredHistoryEntries.map(\.id) == [askAIEntry.id])

        appModel.historyModeFilter = .all
        #expect(appModel.filteredHistoryEntries.count == 4)

        // Legacy Phase 1 entry supports full Copy / Edit / Delete under Dictate filter
        appModel.historyModeFilter = .dictate
        let visibleLegacy = try #require(appModel.filteredHistoryEntries.first)
        #expect(HistoryEntryPresentation(entry: visibleLegacy).accentTone == .dictateBlue)

        appModel.copyHistoryEntry(visibleLegacy)
        #expect(appModel.copiedEntryID == visibleLegacy.id)

        appModel.updateHistoryEntryOutput(id: visibleLegacy.id, newOutput: "Edited legacy entry.")
        #expect(appModel.filteredHistoryEntries.first?.structuredOutput == "Edited legacy entry.")

        appModel.deleteHistoryEntry(id: visibleLegacy.id)
        #expect(appModel.filteredHistoryEntries.isEmpty)
    }

    @Test("retrying failed entries from History restores original Session Mode behavior across Dictate, Translate, and Ask AI")
    func retriesFailedEntriesAcrossAllThreeModesFromHistory() async throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-mac-hist-retry-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = MockAudioCapture()
        let generator = MockGenerator()
        let inserter = MockTargetInserter()
        let clipboard = MockClipboard()
        let player = MockAudioPlayer()

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: clipboard,
            audioPlayer: player,
            isAPIKeyConfigured: true
        )

        var shownAnswers: [AskAIResult] = []
        appModel.onShowAnswerPanel = { shownAnswers.append($0) }

        // 1. Create failed Dictate entry
        generator.enqueue(.failure(GeminiClientError.networkFailure("Dictate offline")))
        await appModel.toggleDictationSession(mode: .dictate)
        await appModel.stopActiveSession()

        // 2. Create failed Translate entry targeting Japanese
        appModel.updateTranslationTargetLanguage(.japanese)
        generator.enqueue(.failure(GeminiClientError.networkFailure("Translate offline")))
        await appModel.toggleDictationSession(mode: .translate)
        await appModel.stopActiveSession()

        // 3. Create failed Ask AI entry
        generator.enqueue(.failure(GeminiClientError.networkFailure("Ask AI offline")))
        await appModel.toggleDictationSession(mode: .askAI)
        await appModel.stopActiveSession()

        #expect(appModel.historyEntries.count == 3)
        let failedDictate = try #require(appModel.historyEntries.first(where: { $0.sessionMode == .dictate }))
        let failedTranslate = try #require(appModel.historyEntries.first(where: { $0.sessionMode == .translate }))
        let failedAskAI = try #require(appModel.historyEntries.first(where: { $0.sessionMode == .askAI }))

        // Change Translate preference to Korean before retrying to prove original Japanese is preserved
        appModel.updateTranslationTargetLanguage(.korean)

        // Retry Dictate from History
        generator.enqueue(.success("Retried dictate output"))
        await appModel.retryHistoryEntry(failedDictate.id)
        appModel.historyModeFilter = .dictate
        #expect(appModel.filteredHistoryEntries.count == 1)
        #expect(appModel.filteredHistoryEntries.first?.isFailed == false)
        #expect(appModel.filteredHistoryEntries.first?.structuredOutput == "Retried dictate output")
        #expect(generator.requests.last == .init(sessionMode: .dictate, translationTargetLanguage: nil))

        // Retry Translate from History -> preserves original Japanese
        generator.enqueue(.success("こんにちは世界"))
        await appModel.retryHistoryEntry(failedTranslate.id)
        appModel.historyModeFilter = .translate
        #expect(appModel.filteredHistoryEntries.count == 1)
        #expect(appModel.filteredHistoryEntries.first?.isFailed == false)
        #expect(appModel.filteredHistoryEntries.first?.translationTargetLanguage == .japanese)
        #expect(appModel.filteredHistoryEntries.first?.structuredOutput == "こんにちは世界")
        #expect(generator.requests.last == .init(sessionMode: .translate, translationTargetLanguage: .japanese))

        // Retry Ask AI from History -> opens Answer Panel without touching clipboard
        generator.enqueue(.success("[[QUESTION]]\nSwift 6 亮點？\n[[ANSWER]]\n嚴格並行安全。"))
        await appModel.retryHistoryEntry(failedAskAI.id)
        appModel.historyModeFilter = .askAI
        #expect(appModel.filteredHistoryEntries.count == 1)
        #expect(appModel.filteredHistoryEntries.first?.isFailed == false)
        #expect(appModel.filteredHistoryEntries.first?.askAIQuestion == "Swift 6 亮點？")
        #expect(appModel.filteredHistoryEntries.first?.structuredOutput == "嚴格並行安全。")
        #expect(shownAnswers.count == 1)
        #expect(appModel.activeAnswerPanelResult?.question == "Swift 6 亮點？")
        #expect(clipboard.changeCount == 0)

        // Copy on Ask AI entry copies clean answer text
        let completedAskAI = try #require(appModel.filteredHistoryEntries.first)
        appModel.copyHistoryEntry(completedAskAI)
        #expect(clipboard.lastWritten == "嚴格並行安全。")
    }
}

@Suite("Slice 6 — PillOverlayPanel Non-Activating Focus Safety & Positioning")
@MainActor
struct PillOverlayPanelTests {
    @Test("PillOverlayPanel is borderless, floating, and strictly non-activating so it never steals cursor focus")
    func panelIsNonActivatingAndFloating() {
        let panel = PillOverlayPanel(contentRect: NSRect(x: 0, y: 0, width: 320, height: 56))

        #expect(panel.styleMask.contains(.nonactivatingPanel))
        #expect(panel.styleMask.contains(.borderless))
        #expect(panel.canBecomeKey == false)
        #expect(panel.canBecomeMain == false)
        #expect(panel.isFloatingPanel == true)
        #expect(panel.isOpaque == false)
        #expect(panel.acceptsMouseMovedEvents == true)
    }

    @Test("bottom-center positioning locks origin.y across variable widths and expanded upward menu heights")
    func computesBottomCenterFrameCorrectly() {
        let visibleFrame = NSRect(x: 0, y: 64, width: 1440, height: 811)

        let narrow = PillOverlayLayout.bottomCenterFrame(
            panelSize: NSSize(width: 200, height: 70),
            inVisibleFrame: visibleFrame,
            bottomMargin: 28
        )
        let wide = PillOverlayLayout.bottomCenterFrame(
            panelSize: NSSize(width: 380, height: 70),
            inVisibleFrame: visibleFrame,
            bottomMargin: 28
        )
        let expandedMenu = PillOverlayLayout.bottomCenterFrame(
            panelSize: NSSize(width: 260, height: 240),
            inVisibleFrame: visibleFrame,
            bottomMargin: 28
        )

        #expect(narrow.origin.x == 620)
        #expect(wide.origin.x == 530)
        #expect(expandedMenu.origin.x == 590)
        #expect(narrow.origin.y == 92)
        #expect(wide.origin.y == 92)
        #expect(expandedMenu.origin.y == 92)
    }
}
