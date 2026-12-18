import Foundation
import SwiftData
import XCTest
@testable import DelphinCore

final class CustomDictionaryTests: XCTestCase {

    private func makeInMemoryContainer() throws -> ModelContainer {
        try CustomDictionaryEntry.makeInMemoryContainer()
    }

    func testCreateAndFetchAllPersistsCustomEntryInSwiftData() async throws {
        let container = try makeInMemoryContainer()
        let repository = CustomDictionaryRepository(modelContainer: container)

        let created = try await repository.create(
            term: "  FSRS  ",
            phonetic: "[ɛf-ɛs-ɑr-ɛs]",
            definition: "自由間隔重複排程演算法（Free Spaced Repetition Scheduler）",
            examples: [
                "Delphin schedules flashcard reviews using FSRS.",
                "FSRS adapts intervals based on memory stability."
            ]
        )

        XCTAssertEqual(created.term, "FSRS")
        XCTAssertEqual(created.normalizedTerm, "fsrs")
        XCTAssertEqual(created.phonetic, "[ɛf-ɛs-ɑr-ɛs]")
        XCTAssertEqual(created.definition, "自由間隔重複排程演算法（Free Spaced Repetition Scheduler）")
        XCTAssertEqual(
            created.examples,
            [
                "Delphin schedules flashcard reviews using FSRS.",
                "FSRS adapts intervals based on memory stability."
            ]
        )

        let fetched = try await repository.fetchAll()
        XCTAssertEqual(fetched.count, 1)
        XCTAssertEqual(fetched.first, created)
    }

    func testUpdateAndDeleteCustomEntryPersistsChanges() async throws {
        let container = try makeInMemoryContainer()
        let repository = CustomDictionaryRepository(modelContainer: container)

        let created = try await repository.create(
            term: "Delphin",
            phonetic: "",
            definition: "跨平台查詞工具",
            examples: ["Delphin works offline."]
        )

        let updated = try await repository.update(
            id: created.id,
            term: "Delphin App",
            phonetic: "[ˋdɛlfɪn]",
            definition: "跨平台智慧英文學習與語境查詞系統",
            examples: [
                "Delphin App runs natively on macOS and iOS.",
                "  ",
                "It syncs custom entries via CloudKit."
            ]
        )

        XCTAssertEqual(updated.id, created.id)
        XCTAssertEqual(updated.term, "Delphin App")
        XCTAssertEqual(updated.normalizedTerm, "delphin app")
        XCTAssertEqual(updated.phonetic, "[ˋdɛlfɪn]")
        XCTAssertEqual(updated.definition, "跨平台智慧英文學習與語境查詞系統")
        XCTAssertEqual(
            updated.examples,
            [
                "Delphin App runs natively on macOS and iOS.",
                "It syncs custom entries via CloudKit."
            ]
        )
        XCTAssertGreaterThanOrEqual(updated.updatedAt, created.createdAt)

        let afterUpdate = try await repository.fetchAll()
        XCTAssertEqual(afterUpdate.count, 1)
        XCTAssertEqual(afterUpdate.first, updated)

        try await repository.delete(id: created.id)
        let afterDelete = try await repository.fetchAll()
        XCTAssertTrue(afterDelete.isEmpty)
    }

    func testCreateUpdateAndDeleteValidateInputsAndDuplicates() async throws {
        let container = try makeInMemoryContainer()
        let repository = CustomDictionaryRepository(modelContainer: container)

        do {
            _ = try await repository.create(term: "   ", definition: "定義")
            XCTFail("Expected emptyTerm error")
        } catch let error as CustomDictionaryError {
            XCTAssertEqual(error, .emptyTerm)
        }

        do {
            _ = try await repository.create(term: "FSRS", definition: "  \n ")
            XCTFail("Expected emptyDefinition error")
        } catch let error as CustomDictionaryError {
            XCTAssertEqual(error, .emptyDefinition)
        }

        let first = try await repository.create(term: "Zero-Config Pipeline", definition: "零設定管線")
        let second = try await repository.create(term: "Local OCR", definition: "本地辨識")

        // Duplicate normalized term on create
        do {
            _ = try await repository.create(term: "  zero-config   pipeline ", definition: "重複")
            XCTFail("Expected duplicateTerm error")
        } catch let error as CustomDictionaryError {
            XCTAssertEqual(error, .duplicateTerm("zero-config   pipeline"))
        }

        // Duplicate normalized term on update to another entry's term
        do {
            _ = try await repository.update(id: second.id, term: "ZERO-CONFIG PIPELINE", phonetic: "", definition: "碰撞", examples: [])
            XCTFail("Expected duplicateTerm error on update")
        } catch let error as CustomDictionaryError {
            XCTAssertEqual(error, .duplicateTerm("ZERO-CONFIG PIPELINE"))
        }

        // Updating self with same normalized term (case tweak) is allowed
        let tweaked = try await repository.update(
            id: first.id,
            term: "zero-config pipeline",
            phonetic: "",
            definition: "零設定查詢管線",
            examples: []
        )
        XCTAssertEqual(tweaked.term, "zero-config pipeline")

        // Unknown ID on delete
        let missingID = UUID()
        do {
            try await repository.delete(id: missingID)
            XCTFail("Expected entryNotFound error")
        } catch let error as CustomDictionaryError {
            XCTAssertEqual(error, .entryNotFound(missingID))
        }
    }

    func testSearchMatchesTermDefinitionAndExamplesCaseInsensitively() async throws {
        let container = try makeInMemoryContainer()
        let repository = CustomDictionaryRepository(modelContainer: container)

        let fsrs = try await repository.create(
            term: "FSRS",
            definition: "自由間隔重複排程演算法",
            examples: ["FSRS predicts memory recall probability."]
        )
        let phrase = try await repository.create(
            term: "Break the ice",
            definition: "打破僵局、開啟話題",
            examples: ["She told a joke to break the ice at the meeting."]
        )
        let widget = try await repository.create(
            term: "SwiftData",
            definition: "Apple 宣告式持久化框架",
            examples: ["Delphin stores custom entries in SwiftData."]
        )

        // Blank query returns all entries
        let all = try await repository.search(query: "   ")
        XCTAssertEqual(Set(all.map(\.id)), Set([fsrs.id, phrase.id, widget.id]))

        // Match by term (case-insensitive & whitespace normalized)
        let byTerm = try await repository.search(query: "break   THE")
        XCTAssertEqual(byTerm.map(\.id), [phrase.id])

        // Match by definition (Traditional Chinese)
        let byDefinition = try await repository.search(query: "間隔重複")
        XCTAssertEqual(byDefinition.map(\.id), [fsrs.id])

        // Match by example sentence
        let byExample = try await repository.search(query: "meeting")
        XCTAssertEqual(byExample.map(\.id), [phrase.id])

        // No match
        let none = try await repository.search(query: "nonexistent-keyword")
        XCTAssertTrue(none.isEmpty)
    }

    func testProviderResolvesExactSingleWordAndMultiWordPhrasesWithCustomSource() async throws {
        let container = try makeInMemoryContainer()
        let repository = CustomDictionaryRepository(modelContainer: container)
        let provider = SwiftDataCustomDictionaryProvider(modelContainer: container)

        _ = try await repository.create(
            term: "FSRS",
            phonetic: "[ɛf-ɛs-ɑr-ɛs]",
            definition: "自由間隔重複排程演算法",
            examples: [
                "FSRS calculates optimal review intervals.",
                "We adopted FSRS in Delphin."
            ]
        )
        _ = try await repository.create(
            term: "Break the ice",
            phonetic: "",
            definition: "打破僵局、開啟對話",
            examples: ["A warm smile helps break the ice."]
        )

        let acronymMatch = await provider.lookup(term: "fsrs", lemma: "fsr")
        XCTAssertEqual(acronymMatch?.source, .custom)
        XCTAssertEqual(acronymMatch?.word, "FSRS")
        XCTAssertEqual(acronymMatch?.lemma, "fsrs")
        XCTAssertEqual(acronymMatch?.kkPhonetic, "[ɛf-ɛs-ɑr-ɛs]")
        XCTAssertEqual(acronymMatch?.definitions.first?.meaning, "自由間隔重複排程演算法")
        XCTAssertEqual(
            acronymMatch?.examples.map(\.english),
            [
                "FSRS calculates optimal review intervals.",
                "We adopted FSRS in Delphin."
            ]
        )

        let phraseMatch = await provider.lookup(term: "  break   the   ice ", lemma: "break   the   ice")
        XCTAssertEqual(phraseMatch?.source, .custom)
        XCTAssertEqual(phraseMatch?.word, "Break the ice")
        XCTAssertNil(phraseMatch?.kkPhonetic, "Empty custom phonetic should map to nil so pipeline can fall back")
        XCTAssertEqual(phraseMatch?.definitions.first?.meaning, "打破僵局、開啟對話")
        XCTAssertEqual(phraseMatch?.examples.map(\.english), ["A warm smile helps break the ice."])

        let miss = await provider.lookup(term: "unknown", lemma: "unknown")
        XCTAssertNil(miss)
    }

    func testProviderResolvesLemmatizedFormsAndPrefersExactMatchOverLemma() async throws {
        let container = try makeInMemoryContainer()
        let repository = CustomDictionaryRepository(modelContainer: container)
        let provider = SwiftDataCustomDictionaryProvider(modelContainer: container)

        _ = try await repository.create(
            term: "grok",
            definition: "深刻且直覺地徹底理解",
            examples: ["It took a week to grok Swift 6 concurrency."]
        )
        _ = try await repository.create(
            term: "kube",
            definition: "Kubernetes 簡稱（單數）"
        )
        _ = try await repository.create(
            term: "kubes",
            definition: "Kubernetes 叢集群（複數特指）"
        )

        // Inflected query resolves to custom base term via lemma / lemmatizer candidates
        let inflected = await provider.lookup(term: "grokking", lemma: "grok")
        XCTAssertEqual(inflected?.source, .custom)
        XCTAssertEqual(inflected?.word, "grok")
        XCTAssertEqual(inflected?.definitions.first?.meaning, "深刻且直覺地徹底理解")

        // Even if caller passes un-lemmatized lemma for a non-offline custom verb, provider resolves via candidates
        let pastTense = await provider.lookup(term: "grokked", lemma: "grokked")
        XCTAssertEqual(pastTense?.source, .custom)
        XCTAssertEqual(pastTense?.word, "grok")

        // Exact match takes priority over lemma match when both exist
        let exactPlural = await provider.lookup(term: "kubes", lemma: "kube")
        XCTAssertEqual(exactPlural?.word, "kubes")
        XCTAssertEqual(exactPlural?.definitions.first?.meaning, "Kubernetes 叢集群（複數特指）")
    }

    func testDictionaryPipelinePrioritizesSwiftDataCustomDictionaryOverOfflineAndSupportsPhrases() async throws {
        let container = try makeInMemoryContainer()
        let repository = CustomDictionaryRepository(modelContainer: container)
        let provider = SwiftDataCustomDictionaryProvider(repository: repository)
        let pipeline = try DictionaryPipeline.defaultOffline(customProvider: provider)

        // 1. Custom override for a word that also exists in bundled offline SQLite dictionary
        _ = try await repository.create(
            term: "Swift",
            phonetic: "",
            definition: "Apple 系統程式語言（自建詞條）",
            examples: ["Delphin is built with Swift 6."]
        )
        // 2. Multi-word phrase not in offline dictionary
        _ = try await repository.create(
            term: "Out of the box",
            phonetic: "",
            definition: "開箱即用、無需額外設定",
            examples: ["Delphin works out of the box without API keys."]
        )
        // 3. Domain term not in offline dictionary (for lemmatized lookup)
        _ = try await repository.create(
            term: "memoize",
            definition: "記憶化快取計算結果",
            examples: ["We memoize expensive dictionary queries."]
        )

        // Priority over offline + inherits offline KK phonetic when custom phonetic is empty + attaches offline entry
        let swiftResult = await pipeline.lookup(query: "Swift")
        guard case .found(let swiftEntry) = swiftResult else {
            XCTFail("Expected .found for 'Swift', got \(swiftResult)")
            return
        }
        XCTAssertEqual(swiftEntry.source, .custom)
        XCTAssertEqual(swiftEntry.word, "Swift")
        XCTAssertEqual(swiftEntry.definitions.first?.meaning, "Apple 系統程式語言（自建詞條）")
        XCTAssertNotNil(swiftEntry.kkPhonetic, "Should inherit offline KK phonetic when custom phonetic is blank")
        XCTAssertEqual(swiftEntry.additionalEntries.first?.source, .offline)

        // Multi-word phrase resolves directly from Layer 1
        let phraseResult = await pipeline.lookup(query: "  out  of  the  box ")
        guard case .found(let phraseEntry) = phraseResult else {
            XCTFail("Expected .found for custom phrase, got \(phraseResult)")
            return
        }
        XCTAssertEqual(phraseEntry.source, .custom)
        XCTAssertEqual(phraseEntry.word, "Out of the box")
        XCTAssertEqual(phraseEntry.definitions.first?.meaning, "開箱即用、無需額外設定")
        XCTAssertTrue(phraseEntry.additionalEntries.isEmpty)

        // Inflected custom word resolves via lemmatization
        let inflectedResult = await pipeline.lookup(query: "memoizing")
        guard case .found(let inflectedEntry) = inflectedResult else {
            XCTFail("Expected .found for inflected custom word 'memoizing', got \(inflectedResult)")
            return
        }
        XCTAssertEqual(inflectedEntry.source, .custom)
        XCTAssertEqual(inflectedEntry.word, "memoize")

        // Non-custom word falls through cleanly to offline SQLite dictionary
        let offlineResult = await pipeline.lookup(query: "algorithm")
        guard case .found(let offlineEntry) = offlineResult else {
            XCTFail("Expected .found from offline dictionary for 'algorithm', got \(offlineResult)")
            return
        }
        XCTAssertEqual(offlineEntry.source, .offline)
        XCTAssertEqual(offlineEntry.lemma, "algorithm")

        // Verify < 50ms latency for Custom Dictionary lookup
        let clock = ContinuousClock()
        let elapsed = await clock.measure {
            _ = await pipeline.lookup(query: "Out of the box")
        }
        XCTAssertLessThan(elapsed, .milliseconds(50))
    }
}
