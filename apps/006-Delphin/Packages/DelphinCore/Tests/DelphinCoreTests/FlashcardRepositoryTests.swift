import Foundation
import SwiftData
import XCTest
@testable import DelphinCore

@MainActor
final class FlashcardRepositoryTests: XCTestCase {
    private let baseDate = Date(timeIntervalSince1970: 1_700_000_000) // 2023-11-14T22:13:20Z

    private func makeEntry(
        word: String = "serendipity",
        lemma: String = "serendipity",
        kkPhonetic: String? = "[͵sɛrənˋdɪpətɪ]",
        definitions: [DictionaryDefinition] = [
            DictionaryDefinition(partOfSpeech: "n.", meaning: "意外發現珍奇事物的運氣；機緣巧合")
        ],
        examples: [BilingualExample] = [
            BilingualExample(
                english: "Finding that rare book was pure serendipity.",
                traditionalChinese: "找到那本珍稀書籍純屬機緣巧合。"
            )
        ]
    ) -> DictionaryEntry {
        DictionaryEntry(
            word: word,
            lemma: lemma,
            kkPhonetic: kkPhonetic,
            definitions: definitions,
            examples: examples,
            source: .offline
        )
    }

    func testSaveFromLookupCreatesStructuredFlashcardWithContextAndInitialFSRSState() throws {
        let container = try FlashcardRepository.makeInMemoryContainer()
        let repository = FlashcardRepository(modelContainer: container)
        let entry = makeEntry()

        let card = try repository.saveFromLookup(
            entry: entry,
            contextSentence: "Their meeting at the conference was pure serendipity.",
            sourceApp: "Safari",
            sourceURL: "https://example.com/article",
            now: baseDate
        )

        XCTAssertEqual(card.word, "serendipity")
        XCTAssertEqual(card.lemma, "serendipity")
        XCTAssertEqual(card.kkPhonetic, "[͵sɛrənˋdɪpətɪ]")
        XCTAssertEqual(card.definitions, entry.definitions)
        XCTAssertEqual(card.examples, entry.examples)
        XCTAssertEqual(card.encounterCount, 1)
        XCTAssertEqual(card.state, .new)
        XCTAssertEqual(card.reps, 0)
        XCTAssertEqual(card.lapses, 0)
        XCTAssertEqual(card.dueAt, baseDate)
        XCTAssertEqual(card.createdAt, baseDate)
        XCTAssertEqual(card.updatedAt, baseDate)

        let contexts = card.contexts ?? []
        XCTAssertEqual(contexts.count, 1)
        XCTAssertEqual(contexts.first?.sentence, "Their meeting at the conference was pure serendipity.")
        XCTAssertEqual(contexts.first?.sourceApp, "Safari")
        XCTAssertEqual(contexts.first?.sourceURL, "https://example.com/article")
        XCTAssertEqual(contexts.first?.capturedAt, baseDate)

        let all = try repository.fetchAll()
        XCTAssertEqual(all.count, 1)
        XCTAssertEqual(all.first?.lemma, "serendipity")
    }

    func testSavingInflectedVariantsDeduplicatesByLemmaAndAccumulatesContexts() throws {
        let container = try FlashcardRepository.makeInMemoryContainer()
        let repository = FlashcardRepository(modelContainer: container)

        let runningEntry = makeEntry(
            word: "running",
            lemma: "running", // intentionally un-lemmatized to verify repository lemmatizes
            kkPhonetic: "[rʌn]",
            definitions: [DictionaryDefinition(partOfSpeech: "v.", meaning: "跑；奔跑")],
            examples: []
        )
        let ranEntry = makeEntry(
            word: "ran",
            lemma: "ran",
            kkPhonetic: "[rʌn]",
            definitions: [DictionaryDefinition(partOfSpeech: "v.", meaning: "跑；奔跑")],
            examples: [
                BilingualExample(english: "She ran a marathon.", traditionalChinese: "她跑了一場馬拉松。")
            ]
        )
        let runEntry = makeEntry(
            word: "Run",
            lemma: "run",
            kkPhonetic: "[rʌn]",
            definitions: [DictionaryDefinition(partOfSpeech: "v.", meaning: "跑；奔跑")],
            examples: []
        )

        let t1 = baseDate
        let t2 = baseDate.addingTimeInterval(3600)
        let t3 = baseDate.addingTimeInterval(7200)

        let first = try repository.saveFromLookup(
            entry: runningEntry,
            contextSentence: "He is running late for the meeting.",
            sourceApp: "Mail",
            now: t1
        )
        let second = try repository.saveFromLookup(
            entry: ranEntry,
            contextSentence: "She ran across the park at dawn.",
            sourceApp: "Safari",
            sourceURL: "https://news.example.com/1",
            now: t2
        )
        let third = try repository.saveFromLookup(
            entry: runEntry,
            contextSentence: "We run automated tests on every commit.",
            sourceApp: "Xcode",
            now: t3
        )

        XCTAssertEqual(first.id, second.id)
        XCTAssertEqual(second.id, third.id)

        let all = try repository.fetchAll()
        XCTAssertEqual(all.count, 1)

        let stored = try XCTUnwrap(repository.fetchByLemma("running"))
        XCTAssertEqual(stored.lemma, "run")
        XCTAssertEqual(stored.encounterCount, 3)
        XCTAssertEqual(stored.updatedAt, t3)
        XCTAssertEqual(stored.examples.count, 1, "Later lookup should enrich missing examples")

        let sentences = (stored.contexts ?? []).sorted(by: { $0.capturedAt < $1.capturedAt }).map(\.sentence)
        XCTAssertEqual(sentences, [
            "He is running late for the meeting.",
            "She ran across the park at dawn.",
            "We run automated tests on every commit."
        ])
    }

    func testRecordReviewUpdatesFSRSStateLogsReviewAndAdvancesDueQueue() throws {
        let container = try FlashcardRepository.makeInMemoryContainer()
        let repository = FlashcardRepository(modelContainer: container)

        let cardA = try repository.saveFromLookup(
            entry: makeEntry(word: "ephemeral", lemma: "ephemeral"),
            contextSentence: "Fame can be ephemeral.",
            now: baseDate
        )
        let cardB = try repository.saveFromLookup(
            entry: makeEntry(word: "ubiquitous", lemma: "ubiquitous"),
            contextSentence: "Smartphones are ubiquitous.",
            now: baseDate.addingTimeInterval(60)
        )

        // Initially both cards are due at baseDate + 60s, ordered by dueAt ascending
        let initialDue = try repository.fetchDueCards(asOf: baseDate.addingTimeInterval(60))
        XCTAssertEqual(initialDue.map(\.lemma), ["ephemeral", "ubiquitous"])

        // Review cardA with .good at baseDate + 120s
        let reviewTime = baseDate.addingTimeInterval(120)
        let result = try repository.recordReview(flashcard: cardA, rating: .good, now: reviewTime)

        XCTAssertEqual(cardA.state, .review)
        XCTAssertEqual(cardA.reps, 1)
        XCTAssertEqual(cardA.lastReviewedAt, reviewTime)
        XCTAssertEqual(cardA.dueAt, result.nextState.dueAt)
        XCTAssertGreaterThan(cardA.dueAt, reviewTime)
        XCTAssertEqual((cardA.reviewLogs ?? []).count, 1)
        XCTAssertEqual(cardA.reviewLogs?.first?.rating, .good)
        XCTAssertEqual(cardA.reviewLogs?.first?.reviewedAt, reviewTime)

        // Only cardB remains due immediately after review
        let remainingDue = try repository.fetchDueCards(asOf: reviewTime)
        XCTAssertEqual(remainingDue.map(\.lemma), ["ubiquitous"])

        // Once clock reaches cardA's next dueAt, both are due again
        let futureDue = try repository.fetchDueCards(asOf: result.nextState.dueAt)
        XCTAssertEqual(Set(futureDue.map(\.lemma)), ["ephemeral", "ubiquitous"])
        XCTAssertEqual(cardB.reps, 0)
    }

    func testDeleteFlashcardRemovesCardAndCascadesContextsAndReviewLogs() throws {
        let container = try FlashcardRepository.makeInMemoryContainer()
        let repository = FlashcardRepository(modelContainer: container)

        let card = try repository.saveFromLookup(
            entry: makeEntry(word: "resilient", lemma: "resilient"),
            contextSentence: "The system is resilient to transient faults.",
            now: baseDate
        )
        _ = try repository.recordReview(flashcard: card, rating: .good, now: baseDate.addingTimeInterval(30))

        try repository.delete(flashcard: card)

        XCTAssertTrue(try repository.fetchAll().isEmpty)
        let remainingContexts = try container.mainContext.fetch(FetchDescriptor<ContextEntry>())
        let remainingLogs = try container.mainContext.fetch(FetchDescriptor<ReviewLog>())
        XCTAssertTrue(remainingContexts.isEmpty)
        XCTAssertTrue(remainingLogs.isEmpty)
    }

    func testReviewStatsComputesDueTotalReviewedTodayMasteredAndRetentionRate() throws {
        var utcCalendar = Calendar(identifier: .gregorian)
        utcCalendar.timeZone = TimeZone(secondsFromGMT: 0)!

        let container = try FlashcardRepository.makeInMemoryContainer()
        let repository = FlashcardRepository(modelContainer: container, calendar: utcCalendar)

        // Day 0: 2023-11-14 12:00:00 UTC
        let day0 = Date(timeIntervalSince1970: 1_700_000_000)

        // Card 1: review with .easy repeatedly until stability >= 21 days
        let masteredCard = try repository.saveFromLookup(
            entry: makeEntry(word: "algorithm", lemma: "algorithm"),
            contextSentence: "This algorithm runs in linear time.",
            now: day0
        )
        var cursor = day0
        var easyReviews = 0
        while masteredCard.stability < 21.0 {
            let result = try repository.recordReview(flashcard: masteredCard, rating: .easy, now: cursor)
            easyReviews += 1
            if masteredCard.stability < 21.0 {
                cursor = result.nextState.dueAt
            }
        }
        let today = cursor // final review of masteredCard happened on `today`
        let yesterday = today.addingTimeInterval(-86_400)

        // Card 2: created and lapsed with .again yesterday (still due today)
        let lapsedCard = try repository.saveFromLookup(
            entry: makeEntry(word: "dolphin", lemma: "dolphin"),
            contextSentence: "A dolphin has remarkable long-term memory.",
            now: yesterday
        )
        _ = try repository.recordReview(flashcard: lapsedCard, rating: .again, now: yesterday)

        // Card 3: brand new card created today (due today)
        _ = try repository.saveFromLookup(
            entry: makeEntry(word: "context", lemma: "context"),
            contextSentence: "Meaning depends on context.",
            now: today
        )

        let stats = try repository.reviewStats(asOf: today)
        XCTAssertEqual(stats.totalCount, 3)
        XCTAssertEqual(stats.dueCount, 2)
        XCTAssertEqual(stats.reviewedTodayCount, 1)
        XCTAssertEqual(stats.masteredCount, 1)

        let expectedRetention = Double(easyReviews) / Double(easyReviews + 1)
        XCTAssertEqual(stats.retentionRate, expectedRetention, accuracy: 1e-9)
    }
}
