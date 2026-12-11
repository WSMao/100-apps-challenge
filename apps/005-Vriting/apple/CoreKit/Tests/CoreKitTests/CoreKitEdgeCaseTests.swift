import Foundation
import Testing
@testable import CoreKit

private struct FailingAudioFileStore: FailedAudioStoring {
    struct PersistError: Error {}
    func persistAudio(_ audio: CapturedAudio, for entryID: UUID) throws -> URL {
        throw PersistError()
    }
    func loadAudio(at url: URL, mimeType: String) throws -> CapturedAudio {
        throw PersistError()
    }
    func removeAudio(at url: URL) {}
}

@MainActor
private final class SuspendingAudioCapture: AudioCapturing {
    private(set) var stopCalls = 0
    private var stopContinuation: CheckedContinuation<CapturedAudio, Error>?

    func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws {}

    func stopCapture() async throws -> CapturedAudio {
        stopCalls += 1
        return try await withCheckedThrowingContinuation { continuation in
            stopContinuation = continuation
        }
    }

    func finishStop(with audio: CapturedAudio) {
        stopContinuation?.resume(returning: audio)
        stopContinuation = nil
    }

    func cancelCapture() async {}
}

@Suite("Edge Cases — Error Paths, Boundaries & Memory Safety")
@MainActor
struct CoreKitEdgeCaseTests {
    private func makeTempAudioStore() throws -> (AudioFileStore, URL) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-edge-\(UUID().uuidString)", isDirectory: true)
        let store = try AudioFileStore(baseDirectory: dir)
        return (store, dir)
    }

    @Test("retry failure keeps failed HistoryEntry and raw audio file intact for subsequent retries")
    func repeatedRetryFailurePreservesRawAudio() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueue(.failure(GeminiClientError.httpError(statusCode: 500, message: "Internal error")))
        generator.enqueue(.failure(GeminiClientError.networkFailure("Still offline")))
        generator.enqueue(.success("Finally succeeded"))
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
        await coordinator.toggleDictationSession()

        guard case let .failed(maybeEntryID, _) = coordinator.state,
              let entryID = maybeEntryID
        else {
            Issue.record("Expected failed state after initial error")
            return
        }

        let audioURL = try #require(try repo.fetchHistoryEntry(id: entryID)?.failedAudioFileURL)

        // First retry also fails — audio file and failed status MUST remain intact
        await coordinator.retryFailedEntry(id: entryID, deliverViaTargetInsertion: false)
        let afterSecondFailure = try #require(try repo.fetchHistoryEntry(id: entryID))
        #expect(afterSecondFailure.isFailed == true)
        #expect(afterSecondFailure.errorMessage?.contains("Still offline") == true)
        #expect(FileManager.default.fileExists(atPath: audioURL.path))

        // Second retry succeeds — replaces entry in-place and removes audio file
        await coordinator.retryFailedEntry(id: entryID, deliverViaTargetInsertion: false)
        let afterRecovery = try #require(try repo.fetchHistoryEntry(id: entryID))
        #expect(afterRecovery.isFailed == false)
        #expect(afterRecovery.structuredOutput == "Finally succeeded")
        #expect(!FileManager.default.fileExists(atPath: audioURL.path))
    }

    @Test("rejects blank PromptPreset name without corrupting existing presets")
    func rejectsBlankPresetName() throws {
        let repo = try SwiftDataStorageRepository.inMemory()

        #expect(throws: StorageRepositoryError.invalidPresetName) {
            try repo.savePromptPreset(PromptPreset(name: "   \n ", instructions: "Do something"))
        }
        #expect(try repo.fetchPromptPresets().count == 1)
    }

    @Test("WAVEncoder handles empty samples and clamps out-of-range PCM values safely")
    func wavEncoderBoundaryValues() {
        let emptyWav = WAVEncoder.encodePCM16Mono(samples: [], sampleRate: 16_000)
        #expect(emptyWav.count == 44)

        let extremeWav = WAVEncoder.encodePCM16Mono(samples: [-2.5, 2.5, 0.0], sampleRate: 16_000)
        #expect(extremeWav.count == 50)
    }

    @Test("GeminiClient throws emptyResponse when model_output text is whitespace-only")
    func rejectsWhitespaceOnlyGeminiResponse() async {
        let stubID = UUID().uuidString
        defer { StubURLProtocol.unregister(id: stubID) }

        StubURLProtocol.register(id: stubID) { request in
            let body = """
            {
              "steps": [
                { "type": "model_output", "content": [{ "type": "text", "text": "   \\n  " }] }
              ]
            }
            """
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (response, Data(body.utf8))
        }

        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubURLProtocol.self]
        config.httpAdditionalHeaders = ["X-Vriting-Test-Stub-ID": stubID]
        let client = GeminiClient(
            configuration: GeminiConfiguration(apiKey: "valid-key"),
            session: URLSession(configuration: config)
        )

        await #expect(throws: GeminiClientError.emptyResponse) {
            try await client.generateStructuredOutput(
                audio: CapturedAudio(data: Data([0, 1]), mimeType: "audio/wav", duration: 0.5),
                preset: .builtInDefault,
                targetLanguage: .auto,
                modelID: "gemini-4-hydrogen"
            )
        }
    }

    @Test("DictationSessionCoordinator does not retain itself across recording and dismissal")
    func coordinatorDeallocatesWithoutRetainCycle() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        let inserter = StubTargetInserter()

        weak var weakCoordinator: DictationSessionCoordinator?
        do {
            let coordinator = try DictationSessionCoordinator(
                audioCapture: capture,
                generator: generator,
                targetInserter: inserter,
                repository: repo,
                audioFileStore: audioStore,
                autoDismissNanoseconds: 0
            )
            weakCoordinator = coordinator
            await coordinator.toggleDictationSession()
            await coordinator.cancelDictationSession()
        }

        #expect(weakCoordinator == nil)
    }

    @Test("microphone capture failure surfaces failed state with nil historyEntryID and saves no phantom entry")
    func captureFailureCreatesNoPhantomHistoryEntry() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        capture.startError = AudioCaptureError.microphonePermissionDenied
        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: StubGeminiGenerator(),
            targetInserter: StubTargetInserter(),
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        await coordinator.toggleDictationSession()

        if case let .failed(entryID, message) = coordinator.state {
            #expect(entryID == nil)
            #expect(message.contains("Microphone"))
        } else {
            Issue.record("Expected failed state, got \(coordinator.state)")
        }
        #expect(try repo.fetchHistoryEntries().isEmpty)
    }

    @Test("DictationSessionState.presentationKey ignores audioLevel ticks and reflects prompt or phase changes")
    func presentationKeyIgnoresAudioLevelTicks() {
        let promptA = PromptPreset.builtInDefault
        let promptB = PromptPreset(id: UUID(), name: "Custom", instructions: "Polish")

        let low = DictationSessionState.recording(audioLevel: 0.1, activePrompt: promptA)
        let high = DictationSessionState.recording(audioLevel: 0.95, activePrompt: promptA)
        let switched = DictationSessionState.recording(audioLevel: 0.95, activePrompt: promptB)
        let processing = DictationSessionState.processing(activePrompt: promptA)

        #expect(low.presentationKey == high.presentationKey)
        #expect(low.presentationKey != switched.presentationKey)
        #expect(low.presentationKey != processing.presentationKey)
    }

    @Test("HistoryEntry.failedAudioFileURL returns nil when audioFilePath is empty")
    func failedAudioFileURLNilForEmptyPath() {
        let entry = HistoryEntry.failed(
            promptPresetID: nil,
            promptPresetName: "Default",
            targetLanguage: .auto,
            modelID: "gemini-4-hydrogen",
            audioFilePath: "",
            audioMimeType: "audio/wav",
            errorMessage: "Disk full"
        )
        #expect(entry.failedAudioFileURL == nil)
    }

    @Test("DictationSessionCoordinator surfaces nil historyEntryID and saves no corrupt entry when local audio persistence fails")
    func diskPersistenceFailureSavesNoCorruptHistoryEntry() async throws {
        let repo = try SwiftDataStorageRepository.inMemory()
        let generator = StubGeminiGenerator()
        generator.enqueue(.failure(GeminiClientError.networkFailure("Offline")))

        let coordinator = try DictationSessionCoordinator(
            audioCapture: StubAudioCapture(),
            generator: generator,
            targetInserter: StubTargetInserter(),
            repository: repo,
            audioFileStore: FailingAudioFileStore(),
            autoDismissNanoseconds: 0
        )

        await coordinator.toggleDictationSession()
        await coordinator.toggleDictationSession()

        if case let .failed(entryID, message) = coordinator.state {
            #expect(entryID == nil)
            #expect(message.contains("Offline"))
        } else {
            Issue.record("Expected failed state, got \(coordinator.state)")
        }
        #expect(try repo.fetchHistoryEntries().isEmpty)
    }

    @Test("DictationSessionCoordinator ignores a concurrent second toggle while stopCapture is awaiting")
    func concurrentDoubleToggleWhileStoppingIsIgnored() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = SuspendingAudioCapture()
        let generator = StubGeminiGenerator()
        generator.enqueue(.success("Clean output"))

        let coordinator = try DictationSessionCoordinator(
            audioCapture: capture,
            generator: generator,
            targetInserter: StubTargetInserter(),
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )

        await coordinator.toggleDictationSession()
        let firstStopTask = Task { @MainActor in
            await coordinator.toggleDictationSession()
        }
        await Task.yield()

        #expect(coordinator.state.isProcessing == true)
        await coordinator.toggleDictationSession()
        #expect(capture.stopCalls == 1)

        capture.finishStop(with: CapturedAudio(data: Data("RIFF".utf8), mimeType: "audio/wav", duration: 1.0))
        await firstStopTask.value
        #expect(generator.requests.count == 1)
    }

    @Test("AudioMetering maps conversational dBFS levels responsively and splits sub-windows")
    func audioMeteringSubWindowsAndDecibels() {
        #expect(AudioMetering.normalizedLevel(fromRMS: 0) == 0)
        #expect(AudioMetering.normalizedLevel(fromRMS: 0.0001) == 0)
        #expect(AudioMetering.normalizedLevel(fromRMS: 0.015) > 0.35)
        #expect(AudioMetering.normalizedLevel(fromRMS: 0.25) > 0.99)
        #expect(AudioMetering.normalizedLevel(fromRMS: 0.3) == 1.0)

        // 100ms @ 48kHz = 4800 samples, with a 25ms speech spike in window #2
        var samples = [Float](repeating: 0.0005, count: 4800)
        for index in 1200..<2400 {
            samples[index] = 0.03
        }
        let levels = samples.withUnsafeBufferPointer {
            AudioMetering.subWindowNormalizedLevels(samples: $0, sampleRate: 48_000)
        }
        #expect(levels.count == 4)
        #expect(levels[0] < 0.1)
        #expect(levels[1] > 0.5)
        #expect(levels[2] < 0.1)
    }

    @Test("AudioMetering.hasSpeechActivity rejects silence or too-short clips and accepts speech")
    func hasSpeechActivityGate() {
        let silent = [Float](repeating: 0.001, count: 16_000)
        #expect(AudioMetering.hasSpeechActivity(samples: silent, sampleRate: 16_000) == false)

        let tooShort = [Float](repeating: 0.05, count: 800) // 0.05s < 0.2s
        #expect(AudioMetering.hasSpeechActivity(samples: tooShort, sampleRate: 16_000) == false)

        var briefSpeech = [Float](repeating: 0.0005, count: 8_000) // 0.5s total
        for index in 1_000..<2_000 {
            briefSpeech[index] = 0.02
        }
        #expect(AudioMetering.hasSpeechActivity(samples: briefSpeech, sampleRate: 16_000) == true)
    }

    @Test("DictationSessionCoordinator skips Gemini and History when local capture detects no speech")
    func localNoSpeechSkipsGeminiAndHistory() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = StubAudioCapture()
        let generator = StubGeminiGenerator()
        let inserter = StubTargetInserter()

        final class NoSpeechCapture: AudioCapturing {
            func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws {}
            func stopCapture() async throws -> CapturedAudio { throw AudioCaptureError.noSpeechDetected }
            func cancelCapture() async {}
        }

        var observedStates: [DictationSessionState] = []
        let coordinator = try DictationSessionCoordinator(
            audioCapture: NoSpeechCapture(),
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        coordinator.onStateChange = { observedStates.append($0) }
        _ = capture

        await coordinator.toggleDictationSession()
        await coordinator.toggleDictationSession()

        #expect(observedStates.contains(.noSpeechDetected))
        #expect(coordinator.state == .idle)
        #expect(generator.requests.isEmpty)
        #expect(inserter.deliveries.isEmpty)
        #expect(try repo.fetchHistoryEntries().isEmpty)
    }

    @Test("DictationSessionCoordinator treats [[NO_SPEECH]] sentinel from Gemini as noSpeechDetected")
    func geminiNoSpeechSentinelSkipsDeliveryAndHistory() async throws {
        let (audioStore, tempDir) = try makeTempAudioStore()
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let generator = StubGeminiGenerator()
        generator.enqueue(.success("[[NO_SPEECH]]"))
        let inserter = StubTargetInserter()

        var observedStates: [DictationSessionState] = []
        let coordinator = try DictationSessionCoordinator(
            audioCapture: StubAudioCapture(),
            generator: generator,
            targetInserter: inserter,
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        coordinator.onStateChange = { observedStates.append($0) }

        await coordinator.toggleDictationSession()
        await coordinator.toggleDictationSession()

        #expect(observedStates.contains(.noSpeechDetected))
        #expect(coordinator.state == .idle)
        #expect(generator.requests.count == 1)
        #expect(inserter.deliveries.isEmpty)
        #expect(try repo.fetchHistoryEntries().isEmpty)
    }
}
