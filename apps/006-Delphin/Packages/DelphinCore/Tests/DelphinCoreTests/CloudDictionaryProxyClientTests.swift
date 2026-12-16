import Foundation
import XCTest
@testable import DelphinCore

private actor RecordingHTTPTransport: HTTPTransporting {
    typealias Handler = @Sendable (URLRequest) async throws -> (Data, URLResponse)

    private let handler: Handler
    private(set) var recordedRequests: [URLRequest] = []

    init(handler: @escaping Handler) {
        self.handler = handler
    }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        recordedRequests.append(request)
        return try await handler(request)
    }

    func requestCount() -> Int {
        recordedRequests.count
    }

    func lastRequest() -> URLRequest? {
        recordedRequests.last
    }
}

final class CloudDictionaryProxyClientTests: XCTestCase {

    func testEnrichFetchesNormalizedProxyPayloadAndCachesByLemma() async throws {
        let proxyJSON = """
        {
          "kkPhonetic": "[ˋdɑlfɪn]",
          "definitions": [
            { "partOfSpeech": "n.", "meaning": "海豚" }
          ],
          "examples": [
            {
              "english": "A dolphin swam beside the boat at sunrise.",
              "traditionalChinese": "日出時，一隻海豚在船邊游過。"
            },
            {
              "english": "Dolphins communicate with clicks and whistles.",
              "traditionalChinese": "海豚會用咔噠聲和哨聲溝通。"
            },
            {
              "english": "We watched a pod of dolphins leap out of the waves.",
              "traditionalChinese": "我們看著一群海豚躍出浪花。"
            }
          ],
          "audioURL": "https://cdn.example.test/audio/dolphin-us.mp3"
        }
        """

        let transport = RecordingHTTPTransport { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: "HTTP/1.1",
                headerFields: [
                    "Content-Type": "application/json; charset=utf-8",
                    "X-Cache": "MISS"
                ]
            )!
            return (Data(proxyJSON.utf8), response)
        }

        let client = CloudDictionaryProxyClient(
            baseURL: URL(string: "https://proxy.delphin.app")!,
            transport: transport
        )

        let first = try await client.enrich(word: "Dolphins", lemma: "Dolphin")
        XCTAssertNotNil(first)
        XCTAssertEqual(first?.kkPhonetic, "[ˋdɑlfɪn]")
        XCTAssertEqual(first?.audioURL, URL(string: "https://cdn.example.test/audio/dolphin-us.mp3"))
        XCTAssertEqual(first?.examples.count, 3)
        XCTAssertEqual(first?.examples.first?.traditionalChinese, "日出時，一隻海豚在船邊游過。")

        let request = await transport.lastRequest()
        XCTAssertEqual(request?.httpMethod, "GET")
        let components = URLComponents(url: try XCTUnwrap(request?.url), resolvingAgainstBaseURL: false)
        XCTAssertEqual(components?.path, "/v1/enrich")
        let queryItems = Dictionary(uniqueKeysWithValues: (components?.queryItems ?? []).map { ($0.name, $0.value ?? "") })
        XCTAssertEqual(queryItems["word"], "dolphins")
        XCTAssertEqual(queryItems["lemma"], "dolphin")

        // Second lookup with same lemma should hit in-memory cache without another HTTP call
        let second = try await client.enrich(word: "dolphin", lemma: "dolphin")
        XCTAssertEqual(second, first)
        let totalRequests = await transport.requestCount()
        XCTAssertEqual(totalRequests, 1)
    }

    func testEnrichDegradesGracefullyOnOffline4295xxAndMalformedJSONWithoutCachingFailure() async throws {
        // 1. Offline / network error should return nil without throwing
        let offlineTransport = RecordingHTTPTransport { _ in
            throw URLError(.notConnectedToInternet)
        }
        let offlineClient = CloudDictionaryProxyClient(
            baseURL: URL(string: "https://proxy.delphin.app")!,
            transport: offlineTransport
        )
        let offlineResult = try await offlineClient.enrich(word: "dolphin", lemma: "dolphin")
        XCTAssertNil(offlineResult)

        // 2. 429, 502, 504, 404, and malformed JSON should all return nil
        for statusCode in [429, 502, 503, 504, 404] {
            let statusTransport = RecordingHTTPTransport { request in
                let response = HTTPURLResponse(
                    url: request.url!,
                    statusCode: statusCode,
                    httpVersion: "HTTP/1.1",
                    headerFields: ["X-Degraded": "true"]
                )!
                return (Data(#"{"error":"degraded","degraded":true}"#.utf8), response)
            }
            let client = CloudDictionaryProxyClient(
                baseURL: URL(string: "https://proxy.delphin.app")!,
                transport: statusTransport
            )
            let result = try await client.enrich(word: "algorithm", lemma: "algorithm")
            XCTAssertNil(result, "Expected nil for HTTP \(statusCode)")
        }

        // 3. Malformed JSON should return nil without throwing
        let malformedTransport = RecordingHTTPTransport { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: "HTTP/1.1",
                headerFields: nil
            )!
            return (Data("not-valid-json".utf8), response)
        }
        let malformedClient = CloudDictionaryProxyClient(
            baseURL: URL(string: "https://proxy.delphin.app")!,
            transport: malformedTransport
        )
        let malformedResult = try await malformedClient.enrich(word: "algorithm", lemma: "algorithm")
        XCTAssertNil(malformedResult)
    }

    func testPipelineMergesOfflineEntryWithProxyClientAndDegradesGracefullyWhenProxyFails() async throws {
        let proxyJSON = """
        {
          "kkPhonetic": "[ˋdɑlfɪn]",
          "definitions": [
            { "partOfSpeech": "n.", "meaning": "海洋哺乳動物海豚" }
          ],
          "examples": [
            {
              "english": "A dolphin swam beside the boat at sunrise.",
              "traditionalChinese": "日出時，一隻海豚在船邊游過。"
            },
            {
              "english": "Dolphins communicate with clicks and whistles.",
              "traditionalChinese": "海豚會用咔噠聲和哨聲溝通。"
            },
            {
              "english": "We watched a pod of dolphins leap out of the waves.",
              "traditionalChinese": "我們看著一群海豚躍出浪花。"
            }
          ],
          "audioURL": "https://cdn.example.test/audio/dolphin-us.mp3"
        }
        """

        let onlineTransport = RecordingHTTPTransport { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "application/json", "X-Cache": "HIT"]
            )!
            return (Data(proxyJSON.utf8), response)
        }

        let onlinePipeline = try DictionaryPipeline.defaultWithCloudProxy(
            baseURL: URL(string: "https://proxy.delphin.app")!,
            transport: onlineTransport
        )

        let onlineResult = await onlinePipeline.lookup(query: "dolphins")
        guard case .found(let enrichedEntry) = onlineResult else {
            XCTFail("Expected .found for 'dolphins', got \(onlineResult)")
            return
        }

        XCTAssertEqual(enrichedEntry.source, .offline)
        XCTAssertEqual(enrichedEntry.lemma, "dolphin")
        XCTAssertEqual(enrichedEntry.kkPhonetic, "[ˋdɑlfɪn]")
        XCTAssertTrue(enrichedEntry.definitions.contains(where: { $0.meaning.contains("海豚") }))
        XCTAssertEqual(enrichedEntry.audioURL, URL(string: "https://cdn.example.test/audio/dolphin-us.mp3"))
        XCTAssertEqual(enrichedEntry.examples.count, 3)

        // Repeat lookup hits client in-memory cache
        _ = await onlinePipeline.lookup(query: "dolphin")
        let count = await onlineTransport.requestCount()
        XCTAssertEqual(count, 1)

        // Degraded proxy (429 rate limit) still preserves offline lookup result
        let rateLimitedTransport = RecordingHTTPTransport { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 429,
                httpVersion: "HTTP/1.1",
                headerFields: ["X-Degraded": "true", "Retry-After": "30"]
            )!
            return (Data(#"{"error":"upstream_rate_limited","degraded":true}"#.utf8), response)
        }

        let degradedPipeline = try DictionaryPipeline.defaultWithCloudProxy(
            baseURL: URL(string: "https://proxy.delphin.app")!,
            transport: rateLimitedTransport
        )

        let degradedResult = await degradedPipeline.lookup(query: "dolphin")
        guard case .found(let offlineFallback) = degradedResult else {
            XCTFail("Expected graceful fallback to offline .found, got \(degradedResult)")
            return
        }

        XCTAssertEqual(offlineFallback.source, .offline)
        XCTAssertEqual(offlineFallback.lemma, "dolphin")
        XCTAssertEqual(offlineFallback.kkPhonetic, "[ˋdɑlfɪn]")
        XCTAssertTrue(offlineFallback.definitions.contains(where: { $0.meaning.contains("海豚") }))
        XCTAssertNil(offlineFallback.audioURL)
    }
}
