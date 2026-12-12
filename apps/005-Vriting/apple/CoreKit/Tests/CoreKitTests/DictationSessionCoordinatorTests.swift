import Foundation
import Testing
@testable import CoreKit

@MainActor
final class StubAudioCapture: AudioCapturing {
    var capturedAudio = CapturedAudio(data: Data("RIFF-sample".utf8), mimeType: "audio/wav", duration: 1.5)
    var startError: Error?
    private(set) var startCount = 0
    private(set) var stopCount = 0
    private(set) var cancelCount = 0
    private var levelHandler: (@Sendable (Float) -> Void)?

    func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws {
        if let startError { throw startError }
        startCount += 1
        levelHandler = onLevelUpdate
    }

    func emitLevel(_ level: Float) {
        levelHandler?(level)
    }

    func stopCapture() async throws -> CapturedAudio {
        stopCount += 1
        levelHandler = nil
        return capturedAudio
    }

    func cancelCapture() async {
        cancelCount += 1
        levelHandler = nil
    }
}

final class StubGeminiGenerator: StructuredOutputGenerating, @unchecked Sendable {
    struct RequestRecord: Equatable, Sendable {
        let audio: CapturedAudio
        let presetID: UUID
        let presetName: String
        let targetLanguage: TargetLanguage
        let modelID: String
        let mode: SessionMode
        let translationTargetLanguage: TranslationTargetLanguage
        let dictionaryEntries: [DictionaryEntry]

        var sessionMode: SessionMode { mode }
    }

    private let lock = NSLock()
    private var queuedResults: [Result<String, Error>] = []
    private var queuedAskAIResults: [Result<AskAIResult, Error>] = []
    private(set) var requests: [RequestRecord] = []
    private(set) var askAIRequests: [(audio: CapturedAudio, modelID: String, dictionaryEntries: [DictionaryEntry])] = []

    func enqueue(_ result: Result<String, Error>) {
        lock.lock()
        queuedResults.append(result)
        lock.unlock()
    }

    func enqueueAskAI(_ result: Result<AskAIResult, Error>) {
        lock.lock()
        queuedAskAIResults.append(result)
        lock.unlock()
    }

    func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String,
        sessionMode: SessionMode,
        translationTargetLanguage: TranslationTargetLanguage?
    ) async throws -> String {
        try await generateStructuredOutput(
            audio: audio,
            preset: preset,
            targetLanguage: targetLanguage,
            modelID: modelID,
            mode: sessionMode,
            translationTargetLanguage: translationTargetLanguage ?? .traditionalChinese,
            dictionaryEntries: []
        )
    }

    func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String,
        mode: SessionMode,
        translationTargetLanguage: TranslationTargetLanguage,
        dictionaryEntries: [DictionaryEntry]
    ) async throws -> String {
        let next: Result<String, Error> = lock.withLock {
            requests.append(RequestRecord(
                audio: audio,
                presetID: preset.id,
                presetName: preset.name,
                targetLanguage: targetLanguage,
                modelID: modelID,
                mode: mode,
                translationTargetLanguage: translationTargetLanguage,
                dictionaryEntries: dictionaryEntries
            ))
            return queuedResults.isEmpty ? .success("Structured result") : queuedResults.removeFirst()
        }
        return try next.get()
    }

    func generateAskAI(
        audio: CapturedAudio,
        modelID: String,
        dictionaryEntries: [DictionaryEntry]
    ) async throws -> AskAIResult {
        let next: Result<AskAIResult, Error> = lock.withLock {
            askAIRequests.append((audio: audio, modelID: modelID, dictionaryEntries: dictionaryEntries))
            if !queuedAskAIResults.isEmpty {
                return queuedAskAIResults.removeFirst()
            }
            if !queuedResults.isEmpty {
                return queuedResults.removeFirst().map { AskAIResponseParser.parse($0) }
            }
            return .success(AskAIResult(question: "Stub Question", answer: "Stub Answer"))
        }
        return try next.get()
    }
}

@MainActor
final class StubTargetInserter: TargetInserting {
    var modeToReturn: DeliveryMode = .pasted
    private(set) var deliveries: [(output: String, restoreClipboard: Bool)] = []

    func deliver(structuredOutput: String, restorePreviousClipboard: Bool) async -> DeliveryMode {
        deliveries.append((structuredOutput, restorePreviousClipboard))
        return modeToReturn
    }
}

@Suite("Slice 4 — DictationSessionCoordinator (End-to-End State Machine, Retry, History & Prompts)")
@MainActor
struct DictationSessionCoordinatorTests {
    private func makeTempAudioStore() throws -> (AudioFileStore, URL) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-tests-\(UUID().uuidString)", isDirectory: true)
        let store = try AudioFileStore(baseDirectory: dir)
        return (store, dir)
    }

    @Test("runs idle -> recording -> processing -> completed -> auto-dismiss idle and saves HistoryEntry")
    func endToEndHappyPath() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueue(.success("- Action item 1\n- Action item 2"))
        let inserter = StubTargetInserter()
        inserter.modeToReturn = .pasted

        var observedStates: [DictationSessionState] = []
        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        coordinator.onStateChange = { state in
            observedStates.append(state)
        }

        // 1. First toggle starts recording
        await coordinator.toggleDictationSession()
        #expect(capture.startCount == 1)
        #expect(coordinator.state == .recording(audioLevel: 0, activePrompt: .builtInDefault))

        // Live audio level update
        capture.emitLevel(0.75)
        await Task.yield()
        #expect(coordinator.state == .recording(audioLevel: 0.75, activePrompt: .builtInDefault))

        // 2. Second toggle stops recording, calls Gemini, delivers, saves HistoryEntry, and auto-dismisses
        await coordinator.toggleDictationSession()
        #expect(capture.stopCount == 1)
        #expect(inserter.deliveries.count == 1)
        #expect(inserter.deliveries[0].output == "- Action item 1\n- Action item 2")
        #expect(inserter.deliveries[0].restoreClipboard == false)
        #expect(coordinator.state == .idle)

        let sawProcessing = observedStates.contains { $0.isProcessing }
        let sawCompleted = observedStates.contains {
            if case .completed(.pasted, "- Action item 1\n- Action item 2") = $0 { return true }
            return false
        }
        #expect(sawProcessing)
        #expect(sawCompleted)

        let history = try repo.fetchHistoryEntries()
        #expect(history.count == 1)
        #expect(history[0].structuredOutput == "- Action item 1\n- Action item 2")
        #expect(history[0].deliveryMode == .pasted)
    }

    @Test("saves HistoryEntry even when Target Insertion falls back to clipboard copy")
    func savesHistoryEntryOnClipboardFallback() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueue(.success("Copied output"))
        let inserter = StubTargetInserter()
        inserter.modeToReturn = .copied

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        await coordinator.toggleDictationSession()
        await coordinator.toggleDictationSession()

        let history = try repo.fetchHistoryEntries()
        #expect(history.count == 1)
        #expect(history[0].structuredOutput == "Copied output")
        #expect(history[0].deliveryMode == .copied)
    }

    @Test("cancelling during recording aborts without calling Gemini or saving HistoryEntry")
    func cancelAbortsCleanly() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        let inserter = StubTargetInserter()

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        await coordinator.toggleDictationSession()
        #expect(coordinator.state.isRecording)

        await coordinator.cancelDictationSession()
        #expect(coordinator.state == .idle)
        #expect(capture.cancelCount == 1)
        #expect(generator.requests.isEmpty)
        #expect(inserter.deliveries.isEmpty)
        #expect(try repo.fetchHistoryEntries().isEmpty)
    }

    @Test("switching Active Prompt during recording sends the newly selected preset on stop")
    func switchesActivePromptMidRecording() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let aiPromptPreset = PromptPreset(
            name: "AI Coding Prompt",
            instructions: "Structure the speech into a crisp engineering prompt with Context, Goal, and Constraints."
        )
        try repo.savePromptPreset(aiPromptPreset)

        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueue(.success("## Goal\nBuild Vriting"))
        let inserter = StubTargetInserter()

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        await coordinator.toggleDictationSession()
        try coordinator.selectActivePrompt(id: aiPromptPreset.id)

        if case let .recording(_, activePrompt, _) = coordinator.state {
            #expect(activePrompt.id == aiPromptPreset.id)
        } else {
            Issue.record("Expected recording state with updated active prompt")
        }

        await coordinator.toggleDictationSession()

        #expect(generator.requests.count == 1)
        #expect(generator.requests[0].presetID == aiPromptPreset.id)
        #expect(generator.requests[0].presetName == "AI Coding Prompt")
    }

    @Test("persists raw audio as failed HistoryEntry on API failure and replaces it in-place when retry succeeds")
    func failedAudioPersistenceAndInPlaceRetry() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueue(.failure(GeminiClientError.httpError(statusCode: 503, message: "Service unavailable")))
        generator.enqueue(.success("Recovered structured output"))
        let inserter = StubTargetInserter()
        inserter.modeToReturn = .pasted

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        // 1. Trigger dictation that fails
        await coordinator.toggleDictationSession()
        await coordinator.toggleDictationSession()

        guard case let .failed(maybeFailedID, errorMsg) = coordinator.state,
              let failedID = maybeFailedID
        else {
            Issue.record("Expected failed state with persisted HistoryEntry ID, got \(coordinator.state)")
            return
        }
        #expect(errorMsg.contains("503"))

        let entriesAfterFailure = try repo.fetchHistoryEntries()
        #expect(entriesAfterFailure.count == 1)
        #expect(entriesAfterFailure[0].id == failedID)
        #expect(entriesAfterFailure[0].isFailed == true)

        let audioURL = try #require(entriesAfterFailure[0].failedAudioFileURL)
        #expect(FileManager.default.fileExists(atPath: audioURL.path))

        // 2. Retry from History (deliverViaTargetInsertion: false) replaces entry in-place
        await coordinator.retryFailedEntry(id: failedID, deliverViaTargetInsertion: false)

        let entriesAfterRetry = try repo.fetchHistoryEntries()
        #expect(entriesAfterRetry.count == 1)
        #expect(entriesAfterRetry[0].id == failedID)
        #expect(entriesAfterRetry[0].isFailed == false)
        #expect(entriesAfterRetry[0].structuredOutput == "Recovered structured output")
        #expect(inserter.deliveries.isEmpty)
        #expect(!FileManager.default.fileExists(atPath: audioURL.path))
    }

    @Test("retry from Pill Overlay also delivers via Target Insertion and dismisses overlay")
    func retryFromPillOverlayDeliversOutput() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueue(.failure(GeminiClientError.networkFailure("Offline")))
        generator.enqueue(.success("Immediate retry output"))
        let inserter = StubTargetInserter()
        inserter.modeToReturn = .copied

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        await coordinator.toggleDictationSession()
        await coordinator.toggleDictationSession()

        guard case let .failed(maybeFailedID, _) = coordinator.state,
              let failedID = maybeFailedID
        else {
            Issue.record("Expected failed state with persisted HistoryEntry ID")
            return
        }

        await coordinator.retryFailedEntry(id: failedID, deliverViaTargetInsertion: true)

        #expect(inserter.deliveries.count == 1)
        #expect(inserter.deliveries[0].output == "Immediate retry output")
        #expect(coordinator.state == .idle)

        let entries = try repo.fetchHistoryEntries()
        #expect(entries.count == 1)
        #expect(entries[0].structuredOutput == "Immediate retry output")
        #expect(entries[0].deliveryMode == .copied)
    }

    @Test("deleting active custom preset falls back Active Prompt to built-in default and protects built-in deletion")
    func promptPresetManagementAndFallback() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let custom = PromptPreset(name: "Meeting Notes", instructions: "Summarize into meeting action items.")
        try repo.savePromptPreset(custom)

        var prefs = try repo.loadPreferences()
        prefs.activePromptID = custom.id
        try repo.savePreferences(prefs)

        try repo.deletePromptPreset(id: custom.id)

        let reloadedPrefs = try repo.loadPreferences()
        #expect(reloadedPrefs.activePromptID == PromptPreset.builtInDefaultID)

        #expect(throws: StorageRepositoryError.cannotDeleteBuiltInPreset) {
            try repo.deletePromptPreset(id: PromptPreset.builtInDefaultID)
        }
    }

    @Test("editing and deleting History Entries persists changes and cleans up failed audio files")
    func editAndDeleteHistoryEntries() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let entry = HistoryEntry.completed(
            promptPresetID: PromptPreset.builtInDefaultID,
            promptPresetName: PromptPreset.builtInDefault.name,
            targetLanguage: .english,
            modelID: "gemini-4-hydrogen",
            structuredOutput: "Original output",
            deliveryMode: .pasted
        )
        try repo.saveHistoryEntry(entry)

        let updated = try repo.updateHistoryEntryOutput(id: entry.id, structuredOutput: "Manually edited output")
        #expect(updated.structuredOutput == "Manually edited output")
        #expect(try repo.fetchHistoryEntry(id: entry.id)?.structuredOutput == "Manually edited output")

        let failedID = UUID()
        let audioURL = try audioStore.persistAudio(CapturedAudio(data: Data([1, 2, 3, 4]), mimeType: "audio/wav", duration: 1), for: failedID)
        let failedEntry = HistoryEntry.failed(
            id: failedID,
            promptPresetID: PromptPreset.builtInDefaultID,
            promptPresetName: PromptPreset.builtInDefault.name,
            targetLanguage: .english,
            modelID: "gemini-4-hydrogen",
            audioFilePath: audioURL.path,
            audioMimeType: "audio/wav",
            errorMessage: "Timeout"
        )
        try repo.saveHistoryEntry(failedEntry)
        #expect(FileManager.default.fileExists(atPath: audioURL.path))

        try repo.deleteHistoryEntry(id: failedID)
        #expect(try repo.fetchHistoryEntry(id: failedID) == nil)
        #expect(!FileManager.default.fileExists(atPath: audioURL.path))
    }

    @Test("tracks SessionMode across toggleDictationSession(mode:), stopActiveSession(), and saved HistoryEntry")
    func tracksSessionModeAcrossLifecycleAndStopActiveSession() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueue(.success("Translated hello"))
        let inserter = StubTargetInserter()

        var observedStates: [DictationSessionState] = []
        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        coordinator.onStateChange = { observedStates.append($0) }

        await coordinator.toggleDictationSession(mode: .translate)
        #expect(coordinator.state.activeRecordingMode == .translate)
        #expect(coordinator.state.presentationKey.contains("translate"))

        await coordinator.stopActiveSession()
        #expect(coordinator.state == .idle)
        #expect(observedStates.contains(where: { state in
            if case let .processing(_, mode) = state { return mode == .translate }
            return false
        }))

        let entries = try repo.fetchHistoryEntries()
        #expect(entries.count == 1)
        #expect(entries[0].sessionMode == .translate)
        #expect(entries[0].translationTargetLanguage != nil)

        // Start Ask AI and cancel cleanly
        await coordinator.toggleDictationSession(mode: .askAI)
        #expect(coordinator.state.activeRecordingMode == .askAI)
        await coordinator.cancelDictationSession()
        #expect(coordinator.state == .idle)
        #expect(coordinator.state.activeRecordingMode == nil)
    }

    @Test("forwards saved Dictionary entries to generator across Dictate, Translate, and Ask AI modes")
    func forwardsSavedDictionaryEntriesAcrossAllSessionModes() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let entry1 = DictionaryEntry(term: "Antigravity", note: "保留英文", source: .manual)
        let entry2 = DictionaryEntry(term: "Vriting", note: "產品名稱", source: .auto)
        try repo.saveDictionaryEntry(entry1)
        try repo.saveDictionaryEntry(entry2)

        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        let inserter = StubTargetInserter()

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        for mode in SessionMode.allCases {
            generator.enqueue(.success("Output for \(mode.rawValue)"))
            await coordinator.toggleDictationSession(mode: mode)
            await coordinator.stopActiveSession()
        }

        #expect(generator.requests.count == 2)
        #expect(generator.requests.map(\.mode) == [.dictate, .translate])
        for request in generator.requests {
            #expect(Set(request.dictionaryEntries.map(\.term)) == Set(["Antigravity", "Vriting"]))
        }
        #expect(generator.askAIRequests.count == 1)
        #expect(Set(generator.askAIRequests[0].dictionaryEntries.map(\.term)) == Set(["Antigravity", "Vriting"]))
    }

    @Test("Ask AI session skips Target Insertion, emits AskAIResult, persists HistoryEntry with question and answer, and returns to idle")
    func askAISessionSkipsTargetInsertionEmitsResultAndSavesHistory() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueueAskAI(.success(AskAIResult(question: "今天的天氣如何？", answer: "台北晴時多雲，氣溫 **24°C**。")))
        let inserter = StubTargetInserter()

        var emittedResults: [AskAIResult] = []
        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        coordinator.onAskAIResult = { emittedResults.append($0) }

        await coordinator.toggleDictationSession(mode: .askAI)
        #expect(coordinator.state.activeRecordingMode == .askAI)

        await coordinator.stopActiveSession()

        #expect(coordinator.state == .idle)
        #expect(inserter.deliveries.isEmpty)
        #expect(generator.askAIRequests.count == 1)
        #expect(generator.requests.isEmpty)
        #expect(emittedResults.count == 1)
        #expect(emittedResults[0].question == "今天的天氣如何？")
        #expect(emittedResults[0].answer == "台北晴時多雲，氣溫 **24°C**。")

        let entries = try repo.fetchHistoryEntries()
        #expect(entries.count == 1)
        #expect(entries[0].sessionMode == .askAI)
        #expect(entries[0].askAIQuestion == "今天的天氣如何？")
        #expect(entries[0].structuredOutput == "台北晴時多雲，氣溫 **24°C**。")
        #expect(entries[0].deliveryMode == nil)
        #expect(entries[0].promptPresetID == nil)
        #expect(entries[0].promptPresetName == "Ask AI")
    }

    @Test("retrying a failed Ask AI HistoryEntry re-runs Ask AI, emits Answer Panel result, and skips Target Insertion")
    func askAIFailedRetryReRunsAskAIAndEmitsAnswerPanelResult() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueueAskAI(.failure(GeminiClientError.networkFailure("Timed out")))
        generator.enqueueAskAI(.success(AskAIResult(question: "SwiftData 怎麼做 migration？", answer: "使用 `VersionedSchema` 與 `SchemaMigrationPlan`。")))
        let inserter = StubTargetInserter()

        var emittedResults: [AskAIResult] = []
        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        coordinator.onAskAIResult = { emittedResults.append($0) }

        await coordinator.toggleDictationSession(mode: .askAI)
        await coordinator.stopActiveSession()

        guard case let .failed(maybeFailedID, _) = coordinator.state,
              let failedID = maybeFailedID
        else {
            Issue.record("Expected failed state for Ask AI session")
            return
        }
        #expect(emittedResults.isEmpty)
        #expect(inserter.deliveries.isEmpty)

        // Retry (even with deliverViaTargetInsertion: true from Pill Overlay) must still skip Target Insertion and emit Answer Panel
        await coordinator.retryFailedEntry(id: failedID, deliverViaTargetInsertion: true)

        #expect(inserter.deliveries.isEmpty)
        #expect(coordinator.state == .idle)
        #expect(emittedResults.count == 1)
        #expect(emittedResults[0].question == "SwiftData 怎麼做 migration？")
        #expect(emittedResults[0].answer == "使用 `VersionedSchema` 與 `SchemaMigrationPlan`。")

        let entries = try repo.fetchHistoryEntries()
        #expect(entries.count == 1)
        #expect(entries[0].id == failedID)
        #expect(entries[0].isFailed == false)
        #expect(entries[0].sessionMode == .askAI)
        #expect(entries[0].askAIQuestion == "SwiftData 怎麼做 migration？")
        #expect(entries[0].structuredOutput == "使用 `VersionedSchema` 與 `SchemaMigrationPlan`。")
        #expect(entries[0].deliveryMode == nil)
    }

    @Test("Ask AI treats [[NO_SPEECH]] response as noSpeechDetected without emitting Answer Panel or saving HistoryEntry")
    func askAINoSpeechSentinelDoesNotEmitAnswer() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueueAskAI(.success(AskAIResult(question: "Voice Question", answer: PromptAssembler.noSpeechSentinel)))
        let inserter = StubTargetInserter()

        var emittedResults: [AskAIResult] = []
        var sawNoSpeech = false
        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        coordinator.onAskAIResult = { emittedResults.append($0) }
        coordinator.onStateChange = { state in
            if case .noSpeechDetected = state { sawNoSpeech = true }
        }

        await coordinator.toggleDictationSession(mode: .askAI)
        await coordinator.stopActiveSession()

        #expect(sawNoSpeech == true)
        #expect(coordinator.state == .idle)
        #expect(emittedResults.isEmpty)
        #expect(inserter.deliveries.isEmpty)
        #expect(try repo.fetchHistoryEntries().isEmpty)
    }

    @Test("Translate session passes sessionMode and mid-recording selectTranslationTargetLanguage persists and is used on submit")
    func translateSessionSendsModeAndUpdatedTargetLanguageOnMidRecordingSwitch() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        var initialPrefs = try repo.loadPreferences()
        initialPrefs.translationTargetLanguage = .english
        try repo.savePreferences(initialPrefs)

        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueue(.success("안녕하세요"))
        let inserter = StubTargetInserter()
        inserter.modeToReturn = .pasted

        var notifiedPreferences: [UserPreferences] = []
        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        coordinator.onPreferencesDidChange = { notifiedPreferences.append($0) }

        await coordinator.toggleDictationSession(mode: .translate)
        #expect(coordinator.state.activeRecordingMode == .translate)

        try coordinator.selectTranslationTargetLanguage(.korean)
        #expect(try repo.loadPreferences().translationTargetLanguage == .korean)
        #expect(notifiedPreferences.last?.translationTargetLanguage == .korean)

        await coordinator.stopActiveSession()

        #expect(generator.requests.count == 1)
        #expect(generator.requests[0].sessionMode == .translate)
        #expect(generator.requests[0].translationTargetLanguage == .korean)
        #expect(inserter.deliveries.count == 1)
        #expect(inserter.deliveries[0].output == "안녕하세요")

        let entries = try repo.fetchHistoryEntries()
        #expect(entries.count == 1)
        #expect(entries[0].sessionMode == .translate)
        #expect(entries[0].translationTargetLanguage == .korean)
        #expect(entries[0].promptPresetID == nil)
        #expect(entries[0].promptPresetName == "Translate")
        #expect(entries[0].structuredOutput == "안녕하세요")
        #expect(entries[0].deliveryMode == .pasted)
    }

    @Test("retrying a failed Translate HistoryEntry restores .translate mode and original TranslationTargetLanguage even after preferences change")
    func failedTranslateEntryRetryRestoresOriginalTargetLanguageAndDeliversViaTargetInsertion() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        var prefs = try repo.loadPreferences()
        prefs.translationTargetLanguage = .french
        try repo.savePreferences(prefs)

        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueue(.failure(GeminiClientError.httpError(statusCode: 503, message: "Backend busy")))
        generator.enqueue(.success("Bonjour tout le monde"))
        let inserter = StubTargetInserter()
        inserter.modeToReturn = .pasted

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        // 1. Trigger Translate session that fails
        await coordinator.toggleDictationSession(mode: .translate)
        await coordinator.stopActiveSession()

        guard case let .failed(maybeFailedID, _) = coordinator.state,
              let failedID = maybeFailedID
        else {
            Issue.record("Expected failed state with persisted HistoryEntry ID, got \(coordinator.state)")
            return
        }

        let failedEntry = try #require(try repo.fetchHistoryEntry(id: failedID))
        #expect(failedEntry.isFailed == true)
        #expect(failedEntry.sessionMode == .translate)
        #expect(failedEntry.translationTargetLanguage == .french)
        #expect(failedEntry.failedAudioFileURL != nil)

        // 2. Change current preferences to a different language before retrying
        try coordinator.selectTranslationTargetLanguage(.german)
        #expect(try repo.loadPreferences().translationTargetLanguage == .german)

        // 3. Retry from Pill Overlay (deliverViaTargetInsertion: true)
        await coordinator.retryFailedEntry(id: failedID, deliverViaTargetInsertion: true)

        #expect(generator.requests.count == 2)
        #expect(generator.requests[1].sessionMode == .translate)
        #expect(generator.requests[1].translationTargetLanguage == .french)
        #expect(inserter.deliveries.count == 1)
        #expect(inserter.deliveries[0].output == "Bonjour tout le monde")
        #expect(coordinator.state == .idle)

        let promoted = try #require(try repo.fetchHistoryEntry(id: failedID))
        #expect(promoted.isFailed == false)
        #expect(promoted.sessionMode == .translate)
        #expect(promoted.translationTargetLanguage == .french)
        #expect(promoted.promptPresetID == nil)
        #expect(promoted.promptPresetName == "Translate")
        #expect(promoted.structuredOutput == "Bonjour tout le monde")
        #expect(promoted.deliveryMode == .pasted)
    }

    @Test("retrying a failed Translate HistoryEntry with nil translationTargetLanguage falls back to current preferences")
    func failedTranslateEntryWithNilLanguageFallsBackToPreferencesOnRetry() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        var prefs = try repo.loadPreferences()
        prefs.translationTargetLanguage = .spanish
        try repo.savePreferences(prefs)

        let entryID = UUID()
        let audioURL = try audioStore.persistAudio(
            CapturedAudio(data: Data("RIFF-fallback".utf8), mimeType: "audio/wav", duration: 1.0),
            for: entryID
        )
        let legacyFailedTranslate = HistoryEntry.failed(
            id: entryID,
            promptPresetID: nil,
            promptPresetName: SessionMode.translate.displayName,
            targetLanguage: .auto,
            modelID: prefs.modelID,
            audioFilePath: audioURL.path,
            audioMimeType: "audio/wav",
            errorMessage: "Timeout",
            sessionMode: .translate,
            translationTargetLanguage: nil
        )
        try repo.saveHistoryEntry(legacyFailedTranslate)

        let generator = StubGeminiGenerator()
        generator.enqueue(.success("Hola mundo"))
        let inserter = StubTargetInserter()
        inserter.modeToReturn = .copied

        let coordinator = try DictationSessionCoordinator(
            audioCapture: StubAudioCapture(),
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        await coordinator.retryFailedEntry(id: entryID, deliverViaTargetInsertion: true)

        #expect(generator.requests.count == 1)
        #expect(generator.requests[0].sessionMode == .translate)
        #expect(generator.requests[0].translationTargetLanguage == .spanish)
        #expect(inserter.deliveries.count == 1)
        #expect(inserter.deliveries[0].output == "Hola mundo")
    }
}
