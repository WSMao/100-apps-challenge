import Foundation
import Testing
@testable import DelphinCore

private actor MockFreeDictTransport: HTTPTransporting {
    private let handler: @Sendable (URLRequest) async throws -> (Data, URLResponse)
    private(set) var requestedURLs: [URL] = []

    init(handler: @escaping @Sendable (URLRequest) async throws -> (Data, URLResponse)) {
        self.handler = handler
    }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        if let url = request.url {
            requestedURLs.append(url)
        }
        return try await handler(request)
    }
}

private struct AlwaysFailingEnricher: CloudDictionaryEnriching {
    func enrich(word: String, lemma: String) async throws -> CloudDictionaryEnrichment? {
        nil
    }
}

@Suite("FreeDictionaryDirectClient & FallbackCloudEnricher")
struct FreeDictionaryDirectClientTests {

    @Test("Parses phonetic, audio URL, definitions, and examples from Free Dictionary API and caches result")
    func parsesFreeDictionaryPayloadAndCaches() async throws {
        let json = """
        [
          {
            "word": "config",
            "phonetic": "/ˈkɒnfɪɡ/",
            "phonetics": [
              { "text": "/ˈkɒnfɪɡ/", "audio": "//api.dictionaryapi.dev/media/pronunciations/en/config-us.mp3" }
            ],
            "meanings": [
              {
                "partOfSpeech": "noun",
                "definitions": [
                  {
                    "definition": "Configuration; the arrangement of components or settings.",
                    "example": "Check the config file before restarting the server."
                  }
                ]
              }
            ]
          }
        ]
        """
        let payload = Data(json.utf8)
        let transport = MockFreeDictTransport { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: nil,
                headerFields: nil
            )!
            return (payload, response)
        }

        let client = FreeDictionaryDirectClient(transport: transport)
        let first = try await client.enrich(word: "Config", lemma: "config")
        let second = try await client.enrich(word: "Config", lemma: "config")

        #expect(first != nil)
        #expect(first?.kkPhonetic == "/ˈkɒnfɪɡ/")
        #expect(first?.audioURL?.absoluteString == "https://api.dictionaryapi.dev/media/pronunciations/en/config-us.mp3")
        #expect(first?.definitions.first?.partOfSpeech == "n.")
        #expect(first?.definitions.first?.meaning.contains("Configuration") == true)
        #expect(first?.examples.first?.english == "Check the config file before restarting the server.")
        #expect(second == first)
        let urls = await transport.requestedURLs
        #expect(urls.count == 1)
    }

    @Test("FallbackCloudEnricher falls back to FreeDictionaryDirectClient when primary proxy returns nil")
    func fallbackEnricherUsesFallbackWhenPrimaryMisses() async throws {
        let json = """
        [
          {
            "word": "config",
            "meanings": [
              {
                "partOfSpeech": "noun",
                "definitions": [{ "definition": "Short for configuration." }]
              }
            ]
          }
        ]
        """
        let transport = MockFreeDictTransport { request in
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (Data(json.utf8), response)
        }
        let enricher = FallbackCloudEnricher(
            primary: AlwaysFailingEnricher(),
            fallback: FreeDictionaryDirectClient(transport: transport)
        )

        let result = try await enricher.enrich(word: "Config", lemma: "config")
        #expect(result?.definitions.first?.meaning == "Short for configuration.")
    }
}
