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
    @Test("sends inline base64 audio to Interactions API with headers and parses model_output steps")
    func sendsAudioAndParsesStructuredOutput() async throws {
        let stubID = UUID().uuidString
        defer { StubURLProtocol.unregister(id: stubID) }

        var capturedURL: URL?
        var capturedAPIKey: String?
        var capturedRevision: String?
        var capturedBodyJSON: [String: Any]?

        StubURLProtocol.register(id: stubID) { request in
            capturedURL = request.url
            capturedAPIKey = request.value(forHTTPHeaderField: "x-goog-api-key")
            capturedRevision = request.value(forHTTPHeaderField: "Api-Revision")
            if let data = requestBodyData(request) {
                capturedBodyJSON = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            }

            let responseJSON = """
            {
              "id": "v1_interactions_test123",
              "object": "interaction",
              "model": "gemini-4-hydrogen",
              "status": "completed",
              "steps": [
                {
                  "type": "thought",
                  "signature": "sig_ignore_me",
                  "summary": [{ "type": "text", "text": "Internal thought should not be returned" }]
                },
                {
                  "type": "model_output",
                  "content": [
                    { "type": "text", "text": "- Ship macOS MVP\\n- Verify Pill Overlay" }
                  ]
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
            modelID: "gemini-4-hydrogen"
        )

        #expect(output == "- Ship macOS MVP\n- Verify Pill Overlay")
        #expect(capturedURL?.absoluteString == "https://proxy.vriting.example/v1/interactions")
        #expect(capturedAPIKey == "test-secret-key")
        #expect(capturedRevision == GeminiClient.interactionsAPIRevision)
        #expect(capturedBodyJSON?["model"] as? String == "gemini-4-hydrogen")
        #expect(capturedBodyJSON?["store"] as? Bool == false)
        #expect((capturedBodyJSON?["system_instruction"] as? String)?.isEmpty == false)

        let generationConfig = capturedBodyJSON?["generation_config"] as? [String: Any]
        #expect(generationConfig?["thinking_level"] as? String == "low")
        #expect(generationConfig?["temperature"] == nil)

        let inputItems = capturedBodyJSON?["input"] as? [[String: Any]]
        let audioItem = inputItems?.first(where: { ($0["type"] as? String) == "audio" })
        #expect(audioItem?["mime_type"] as? String == "audio/wav")
        #expect(audioItem?["data"] as? String == Data("RIFF-fake-wav".utf8).base64EncodedString())
        #expect(capturedBodyJSON?["tools"] == nil)
    }

    @Test("Ask AI request enables google_search tool and parses delimited Question and Markdown Answer")
    func askAIEnablesGoogleSearchAndParsesDelimitedResponse() async throws {
        let stubID = UUID().uuidString
        defer { StubURLProtocol.unregister(id: stubID) }

        var capturedBodyJSON: [String: Any]?
        StubURLProtocol.register(id: stubID) { request in
            if let data = requestBodyData(request) {
                capturedBodyJSON = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            }

            let responseJSON = """
            {
              "steps": [
                {
                  "type": "model_output",
                  "content": [
                    {
                      "type": "text",
                      "text": "[[QUESTION]]\\n今天的美股狀況如何？\\n[[ANSWER]]\\n今天美股休市。\\n- **標普 500**：+0.28%"
                    }
                  ]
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
            configuration: GeminiConfiguration(apiKey: "test-key"),
            session: makeStubbedSession(stubID: stubID)
        )
        let audio = CapturedAudio(data: Data("RIFF-ask-ai".utf8), mimeType: "audio/wav", duration: 1.8)

        let result = try await client.generateAskAI(audio: audio, modelID: "gemini-4-hydrogen")

        #expect(result.question == "今天的美股狀況如何？")
        #expect(result.answer == "今天美股休市。\n- **標普 500**：+0.28%")

        let tools = capturedBodyJSON?["tools"] as? [[String: Any]]
        #expect(tools?.count == 1)
        #expect(tools?.first?["type"] as? String == "google_search")

        let systemInstruction = capturedBodyJSON?["system_instruction"] as? String ?? ""
        #expect(systemInstruction.contains("Ask AI"))
        #expect(systemInstruction.contains(AskAIResponseParser.questionDelimiter))
    }

    @Test("Ask AI falls back to Voice Question when model omits delimiters")
    func askAIFallsBackWhenModelOmitsDelimiters() async throws {
        let stubID = UUID().uuidString
        defer { StubURLProtocol.unregister(id: stubID) }

        StubURLProtocol.register(id: stubID) { request in
            let responseJSON = """
            {
              "steps": [
                {
                  "type": "model_output",
                  "content": [
                    { "type": "text", "text": "  Direct markdown answer without markers.  " }
                  ]
                }
              ]
            }
            """
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (response, Data(responseJSON.utf8))
        }

        let client = GeminiClient(
            configuration: GeminiConfiguration(apiKey: "test-key"),
            session: makeStubbedSession(stubID: stubID)
        )
        let audio = CapturedAudio(data: Data("RIFF-ask-ai".utf8), mimeType: "audio/wav", duration: 1.2)

        let result = try await client.generateAskAI(audio: audio, modelID: "gemini-4-hydrogen")
        #expect(result.question == "Voice Question")
        #expect(result.answer == "Direct markdown answer without markers.")
    }

    @Test("normalizes deprecated Gemini model IDs before calling Interactions API")
    func normalizesDeprecatedModelIDs() async throws {
        let stubID = UUID().uuidString
        defer { StubURLProtocol.unregister(id: stubID) }

        var capturedModels: [String] = []
        StubURLProtocol.register(id: stubID) { request in
            if let data = requestBodyData(request),
               let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
               let model = json["model"] as? String {
                capturedModels.append(model)
            }
            let responseJSON = """
            {
              "steps": [
                { "type": "model_output", "content": [{ "type": "text", "text": "Normalized OK" }] }
              ]
            }
            """
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (response, Data(responseJSON.utf8))
        }

        let client = GeminiClient(
            configuration: GeminiConfiguration(apiKey: "test-key"),
            session: makeStubbedSession(stubID: stubID)
        )
        let audio = CapturedAudio(data: Data([1, 2, 3]), mimeType: "audio/wav", duration: 1.0)

        _ = try await client.generateStructuredOutput(
            audio: audio,
            preset: .builtInDefault,
            targetLanguage: .auto,
            modelID: "gemini-2.5-flash"
        )
        _ = try await client.generateStructuredOutput(
            audio: audio,
            preset: .builtInDefault,
            targetLanguage: .auto,
            modelID: "gemini-2.0-flash"
        )
        _ = try await client.generateStructuredOutput(
            audio: audio,
            preset: .builtInDefault,
            targetLanguage: .auto,
            modelID: "gemini-2.5-flash-lite"
        )

        #expect(capturedModels == ["gemini-4-hydrogen", "gemini-4-hydrogen", "gemini-3.5-flash-lite"])
    }

    @Test("surfaces descriptive error on HTTP 429 quota exceeded")
    func surfacesErrorOnQuotaExceeded() async {
        let stubID = UUID().uuidString
        defer { StubURLProtocol.unregister(id: stubID) }

        StubURLProtocol.register(id: stubID) { request in
            let body = """
            { "error": { "code": 429, "message": "Quota exceeded for gemini-4-hydrogen" } }
            """
            let response = HTTPURLResponse(url: request.url!, statusCode: 429, httpVersion: nil, headerFields: nil)!
            return (response, Data(body.utf8))
        }

        let client = GeminiClient(
            configuration: GeminiConfiguration(apiKey: "test-key"),
            session: makeStubbedSession(stubID: stubID)
        )
        let audio = CapturedAudio(data: Data([1, 2, 3]), mimeType: "audio/wav", duration: 1.0)

        await #expect(throws: GeminiClientError.httpError(statusCode: 429, message: "Quota exceeded for gemini-4-hydrogen")) {
            try await client.generateStructuredOutput(
                audio: audio,
                preset: .builtInDefault,
                targetLanguage: .auto,
                modelID: "gemini-4-hydrogen"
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
                modelID: "gemini-4-hydrogen"
            )
        }
    }

    @Test("injects Dictionary entries and SessionMode into outgoing Interactions API system_instruction")
    func injectsDictionaryEntriesAndModeIntoOutgoingRequest() async throws {
        let stubID = UUID().uuidString
        defer { StubURLProtocol.unregister(id: stubID) }

        var capturedSystemInstructions: [String] = []
        StubURLProtocol.register(id: stubID) { request in
            if let data = requestBodyData(request),
               let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
               let sys = json["system_instruction"] as? String {
                capturedSystemInstructions.append(sys)
            }
            let responseJSON = """
            {
              "steps": [
                { "type": "model_output", "content": [{ "type": "text", "text": "Antigravity uses SwiftData." }] }
              ]
            }
            """
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (response, Data(responseJSON.utf8))
        }

        let client = GeminiClient(
            configuration: GeminiConfiguration(apiKey: "test-key"),
            session: makeStubbedSession(stubID: stubID)
        )
        let audio = CapturedAudio(data: Data([1, 2, 3]), mimeType: "audio/wav", duration: 1.0)
        let entries = [
            DictionaryEntry(term: "Antigravity", note: "Keep in English", source: .manual),
            DictionaryEntry(term: "SwiftData", note: nil, source: .auto)
        ]

        _ = try await client.generateStructuredOutput(
            audio: audio,
            preset: .builtInDefault,
            targetLanguage: .auto,
            modelID: "gemini-4-hydrogen",
            mode: .translate,
            translationTargetLanguage: .english,
            dictionaryEntries: entries
        )

        _ = try await client.generateStructuredOutput(
            audio: audio,
            preset: .builtInDefault,
            targetLanguage: .auto,
            modelID: "gemini-4-hydrogen",
            mode: .askAI,
            translationTargetLanguage: .english,
            dictionaryEntries: []
        )

        #expect(capturedSystemInstructions.count == 2)
        #expect(capturedSystemInstructions[0].contains("Translate mode"))
        #expect(capturedSystemInstructions[0].contains("Antigravity"))
        #expect(capturedSystemInstructions[0].contains("Keep in English"))
        #expect(capturedSystemInstructions[0].contains("SwiftData"))

        #expect(capturedSystemInstructions[1].contains("Ask AI mode"))
        #expect(!capturedSystemInstructions[1].contains("Custom Dictionary"))
    }

    @Test("sends Translate mode instructions targeting selected TranslationTargetLanguage over Interactions API")
    func sendsTranslateModeInstructionsTargetingSelectedLanguage() async throws {
        let stubID = UUID().uuidString
        defer { StubURLProtocol.unregister(id: stubID) }

        var capturedSystemInstruction: String?
        var capturedUserPrompt: String?

        StubURLProtocol.register(id: stubID) { request in
            if let data = requestBodyData(request),
               let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] {
                capturedSystemInstruction = json["system_instruction"] as? String
                let inputItems = json["input"] as? [[String: Any]]
                capturedUserPrompt = inputItems?.first(where: { ($0["type"] as? String) == "text" })?["text"] as? String
            }

            let responseJSON = """
            {
              "steps": [
                { "type": "model_output", "content": [{ "type": "text", "text": "こんにちは、世界。" }] }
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
            configuration: GeminiConfiguration(apiKey: "test-key"),
            session: makeStubbedSession(stubID: stubID)
        )
        let dictateOnlyPreset = PromptPreset(
            name: "Dictate Only",
            instructions: "DICTATE_ONLY_SENTINEL_DO_NOT_SEND_IN_TRANSLATE"
        )
        let audio = CapturedAudio(data: Data("RIFF-translate".utf8), mimeType: "audio/wav", duration: 1.5)

        let output = try await client.generateStructuredOutput(
            audio: audio,
            preset: dictateOnlyPreset,
            targetLanguage: .auto,
            modelID: "gemini-4-hydrogen",
            sessionMode: .translate,
            translationTargetLanguage: .japanese
        )

        #expect(output == "こんにちは、世界。")
        let system = try #require(capturedSystemInstruction)
        let prompt = try #require(capturedUserPrompt)
        #expect(system.contains("Translate mode"))
        #expect(system.contains(TranslationTargetLanguage.japanese.promptDirective))
        #expect(!system.contains("DICTATE_ONLY_SENTINEL_DO_NOT_SEND_IN_TRANSLATE"))
        #expect(!system.lowercased().contains("do not translate"))
        #expect(prompt.contains("Japanese"))
        #expect(prompt.contains(TranslationTargetLanguage.japanese.promptDirective))
    }
}
