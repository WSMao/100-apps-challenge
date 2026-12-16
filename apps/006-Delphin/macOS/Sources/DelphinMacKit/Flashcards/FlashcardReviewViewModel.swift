import Foundation
import Observation
import DelphinCore

/// ViewModel managing the Flashcards browser (with accumulated contexts) and FSRS review sessions.
@MainActor
@Observable
public final class FlashcardReviewViewModel {
    public private(set) var allFlashcards: [Flashcard] = []
    public private(set) var dueCards: [Flashcard] = []
    public private(set) var stats: ReviewStats = ReviewStats(
        dueCount: 0,
        totalCount: 0,
        reviewedTodayCount: 0,
        masteredCount: 0,
        retentionRate: 0
    )
    public private(set) var isAnswerRevealed: Bool = false
    public private(set) var errorMessage: String?
    public var searchQuery: String = ""

    private let repository: FlashcardRepository
    private let pronunciationService: PronunciationService?

    public var filteredFlashcards: [Flashcard] {
        let trimmed = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return allFlashcards }
        return allFlashcards.filter { card in
            if card.word.localizedCaseInsensitiveContains(trimmed) || card.lemma.localizedCaseInsensitiveContains(trimmed) {
                return true
            }
            if card.definitions.contains(where: { $0.meaning.localizedCaseInsensitiveContains(trimmed) }) {
                return true
            }
            return (card.contexts ?? []).contains(where: { $0.sentence.localizedCaseInsensitiveContains(trimmed) })
        }
    }

    public var currentReviewCard: Flashcard? {
        dueCards.first
    }

    public init(
        repository: FlashcardRepository,
        pronunciationService: PronunciationService? = nil
    ) {
        self.repository = repository
        self.pronunciationService = pronunciationService
    }

    public func refresh(asOf now: Date = Date()) {
        do {
            allFlashcards = try repository.fetchAll()
            dueCards = try repository.fetchDueCards(asOf: now)
            stats = try repository.reviewStats(asOf: now)
            if dueCards.isEmpty {
                isAnswerRevealed = false
            }
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func revealAnswer() {
        guard currentReviewCard != nil else { return }
        isAnswerRevealed = true
    }

    public func intervalPreviews(asOf now: Date = Date()) -> [FSRSRating: FSRSScheduleResult] {
        guard let card = currentReviewCard else { return [:] }
        return repository.scheduler.previewAllRatings(card: card.fsrsState, now: now)
    }

    public func rateCurrentCard(_ rating: FSRSRating, asOf now: Date = Date()) {
        guard let card = currentReviewCard else { return }
        do {
            try repository.recordReview(flashcard: card, rating: rating, now: now)
            isAnswerRevealed = false
            refresh(asOf: now)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func deleteFlashcard(_ flashcard: Flashcard, asOf now: Date = Date()) {
        do {
            try repository.delete(flashcard: flashcard)
            refresh(asOf: now)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func playWord(for flashcard: Flashcard) async {
        await pronunciationService?.playWord(flashcard.word, audioURL: flashcard.audioURL)
    }

    public static func formattedInterval(days: Double) -> String {
        if days < 1.0 {
            let minutes = max(1, Int((days * 1440.0).rounded()))
            return "\(minutes)m"
        }
        let roundedDays = Int(days.rounded())
        if roundedDays < 30 {
            return "\(roundedDays)d"
        }
        let months = Double(roundedDays) / 30.0
        if months < 12 {
            return String(format: "%.1fmo", months)
        }
        let years = Double(roundedDays) / 365.0
        return String(format: "%.1fy", years)
    }
}
