import Foundation
import Testing
@testable import CoreKit

final class StubURLProtocol: URLProtocol, @unchecked Sendable {
    private static let lock = NSLock()
    private static var handlers: [String: (URLRequest) throws -> (HTTPURLResponse, Data)] = [:]

    static func register(
        id: String,
        handler: @escaping (URLRequest) throws -> (HTTPURLResponse, Data)
    ) {
        lock.lock()
        handlers[id] = handler
        lock.unlock()
    }

    static func unregister(id: String) {
        lock.lock()
        handlers.removeValue(forKey: id)
        lock.unlock()
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let stubID = request.value(forHTTPHeaderField: "X-Vriting-Test-Stub-ID") ?? ""
        Self.lock.lock()
        let handler = Self.handlers[stubID]
        Self.lock.unlock()

        guard let handler else {
            client?.urlProtocol(self, didFailWithError: URLError(.badURL))
            return
        }

        do {
            let (response, data) = try handler(request)
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}
}

private func makeStubbedSession(stubID: String) -> URLSession {
    let config = URLSessionConfiguration.ephemeral
    config.protocolClasses = [StubURLProtocol.self]
    config.httpAdditionalHeaders = ["X-Vriting-Test-Stub-ID": stubID]
    return URLSession(configuration: config)
}

private func requestBodyData(_ request: URLRequest) -> Data? {
    if let body = request.httpBody { return body }
    guard let stream = request.httpBodyStream else { return nil }
    stream.open()
    defer { stream.close() }
    var data = Data()
    var buffer = [UInt8](repeating: 0, count: 4096)
    while stream.hasBytesAvailable {
        let count = stream.read(&buffer, maxLength: buffer.count)
        if count > 0 { data.append(buffer, count: count) } else { break }
    }
    return data
}

@Suite("Slice 1 — GeminiClient (URLProtocol boundary)")
struct GeminiClientTests {
    @Test("sends inline base64 audio with x-goog-api-key to configured baseURL and parses Structured Output")
    func sendsAudioAndParsesStructuredOutput() async throws {
        let stubID = UUID().uuidString
        defer { StubURLProtocol.unregister(id: stubID) }

        var capturedURL: URL?
        var capturedAPIKey: String?
        var capturedBodyJSON: [String: Any]?

        StubURLProtocol.register(id: stubID) { request in
            capturedURL = request.url
            capturedAPIKey = request.value(forHTTPHeaderField: "x-goog-api-key")
            if let data = requestBodyData(request) {
                capturedBodyJSON = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            }

            let responseJSON = """
            {
              "candidates": [
                {
                  "content": {
                    "parts": [
                      { "text": "- Ship macOS MVP\\n- Verify Pill Overlay" }
                    ]
                  }
                }
              ]
            }
            """
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: nil,
                headerFields: ["Content-Type": "application/json"]
            )!
            return (response, Data(responseJSON.utf8))
        }

        let client = GeminiClient(
            configuration: GeminiConfiguration(
                apiKey: "test-secret-key",
                baseURL: URL(string: "https://proxy.vriting.example")!
            ),
            session: makeStubbedSession(stubID: stubID)
        )

        let audio = CapturedAudio(data: Data("RIFF-fake-wav".utf8), mimeType: "audio/wav", duration: 2.0)
        let output = try await client.generateStructuredOutput(
            audio: audio,
            preset: .builtInDefault,
            targetLanguage: .english,
            modelID: "gemini-2.5-flash"
        )

        #expect(output == "- Ship macOS MVP\n- Verify Pill Overlay")
        #expect(capturedURL?.absoluteString == "https://proxy.vriting.example/v1beta/models/gemini-2.5-flash:generateContent")
        #expect(capturedAPIKey == "test-secret-key")

        let contents = capturedBodyJSON?["contents"] as? [[String: Any]]
        let parts = contents?.first?["parts"] as? [[String: Any]]
        let inlinePart = parts?.first(where: { $0["inlineData"] != nil })
        let inlineData = inlinePart?["inlineData"] as? [String: Any]
        #expect(inlineData?["mimeType"] as? String == "audio/wav")
        #expect(inlineData?["data"] as? String == Data("RIFF-fake-wav".utf8).base64EncodedString())
    }

    @Test("surfaces descriptive error on HTTP 429 quota exceeded")
    func surfacesErrorOnQuotaExceeded() async {
        let stubID = UUID().uuidString
        defer { StubURLProtocol.unregister(id: stubID) }

        StubURLProtocol.register(id: stubID) { request in
            let body = """
            { "error": { "code": 429, "message": "Quota exceeded for gemini-2.5-flash" } }
            """
            let response = HTTPURLResponse(url: request.url!, statusCode: 429, httpVersion: nil, headerFields: nil)!
            return (response, Data(body.utf8))
        }

        let client = GeminiClient(
            configuration: GeminiConfiguration(apiKey: "test-key"),
            session: makeStubbedSession(stubID: stubID)
        )
        let audio = CapturedAudio(data: Data([1, 2, 3]), mimeType: "audio/wav", duration: 1.0)

        await #expect(throws: GeminiClientError.httpError(statusCode: 429, message: "Quota exceeded for gemini-2.5-flash")) {
            try await client.generateStructuredOutput(
                audio: audio,
                preset: .builtInDefault,
                targetLanguage: .auto,
                modelID: "gemini-2.5-flash"
            )
        }
    }

    @Test("rejects missing API key before performing network request")
    func rejectsMissingAPIKey() async {
        let client = GeminiClient(configuration: GeminiConfiguration(apiKey: ""))
        let audio = CapturedAudio(data: Data([1, 2, 3]), mimeType: "audio/wav", duration: 1.0)

        await #expect(throws: GeminiClientError.missingAPIKey) {
            try await client.generateStructuredOutput(
                audio: audio,
                preset: .builtInDefault,
                targetLanguage: .auto,
                modelID: "gemini-2.5-flash"
            )
        }
    }
}
