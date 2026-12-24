import Foundation
import XCTest
@testable import DelphinCore

private actor RecordingTranslationTransport: HTTPTransporting {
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

final class SentenceTranslationTests: XCTestCase {

    func testFreeSentenceTranslationClientParsesSegmentsAndCachesByNormalizedText() async throws {
        let googlePayload = """
        [
          [
            ["快速瀏覽英文技術文件。", "Quickly browse English technical documents.", null, null, 10],
            ["不必中斷閱讀節奏。", "Without interrupting your reading flow.", null, null, 10]
          ],
          null,
          "en"
        ]
        """

        let transport = RecordingTranslationTransport { request in
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: 200,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "application/json; charset=utf-8"]
            )!
            return (Data(googlePayload.utf8), response)
        }

        let client = FreeSentenceTranslationClient(transport: transport)

        let first = try await client.translateToTraditionalChinese(
            "  Quickly browse English technical documents.   Without interrupting your reading flow. "
        )
        XCTAssertEqual(first, "快速瀏覽英文技術文件。不必中斷閱讀節奏。")

        let rawRequest = await transport.lastRequest()
        let request = try XCTUnwrap(rawRequest)
        let components = try XCTUnwrap(URLComponents(url: try XCTUnwrap(request.url), resolvingAgainstBaseURL: false))
        XCTAssertEqual(components.host, "translate.googleapis.com")
        XCTAssertEqual(components.path, "/translate_a/single")
        let queryItems = Dictionary(uniqueKeysWithValues: (components.queryItems ?? []).map { ($0.name, $0.value ?? "") })
        XCTAssertEqual(queryItems["client"], "gtx")
        XCTAssertEqual(queryItems["sl"], "en")
        XCTAssertEqual(queryItems["tl"], "zh-TW")
        XCTAssertEqual(queryItems["dt"], "t")
        XCTAssertEqual(
            queryItems["q"],
            "Quickly browse English technical documents. Without interrupting your reading flow."
        )

        // Repeated call with different casing/whitespace should hit in-memory cache without another network request.
        let second = try await client.translateToTraditionalChinese(
            "quickly browse english technical documents. without interrupting your reading flow."
        )
        XCTAssertEqual(second, "快速瀏覽英文技術文件。不必中斷閱讀節奏。")
        let count = await transport.requestCount()
        XCTAssertEqual(count, 1)
    }

    func testFreeSentenceTranslationClientDegradesGracefullyOnErrorsAndBlankInput() async throws {
        struct NetworkFailure: Error {}

        let failingTransport = RecordingTranslationTransport { _ in
            throw NetworkFailure()
        }
        let failingClient = FreeSentenceTranslationClient(transport: failingTransport)
        let failedResult = try await failingClient.translateToTraditionalChinese("Read subtitles easily.")
        XCTAssertNil(failedResult)

        let badStatusTransport = RecordingTranslationTransport { request in
            let response = HTTPURLResponse(url: request.url!, statusCode: 503, httpVersion: nil, headerFields: nil)!
            return (Data(), response)
        }
        let badStatusClient = FreeSentenceTranslationClient(transport: badStatusTransport)
        let statusResult = try await badStatusClient.translateToTraditionalChinese("Read subtitles easily.")
        XCTAssertNil(statusResult)

        let malformedTransport = RecordingTranslationTransport { request in
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (Data("not-json".utf8), response)
        }
        let malformedClient = FreeSentenceTranslationClient(transport: malformedTransport)
        let malformedResult = try await malformedClient.translateToTraditionalChinese("Read subtitles easily.")
        XCTAssertNil(malformedResult)

        let blankResult = try await malformedClient.translateToTraditionalChinese("   \n\t ")
        XCTAssertNil(blankResult)
    }

    func testPipelineTranslatesMultiWordSentenceToTraditionalChinese() async throws {
        actor SpySentenceTranslator: SentenceTranslating {
            private(set) var queries: [String] = []
            func translateToTraditionalChinese(_ text: String) async throws -> String? {
                queries.append(text)
                return "在任何應用程式中快速查詞。"
            }
            func recordedQueries() -> [String] { queries }
        }

        let translator = SpySentenceTranslator()
        let pipeline = try DictionaryPipeline.defaultOffline(sentenceTranslator: translator)

        let result = await pipeline.lookup(query: "  Quickly look up words in any app.  ")
        guard case .found(let entry) = result else {
            XCTFail("Expected .found for multi-word sentence, got \(result)")
            return
        }

        XCTAssertEqual(entry.word, "Quickly look up words in any app.")
        XCTAssertEqual(entry.lemma, "quickly look up words in any app.")
        XCTAssertNil(entry.kkPhonetic)
        XCTAssertEqual(entry.source, .cloud)
        XCTAssertEqual(entry.definitions, [
            DictionaryDefinition(partOfSpeech: "整句翻譯", meaning: "在任何應用程式中快速查詞。")
        ])
        XCTAssertTrue(entry.examples.isEmpty)
        XCTAssertNil(entry.audioURL)

        let queries = await translator.recordedQueries()
        XCTAssertEqual(queries, ["Quickly look up words in any app."])
    }

    func testPipelinePrioritizesCustomDictionaryOverSentenceTranslationForMultiWordPhrases() async throws {
        struct StubMultiWordCustomProvider: CustomDictionaryProviding {
            func lookup(term: String, lemma: String) async -> DictionaryEntry? {
                guard term == "cloudkit private db" || lemma == "cloudkit private db" else { return nil }
                return DictionaryEntry(
                    word: "CloudKit Private DB",
                    lemma: "cloudkit private db",
                    definitions: [
                        DictionaryDefinition(partOfSpeech: "n.", meaning: "使用者專屬的 iCloud 私有資料庫（自建詞條）")
                    ],
                    source: .custom
                )
            }
        }

        actor CountingSentenceTranslator: SentenceTranslating {
            private(set) var callCount = 0
            func translateToTraditionalChinese(_ text: String) async throws -> String? {
                callCount += 1
                return "雲端套件私有資料庫"
            }
            func count() -> Int { callCount }
        }

        let translator = CountingSentenceTranslator()
        let pipeline = try DictionaryPipeline.defaultOffline(
            customProvider: StubMultiWordCustomProvider(),
            sentenceTranslator: translator
        )

        let result = await pipeline.lookup(query: "CloudKit Private DB")
        guard case .found(let entry) = result else {
            XCTFail("Expected .found from Custom Dictionary, got \(result)")
            return
        }

        XCTAssertEqual(entry.source, .custom)
        XCTAssertEqual(entry.word, "CloudKit Private DB")
        XCTAssertEqual(entry.definitions.first?.meaning, "使用者專屬的 iCloud 私有資料庫（自建詞條）")

        let calls = await translator.count()
        XCTAssertEqual(calls, 0, "Custom dictionary match must take priority without calling sentenceTranslator")
    }

    func testPipelineDoesNotInvokeSentenceTranslatorForSingleWordQueries() async throws {
        actor CountingSentenceTranslator: SentenceTranslating {
            private(set) var callCount = 0
            func translateToTraditionalChinese(_ text: String) async throws -> String? {
                callCount += 1
                return "不應被呼叫"
            }
            func count() -> Int { callCount }
        }

        let translator = CountingSentenceTranslator()
        let pipeline = try DictionaryPipeline.defaultOffline(sentenceTranslator: translator)

        let result = await pipeline.lookup(query: "zzzzxxxxqqqq")
        guard case .notFound = result else {
            XCTFail("Expected .notFound for unknown single word, got \(result)")
            return
        }

        let calls = await translator.count()
        XCTAssertEqual(calls, 0)
    }
}
