import Foundation
import XCTest
@testable import DelphinCore

@MainActor
private final class StubAudioPlayer: AudioDataPlaying {
    var playedData: [Data] = []
    var stopCount: Int = 0
    var errorToThrow: (any Error)?
    var suspendPlayback: Bool = false
    private var continuation: CheckedContinuation<Void, any Error>?

    func play(data: Data) async throws {
        playedData.append(data)
        if let error = errorToThrow {
            throw error
        }
        if suspendPlayback {
            try await withCheckedThrowingContinuation { continuation in
                self.continuation = continuation
            }
        }
    }

    func stop() {
        stopCount += 1
        let pending = continuation
        continuation = nil
        pending?.resume()
    }

    func finishPlayback() {
        let pending = continuation
        continuation = nil
        pending?.resume()
    }
}

@MainActor
private final class StubSpeechSynthesizer: SpeechSynthesizing {
    struct Utterance: Equatable {
        let text: String
        let language: String
    }

    var spokenUtterances: [Utterance] = []
    var stopCount: Int = 0
    var suspendSpeech: Bool = false
    private var continuation: CheckedContinuation<Void, Never>?

    func speak(_ text: String, language: String) async {
        spokenUtterances.append(Utterance(text: text, language: language))
        if suspendSpeech {
            await withCheckedContinuation { continuation in
                self.continuation = continuation
            }
        }
    }

    func stop() {
        stopCount += 1
        let pending = continuation
        continuation = nil
        pending?.resume()
    }

    func finishSpeech() {
        let pending = continuation
        continuation = nil
        pending?.resume()
    }
}

private actor StubAudioHTTPTransport: HTTPTransporting {
    typealias Handler = @Sendable (URLRequest) async throws -> (Data, URLResponse)

    private let handler: Handler
    private(set) var requests: [URLRequest] = []

    init(handler: @escaping Handler) {
        self.handler = handler
    }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        requests.append(request)
        return try await handler(request)
    }

    func requestCount() -> Int {
        requests.count
    }
}

final class PronunciationServiceTests: XCTestCase {

    @MainActor
    func testPlaySentenceSpeaksImmediatelyViaUSVoiceAndTracksActiveTarget() async {
        let audioPlayer = StubAudioPlayer()
        let speech = StubSpeechSynthesizer()
        speech.suspendSpeech = true

        let service = PronunciationService(
            audioPlayer: audioPlayer,
            speechSynthesizer: speech
        )

        XCTAssertNil(service.activeTarget)

        let task = Task {
            await service.playSentence("Dolphins communicate with clicks and whistles.", id: "ex-1")
        }

        await Task.yield()

        XCTAssertEqual(
            service.activeTarget,
            .sentence(id: "ex-1", text: "Dolphins communicate with clicks and whistles.")
        )
        XCTAssertEqual(
            speech.spokenUtterances,
            [.init(text: "Dolphins communicate with clicks and whistles.", language: "en-US")]
        )
        XCTAssertTrue(audioPlayer.playedData.isEmpty)

        speech.finishSpeech()
        await task.value

        XCTAssertNil(service.activeTarget)
    }

    @MainActor
    func testPlayWordDownloadsRealVoiceAudioCachesByURLAndReusesCacheOnRepeatPlay() async {
        let audioBytes = Data([0x49, 0x44, 0x33, 0x03, 0x00, 0x01, 0x02])
        let audioURL = URL(string: "https://cdn.example.test/audio/dolphin-us.mp3")!
        let transport = StubAudioHTTPTransport { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "audio/mpeg"]
            )!
            return (audioBytes, response)
        }
        let audioPlayer = StubAudioPlayer()
        audioPlayer.suspendPlayback = true
        let speech = StubSpeechSynthesizer()
        let cache = AudioCache()

        let service = PronunciationService(
            audioPlayer: audioPlayer,
            speechSynthesizer: speech,
            httpTransport: transport,
            audioCache: cache
        )

        let firstTask = Task {
            await service.playWord("dolphin", audioURL: audioURL)
        }

        // Wait briefly for async transport hop to reach audioPlayer.play
        for _ in 0..<20 where audioPlayer.playedData.isEmpty {
            await Task.yield()
        }

        XCTAssertEqual(service.activeTarget, .word("dolphin"))
        XCTAssertEqual(audioPlayer.playedData, [audioBytes])
        XCTAssertTrue(speech.spokenUtterances.isEmpty)

        audioPlayer.finishPlayback()
        await firstTask.value
        XCTAssertNil(service.activeTarget)

        // Second play of the same URL should hit cache with no additional HTTP request
        audioPlayer.suspendPlayback = false
        await service.playWord("dolphin", audioURL: audioURL)

        let totalRequests = await transport.requestCount()
        XCTAssertEqual(totalRequests, 1)
        XCTAssertEqual(audioPlayer.playedData, [audioBytes, audioBytes])
        XCTAssertTrue(speech.spokenUtterances.isEmpty)
        XCTAssertNil(service.activeTarget)
    }

    @MainActor
    func testTriggeringNewPronunciationStopsPriorAudioAndSpeechWithoutOverlap() async {
        let audioBytes = Data([0x49, 0x44, 0x33, 0x03])
        let audioURL = URL(string: "https://cdn.example.test/audio/alpha.mp3")!
        let transport = StubAudioHTTPTransport { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: "HTTP/1.1",
                headerFields: nil
            )!
            return (audioBytes, response)
        }
        let audioPlayer = StubAudioPlayer()
        audioPlayer.suspendPlayback = true
        let speech = StubSpeechSynthesizer()
        speech.suspendSpeech = true

        let service = PronunciationService(
            audioPlayer: audioPlayer,
            speechSynthesizer: speech,
            httpTransport: transport,
            audioCache: AudioCache()
        )

        // Start playing a word via real audio
        let firstTask = Task {
            await service.playWord("alpha", audioURL: audioURL)
        }
        for _ in 0..<20 where audioPlayer.playedData.isEmpty {
            await Task.yield()
        }
        XCTAssertEqual(service.activeTarget, .word("alpha"))

        // Immediately trigger a sentence before first audio finishes
        let secondTask = Task {
            await service.playSentence("Beta is a sentence.", id: "s-1")
        }
        await Task.yield()

        // Prior audio must have been stopped; activeTarget reflects the new sentence
        XCTAssertGreaterThanOrEqual(audioPlayer.stopCount, 1)
        XCTAssertEqual(service.activeTarget, .sentence(id: "s-1", text: "Beta is a sentence."))
        XCTAssertEqual(
            speech.spokenUtterances,
            [.init(text: "Beta is a sentence.", language: "en-US")]
        )

        // Let the interrupted first task finish; it must NOT clear the active sentence target or trigger fallback TTS
        await firstTask.value
        XCTAssertEqual(service.activeTarget, .sentence(id: "s-1", text: "Beta is a sentence."))
        XCTAssertEqual(speech.spokenUtterances.count, 1)

        // Now explicitly stop active sentence playback
        service.stop()
        XCTAssertNil(service.activeTarget)
        XCTAssertGreaterThanOrEqual(speech.stopCount, 1)

        await secondTask.value
        XCTAssertNil(service.activeTarget)
    }

    @MainActor
    func testSlowDownloadInterruptedByStopDoesNotPlayStaleAudioOrFallback() async {
        let slowAudioURL = URL(string: "https://cdn.example.test/audio/slow.mp3")!
        let gate = AsyncGate()
        let transport = StubAudioHTTPTransport { request in
            await gate.wait()
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: "HTTP/1.1",
                headerFields: nil
            )!
            return (Data([0x01, 0x02, 0x03]), response)
        }
        let audioPlayer = StubAudioPlayer()
        let speech = StubSpeechSynthesizer()

        let service = PronunciationService(
            audioPlayer: audioPlayer,
            speechSynthesizer: speech,
            httpTransport: transport,
            audioCache: AudioCache()
        )

        let slowTask = Task {
            await service.playWord("slow", audioURL: slowAudioURL)
        }
        for _ in 0..<20 where await transport.requestCount() == 0 {
            await Task.yield()
        }
        XCTAssertEqual(service.activeTarget, .word("slow"))

        // User cancels while download is still in flight
        service.stop()
        XCTAssertNil(service.activeTarget)

        // Release the slow network response
        await gate.open()
        await slowTask.value

        XCTAssertTrue(audioPlayer.playedData.isEmpty)
        XCTAssertTrue(speech.spokenUtterances.isEmpty)
        XCTAssertNil(service.activeTarget)
    }

    @MainActor
    func testPlayWordFallsBackToSpeechSynthesizerOnMissingURLNetworkErrorNon200EmptyOrCorruptAudio() async {
        // 1. Missing audio URL -> skips network and speaks via TTS
        let missingURLTransport = StubAudioHTTPTransport { _ in
            XCTFail("Should not call HTTP transport when audioURL is nil")
            throw URLError(.badURL)
        }
        let speech1 = StubSpeechSynthesizer()
        let service1 = PronunciationService(
            audioPlayer: StubAudioPlayer(),
            speechSynthesizer: speech1,
            httpTransport: missingURLTransport,
            audioCache: AudioCache()
        )
        await service1.playWord("resilience", audioURL: nil)
        let missingRequests = await missingURLTransport.requestCount()
        XCTAssertEqual(missingRequests, 0)
        XCTAssertEqual(speech1.spokenUtterances, [.init(text: "resilience", language: "en-US")])
        XCTAssertNil(service1.activeTarget)

        // 2. Offline / network error -> falls back to TTS
        let offlineTransport = StubAudioHTTPTransport { _ in
            throw URLError(.notConnectedToInternet)
        }
        let speech2 = StubSpeechSynthesizer()
        let service2 = PronunciationService(
            audioPlayer: StubAudioPlayer(),
            speechSynthesizer: speech2,
            httpTransport: offlineTransport,
            audioCache: AudioCache()
        )
        await service2.playWord("dolphin", audioURL: URL(string: "https://cdn.example.test/offline.mp3")!)
        XCTAssertEqual(speech2.spokenUtterances, [.init(text: "dolphin", language: "en-US")])
        XCTAssertNil(service2.activeTarget)

        // 3. HTTP 404 and empty 200 body -> falls back to TTS without caching failure
        for (statusCode, body) in [(404, Data("not found".utf8)), (200, Data())] {
            let badResponseTransport = StubAudioHTTPTransport { request in
                let response = HTTPURLResponse(
                    url: request.url!,
                    statusCode: statusCode,
                    httpVersion: "HTTP/1.1",
                    headerFields: nil
                )!
                return (body, response)
            }
            let speech = StubSpeechSynthesizer()
            let cache = AudioCache()
            let url = URL(string: "https://cdn.example.test/status-\(statusCode).mp3")!
            let service = PronunciationService(
                audioPlayer: StubAudioPlayer(),
                speechSynthesizer: speech,
                httpTransport: badResponseTransport,
                audioCache: cache
            )
            await service.playWord("whale", audioURL: url)
            XCTAssertEqual(speech.spokenUtterances, [.init(text: "whale", language: "en-US")])
            let cached = await cache.data(for: url)
            XCTAssertNil(cached)
        }

        // 4. Corrupt audio that fails to decode -> falls back to TTS and evicts bad entry from cache
        struct DecodeError: Error {}
        let corruptURL = URL(string: "https://cdn.example.test/corrupt.mp3")!
        let corruptTransport = StubAudioHTTPTransport { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: "HTTP/1.1",
                headerFields: nil
            )!
            return (Data("not-real-audio".utf8), response)
        }
        let failingPlayer = StubAudioPlayer()
        failingPlayer.errorToThrow = DecodeError()
        let speech4 = StubSpeechSynthesizer()
        let cache4 = AudioCache()
        let service4 = PronunciationService(
            audioPlayer: failingPlayer,
            speechSynthesizer: speech4,
            httpTransport: corruptTransport,
            audioCache: cache4
        )
        await service4.playWord("ocean", audioURL: corruptURL)
        XCTAssertEqual(speech4.spokenUtterances, [.init(text: "ocean", language: "en-US")])
        let evicted = await cache4.data(for: corruptURL)
        XCTAssertNil(evicted)
    }

    func testAudioCachePersistsAndReloadsFromDiskDirectory() async throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appending(path: "DelphinAudioCacheTests-\(UUID().uuidString)", directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let url = URL(string: "https://cdn.example.test/audio/persisted.mp3")!
        let payload = Data([0xFF, 0xFB, 0x90, 0x64, 0x00, 0x01])

        let writerCache = AudioCache(diskDirectory: tempDir)
        await writerCache.store(payload, for: url)

        let readerCache = AudioCache(diskDirectory: tempDir)
        let loaded = await readerCache.data(for: url)
        XCTAssertEqual(loaded, payload)

        await readerCache.remove(for: url)
        let afterRemove = await AudioCache(diskDirectory: tempDir).data(for: url)
        XCTAssertNil(afterRemove)
    }

    @MainActor
    func testDefaultInitializerUsesAVFoundationImplementations() {
        let service = PronunciationService()
        XCTAssertNil(service.activeTarget)
        service.stop()
        XCTAssertNil(service.activeTarget)
    }
}

private actor AsyncGate {
    private var isOpen = false
    private var waiters: [CheckedContinuation<Void, Never>] = []

    func wait() async {
        if isOpen { return }
        await withCheckedContinuation { continuation in
            waiters.append(continuation)
        }
    }

    func open() {
        isOpen = true
        let pending = waiters
        waiters.removeAll()
        for waiter in pending {
            waiter.resume()
        }
    }
}
