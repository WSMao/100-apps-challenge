import Foundation
import XCTest
@testable import DelphinCore

final class DictionaryPipelineTests: XCTestCase {

    func testLookupValidWordReturnsStructuredOfflineEntry() async throws {
        let pipeline = try DictionaryPipeline.defaultOffline()

        let result = await pipeline.lookup(query: "  Algorithm  ")

        guard case .found(let entry) = result else {
            XCTFail("Expected .found for 'Algorithm', got \(result)")
            return
        }

        XCTAssertEqual(entry.word, "algorithm")
        XCTAssertEqual(entry.lemma, "algorithm")
        XCTAssertEqual(entry.kkPhonetic, "[ˋælgə͵rɪðəm]")
        XCTAssertEqual(entry.source, .offline)
        XCTAssertTrue(
            entry.definitions.contains(where: { $0.partOfSpeech == "n." && $0.meaning.contains("演算法") }),
            "Expected Traditional Chinese definition for 'algorithm', got \(entry.definitions)"
        )
    }

    func testLookupLatencyUnder50ms() async throws {
        let pipeline = try DictionaryPipeline.defaultOffline()

        let clock = ContinuousClock()
        let elapsed = await clock.measure {
            let result = await pipeline.lookup(query: "serendipity")
            if case .found(let entry) = result {
                XCTAssertEqual(entry.lemma, "serendipity")
            } else {
                XCTFail("Expected 'serendipity' to be found in bundled offline dictionary")
            }
        }
        XCTAssertLessThan(elapsed, .milliseconds(50))
    }

    func testLookupLemmatizesPluralNouns() async throws {
        let pipeline = try DictionaryPipeline.defaultOffline()
        let cases: [(query: String, expectedLemma: String)] = [
            ("apples", "apple"),
            ("boxes", "box"),
            ("stories", "story"),
            ("knives", "knife"),
            ("children", "child"),
            ("mice", "mouse")
        ]

        for (query, expectedLemma) in cases {
            let result = await pipeline.lookup(query: query)
            guard case .found(let entry) = result else {
                XCTFail("Expected .found for plural '\(query)', got \(result)")
                continue
            }
            XCTAssertEqual(entry.lemma, expectedLemma, "Unexpected lemma for '\(query)'")
        }
    }

    func testLookupLemmatizesInflectedVerbsAndAdjectives() async throws {
        let pipeline = try DictionaryPipeline.defaultOffline()
        let cases: [(query: String, expectedLemma: String)] = [
            ("running", "run"),
            ("making", "make"),
            ("studied", "study"),
            ("stopped", "stop"),
            ("went", "go"),
            ("written", "write"),
            ("brought", "bring"),
            ("faster", "fast"),
            ("happiest", "happy"),
            ("bigger", "big"),
            ("better", "good")
        ]

        for (query, expectedLemma) in cases {
            let result = await pipeline.lookup(query: query)
            guard case .found(let entry) = result else {
                XCTFail("Expected .found for inflected form '\(query)', got \(result)")
                continue
            }
            XCTAssertEqual(entry.lemma, expectedLemma, "Unexpected lemma for '\(query)'")
        }
    }

    func testLookupMisspelledWordReturnsNotFoundWithRankedSuggestions() async throws {
        let pipeline = try DictionaryPipeline.defaultOffline()
        let cases: [(typo: String, expectedTop: String)] = [
            ("aplep", "apple"),
            ("algoritm", "algorithm"),
            ("recieve", "receive"),
            ("developement", "development")
        ]

        for (typo, expectedTop) in cases {
            let result = await pipeline.lookup(query: typo)
            guard case .notFound(let query, let suggestions) = result else {
                XCTFail("Expected .notFound for typo '\(typo)', got \(result)")
                continue
            }
            XCTAssertEqual(query, typo)
            XCTAssertFalse(suggestions.isEmpty, "Expected suggestions for '\(typo)'")
            XCTAssertEqual(
                suggestions.first,
                expectedTop,
                "Expected '\(expectedTop)' as top suggestion for '\(typo)', got \(suggestions)"
            )
        }
    }

    func testLookupEmptyAndGibberishQueriesReturnNotFoundWithoutNoise() async throws {
        let pipeline = try DictionaryPipeline.defaultOffline()

        for blank in ["", "   \n\t  "] {
            let result = await pipeline.lookup(query: blank)
            XCTAssertEqual(result, .notFound(query: "", suggestions: []))
        }

        let gibberishResult = await pipeline.lookup(query: "zzzzxxxxqqqq")
        guard case .notFound(let query, let suggestions) = gibberishResult else {
            XCTFail("Expected .notFound for gibberish, got \(gibberishResult)")
            return
        }
        XCTAssertEqual(query, "zzzzxxxxqqqq")
        XCTAssertTrue(suggestions.isEmpty, "Expected no noisy suggestions for gibberish, got \(suggestions)")
    }

    func testCustomDictionaryTakesPriorityOverOfflineAndAttachesStandardEntry() async throws {
        struct StubCustomProvider: CustomDictionaryProviding {
            func lookup(term: String, lemma: String) async -> DictionaryEntry? {
                guard term == "swift" || lemma == "swift" else { return nil }
                return DictionaryEntry(
                    word: "Swift",
                    lemma: "swift",
                    kkPhonetic: "[swɪft]",
                    definitions: [DictionaryDefinition(partOfSpeech: "n.", meaning: "Apple 跨平台系統程式語言（自建詞條）")],
                    examples: [BilingualExample(english: "DelphinCore is written in Swift 6.", traditionalChinese: "DelphinCore 使用 Swift 6 撰寫。")],
                    source: .custom
                )
            }
        }

        let store = try SQLiteOfflineDictionaryStore.bundled()
        let pipeline = DictionaryPipeline(offlineStore: store, customProvider: StubCustomProvider())

        let result = await pipeline.lookup(query: "Swift")
        guard case .found(let entry) = result else {
            XCTFail("Expected .found for custom entry 'Swift', got \(result)")
            return
        }

        XCTAssertEqual(entry.source, .custom)
        XCTAssertEqual(entry.definitions.first?.meaning, "Apple 跨平台系統程式語言（自建詞條）")
        XCTAssertEqual(entry.additionalEntries.count, 1)
        XCTAssertEqual(entry.additionalEntries.first?.source, .offline)
        XCTAssertEqual(entry.additionalEntries.first?.lemma, "swift")
    }

    func testCloudEnricherAugmentsOfflineEntryWithExamplesAndAudioURL() async throws {
        struct StubCloudEnricher: CloudDictionaryEnriching {
            func enrich(word: String, lemma: String) async throws -> CloudDictionaryEnrichment? {
                CloudDictionaryEnrichment(
                    examples: [
                        BilingualExample(english: "A dolphin swam beside the boat.", traditionalChinese: "一隻海豚在船邊游過。")
                    ],
                    audioURL: URL(string: "https://cdn.example.com/audio/dolphin.mp3")
                )
            }
        }

        let store = try SQLiteOfflineDictionaryStore.bundled()
        let pipeline = DictionaryPipeline(offlineStore: store, cloudEnricher: StubCloudEnricher())

        let result = await pipeline.lookup(query: "dolphin")
        guard case .found(let entry) = result else {
            XCTFail("Expected .found for 'dolphin', got \(result)")
            return
        }

        XCTAssertEqual(entry.source, .offline)
        XCTAssertEqual(entry.kkPhonetic, "[ˋdɑlfɪn]")
        XCTAssertEqual(entry.examples.count, 1)
        XCTAssertEqual(entry.examples.first?.traditionalChinese, "一隻海豚在船邊游過。")
        XCTAssertEqual(entry.audioURL, URL(string: "https://cdn.example.com/audio/dolphin.mp3"))
    }

    func testCloudEnricherFailureGracefullyDegradesToOfflineEntry() async throws {
        struct FailingCloudEnricher: CloudDictionaryEnriching {
            struct SimulatedOfflineError: Error {}
            func enrich(word: String, lemma: String) async throws -> CloudDictionaryEnrichment? {
                throw SimulatedOfflineError()
            }
        }

        let store = try SQLiteOfflineDictionaryStore.bundled()
        let pipeline = DictionaryPipeline(offlineStore: store, cloudEnricher: FailingCloudEnricher())

        let result = await pipeline.lookup(query: "dolphin")
        guard case .found(let entry) = result else {
            XCTFail("Expected graceful degradation to .found for 'dolphin', got \(result)")
            return
        }

        XCTAssertEqual(entry.source, .offline)
        XCTAssertEqual(entry.lemma, "dolphin")
        XCTAssertTrue(entry.definitions.contains(where: { $0.meaning.contains("海豚") }))
    }
}
