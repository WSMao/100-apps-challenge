import Foundation
import Observation
import DelphinCore

/// ViewModel powering the mobile FSRS flashcard flip/swipe review session,
/// accumulated context display, pronunciation playback, and daily progress stats.
@MainActor
@Observable
public final class IOSReviewViewModel {
    public private(set) var dueCards: [Flashcard] = []
    public private(set) var isFlipped: Bool = false
    public private(set) var stats: ReviewStats = ReviewStats(
        dueCount: 0,
        totalCount: 0,
        reviewedTodayCount: 0,
        masteredCount: 0,
        retentionRate: 0
    )
    public private(set) var ratingPreviews: [FSRSRating: FSRSScheduleResult] = [:]
    public private(set) var errorMessage: String?

    private let flashcardRepository: FlashcardRepository
    public let pronunciationService: PronunciationService
    private let clock: @Sendable () -> Date

    public init(
        flashcardRepository: FlashcardRepository,
        pronunciationService: PronunciationService = PronunciationService(),
        clock: @escaping @Sendable () -> Date = { Date() }
    ) {
        self.flashcardRepository = flashcardRepository
        self.pronunciationService = pronunciationService
        self.clock = clock
    }

    // MARK: - Derived State

    public var currentCard: Flashcard? {
        dueCards.first
    }

    public var hasDueCards: Bool {
        !dueCards.isEmpty
    }

    /// Accumulated original contexts for the active card, newest first.
    public var currentContexts: [ContextEntry] {
        (currentCard?.contexts ?? []).sorted { $0.capturedAt > $1.capturedAt }
    }

    public var retentionPercentageText: String {
        "\(Int((stats.retentionRate * 100).rounded()))%"
    }

    public var isPlayingCurrentWord: Bool {
        guard let word = currentCard?.word else { return false }
        return pronunciationService.activeTarget == .word(word)
    }

    public func isPlayingContext(_ context: ContextEntry) -> Bool {
        pronunciationService.activeTarget == .sentence(
            id: contextPlaybackID(context),
            text: context.sentence
        )
    }

    // MARK: - Actions

    /// Loads due flashcards and daily progress statistics as of the current clock time.
    public func loadQueue() {
        let now = clock()
        errorMessage = nil
        do {
            dueCards = try flashcardRepository.fetchDueCards(asOf: now)
            stats = try flashcardRepository.reviewStats(asOf: now)
            isFlipped = false
            refreshRatingPreviews(now: now)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func flipCard() {
        isFlipped.toggle()
    }

    public func setFlipped(_ flipped: Bool) {
        isFlipped = flipped
    }

    /// Applies an FSRS rating (`Again`, `Hard`, `Good`, `Easy`) to the active card,
    /// persists the updated memory state, and advances to the next due card.
    public func rateCurrentCard(_ rating: FSRSRating) {
        guard let card = currentCard else { return }
        let now = clock()
        errorMessage = nil
        pronunciationService.stop()

        do {
            _ = try flashcardRepository.recordReview(flashcard: card, rating: rating, now: now)
            dueCards = try flashcardRepository.fetchDueCards(asOf: now)
            stats = try flashcardRepository.reviewStats(asOf: now)
            isFlipped = false
            refreshRatingPreviews(now: now)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func playCurrentCardWord() async {
        guard let card = currentCard else { return }
        await pronunciationService.playWord(card.word, audioURL: card.audioURL)
    }

    public func playContextSentence(_ context: ContextEntry) async {
        await pronunciationService.playSentence(context.sentence, id: contextPlaybackID(context))
    }

    /// Formats the FSRS scheduled interval preview for display on mobile rating buttons.
    public func formattedInterval(for rating: FSRSRating) -> String {
        guard let preview = ratingPreviews[rating] else { return "" }
        let days = preview.scheduledDays
        if days < 1.0 {
            let minutes = max(1, Int((days * 1440.0).rounded()))
            return "\(minutes)m"
        }
        let roundedDays = Int(days.rounded())
        if roundedDays < 30 {
            return "\(roundedDays)d"
        }
        let months = Int((Double(roundedDays) / 30.0).rounded())
        return "\(max(1, months))mo"
    }

    // MARK: - Private Helpers

    private func refreshRatingPreviews(now: Date) {
        guard let card = currentCard else {
            ratingPreviews = [:]
            return
        }
        ratingPreviews = flashcardRepository.scheduler.previewAllRatings(card: card.fsrsState, now: now)
    }

    private func contextPlaybackID(_ context: ContextEntry) -> String {
        "review-context-\(context.id.uuidString)"
    }
}
