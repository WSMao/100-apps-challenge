import Foundation
import Testing
import DelphinCore
@testable import DelphinMacKit

@Suite("FlashcardReviewViewModel")
@MainActor
struct FlashcardReviewViewModelTests {

    private func makeEntry(_ word: String, lemma: String? = nil) -> DictionaryEntry {
        DictionaryEntry(
            word: word,
            lemma: lemma ?? word,
            kkPhonetic: "[\(word)]",
            definitions: [DictionaryDefinition(partOfSpeech: "n.", meaning: "釋義：\(word)")],
            examples: [BilingualExample(english: "Example for \(word).", traditionalChinese: "\(word) 的例句。")],
            source: .offline
        )
    }

    @Test("Loads saved flashcards with accumulated contexts and deletes cards")
    func loadsFlashcardsAndDeletes() throws {
        let container = try FlashcardRepository.makeInMemoryContainer()
        let repo = FlashcardRepository(modelContainer: container)
        let now = Date(timeIntervalSince1970: 1_700_000_000)

        try repo.saveFromLookup(
            entry: makeEntry("running", lemma: "run"),
            contextSentence: "She is running fast.",
            sourceApp: "com.apple.Safari",
            now: now
        )
        try repo.saveFromLookup(
            entry: makeEntry("runs", lemma: "run"),
            contextSentence: "He runs every morning.",
            sourceApp: "com.apple.Books",
            now: now.addingTimeInterval(60)
        )
        try repo.saveFromLookup(
            entry: makeEntry("dolphin"),
            contextSentence: "A dolphin leaps from the waves.",
            sourceApp: "com.apple.Preview",
            now: now.addingTimeInterval(120)
        )

        let vm = FlashcardReviewViewModel(repository: repo)
        vm.refresh(asOf: now.addingTimeInterval(200))

        #expect(vm.allFlashcards.count == 2)
        let runCard = try #require(vm.allFlashcards.first { $0.lemma == "run" })
        #expect(runCard.encounterCount == 2)
        #expect((runCard.contexts ?? []).count == 2)

        vm.searchQuery = "dolphin"
        #expect(vm.filteredFlashcards.count == 1)
        #expect(vm.filteredFlashcards.first?.lemma == "dolphin")

        vm.searchQuery = ""
        vm.deleteFlashcard(runCard, asOf: now.addingTimeInterval(200))
        #expect(vm.allFlashcards.count == 1)
        #expect(vm.allFlashcards.first?.lemma == "dolphin")
    }

    @Test("Flips due card, previews intervals, submits FSRS ratings, and updates stats")
    func reviewsDueCardsAndUpdatesStats() throws {
        let container = try FlashcardRepository.makeInMemoryContainer()
        let repo = FlashcardRepository(modelContainer: container)
        let now = Date(timeIntervalSince1970: 1_700_000_000)

        try repo.saveFromLookup(entry: makeEntry("alpha"), contextSentence: "Alpha context.", now: now)
        try repo.saveFromLookup(entry: makeEntry("beta"), contextSentence: "Beta context.", now: now.addingTimeInterval(10))

        let vm = FlashcardReviewViewModel(repository: repo)
        vm.refresh(asOf: now.addingTimeInterval(60))

        #expect(vm.dueCards.count == 2)
        #expect(vm.currentReviewCard?.lemma == "alpha")
        #expect(vm.isAnswerRevealed == false)

        let previews = vm.intervalPreviews(asOf: now.addingTimeInterval(60))
        #expect(previews.count == 4)

        vm.revealAnswer()
        #expect(vm.isAnswerRevealed == true)

        vm.rateCurrentCard(.good, asOf: now.addingTimeInterval(60))

        #expect(vm.isAnswerRevealed == false)
        #expect(vm.stats.reviewedTodayCount == 1)
        #expect(vm.stats.dueCount == 1)
        #expect(vm.stats.retentionRate == 1.0)
        #expect(vm.currentReviewCard?.lemma == "beta")

        vm.revealAnswer()
        vm.rateCurrentCard(.again, asOf: now.addingTimeInterval(65))

        #expect(vm.stats.reviewedTodayCount == 2)
        #expect(vm.stats.retentionRate == 0.5)
    }
}
