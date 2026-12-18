import Foundation
import SwiftData
import Testing
@testable import DelphinIOSKit
import DelphinCore

@Suite("Slice 3: iOS FSRS Review ViewModel (Flip/Rate Progression, Contexts, Stats, Pronunciation)")
struct IOSReviewViewModelTests {

    @MainActor
    private func makeFixtures(now: Date) throws -> (
        repo: FlashcardRepository,
        speechSpy: SpySpeechSynthesizer,
        viewModel: IOSReviewViewModel
    ) {
        let container = try DelphinSyncContainerFactory.makeInMemoryContainer()
        let repo = FlashcardRepository(modelContainer: container)
        let speechSpy = SpySpeechSynthesizer()
        let pronunciation = PronunciationService(
            audioPlayer: SpyAudioPlayer(),
            speechSynthesizer: speechSpy
        )
        let viewModel = IOSReviewViewModel(
            flashcardRepository: repo,
            pronunciationService: pronunciation,
            clock: { now }
        )
        return (repo, speechSpy, viewModel)
    }

    @Test("Loads due queue, accumulated original contexts, encounter count, and 4 FSRS rating previews")
    @MainActor
    func loadsDueCardContextsAndRatingPreviews() throws {
        let baseDate = Date(timeIntervalSince1970: 1_765_000_000)
        let fixtures = try makeFixtures(now: baseDate)

        let entry = DictionaryEntry(
            word: "resilient",
            lemma: "resilient",
            kkPhonetic: "[rɪˈzɪljənt]",
            definitions: [DictionaryDefinition(partOfSpeech: "adj.", meaning: "有彈性的；能迅速恢復的")],
            source: .offline
        )
        _ = try fixtures.repo.saveFromLookup(
            entry: entry,
            contextSentence: "Distributed systems should be resilient to failure.",
            sourceApp: "Safari",
            now: baseDate.addingTimeInterval(-3600)
        )
        _ = try fixtures.repo.saveFromLookup(
            entry: entry,
            contextSentence: "She remained resilient throughout the challenge.",
            sourceApp: "PDF Reader",
            now: baseDate.addingTimeInterval(-1800)
        )

        fixtures.viewModel.loadQueue()

        #expect(fixtures.viewModel.hasDueCards == true)
        #expect(fixtures.viewModel.currentCard?.word == "resilient")
        #expect(fixtures.viewModel.currentCard?.encounterCount == 2)
        #expect(fixtures.viewModel.currentContexts.count == 2)
        #expect(fixtures.viewModel.isFlipped == false)
        #expect(fixtures.viewModel.ratingPreviews.count == 4)
        #expect(!fixtures.viewModel.formattedInterval(for: .again).isEmpty)
        #expect(!fixtures.viewModel.formattedInterval(for: .good).isEmpty)
        #expect(fixtures.viewModel.stats.dueCount == 1)
        #expect(fixtures.viewModel.stats.reviewedTodayCount == 0)
    }

    @Test("Flipping and rating cards advances queue and updates daily progress stats")
    @MainActor
    func flipAndRateCardsUpdatesStatsAndQueue() throws {
        let baseDate = Date(timeIntervalSince1970: 1_765_000_000)
        let fixtures = try makeFixtures(now: baseDate)

        let entry1 = DictionaryEntry(
            word: "ephemeral",
            lemma: "ephemeral",
            definitions: [DictionaryDefinition(partOfSpeech: "adj.", meaning: "短暫的")],
            source: .offline
        )
        let entry2 = DictionaryEntry(
            word: "ubiquitous",
            lemma: "ubiquitous",
            definitions: [DictionaryDefinition(partOfSpeech: "adj.", meaning: "無所不在的")],
            source: .offline
        )

        _ = try fixtures.repo.saveFromLookup(entry: entry1, now: baseDate.addingTimeInterval(-120))
        _ = try fixtures.repo.saveFromLookup(entry: entry2, now: baseDate.addingTimeInterval(-60))

        fixtures.viewModel.loadQueue()
        #expect(fixtures.viewModel.dueCards.count == 2)
        #expect(fixtures.viewModel.currentCard?.word == "ephemeral")

        fixtures.viewModel.flipCard()
        #expect(fixtures.viewModel.isFlipped == true)

        fixtures.viewModel.rateCurrentCard(.good)
        #expect(fixtures.viewModel.isFlipped == false)
        #expect(fixtures.viewModel.currentCard?.word == "ubiquitous")
        #expect(fixtures.viewModel.stats.reviewedTodayCount == 1)
        #expect(fixtures.viewModel.stats.dueCount == 1)
        #expect(fixtures.viewModel.stats.retentionRate == 1.0)

        fixtures.viewModel.flipCard()
        fixtures.viewModel.rateCurrentCard(.again)
        #expect(fixtures.viewModel.stats.reviewedTodayCount == 2)
        #expect(fixtures.viewModel.stats.retentionRate == 0.5)
        #expect(fixtures.viewModel.hasDueCards == false)
    }

    @Test("Pronounces active review card word and accumulated context sentence")
    @MainActor
    func pronouncesReviewCardWordAndContext() async throws {
        let baseDate = Date(timeIntervalSince1970: 1_765_000_000)
        let fixtures = try makeFixtures(now: baseDate)

        let entry = DictionaryEntry(
            word: "pragmatic",
            lemma: "pragmatic",
            definitions: [DictionaryDefinition(partOfSpeech: "adj.", meaning: "務實的")],
            source: .offline
        )
        _ = try fixtures.repo.saveFromLookup(
            entry: entry,
            contextSentence: "We took a pragmatic approach to shipping MVP.",
            now: baseDate
        )

        fixtures.viewModel.loadQueue()
        await fixtures.viewModel.playCurrentCardWord()
        #expect(fixtures.speechSpy.spokenTexts.contains("pragmatic"))

        let context = try #require(fixtures.viewModel.currentContexts.first)
        await fixtures.viewModel.playContextSentence(context)
        #expect(fixtures.speechSpy.spokenTexts.contains("We took a pragmatic approach to shipping MVP."))
    }
}
