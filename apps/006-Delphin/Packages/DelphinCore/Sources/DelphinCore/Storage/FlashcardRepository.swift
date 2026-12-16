import Foundation
import SwiftData

/// Summary statistics for flashcard review progress.
public struct ReviewStats: Sendable, Equatable {
    public let dueCount: Int
    public let totalCount: Int
    public let reviewedTodayCount: Int
    public let masteredCount: Int
    public let retentionRate: Double

    public init(
        dueCount: Int,
        totalCount: Int,
        reviewedTodayCount: Int,
        masteredCount: Int,
        retentionRate: Double
    ) {
        self.dueCount = dueCount
        self.totalCount = totalCount
        self.reviewedTodayCount = reviewedTodayCount
        self.masteredCount = masteredCount
        self.retentionRate = retentionRate
    }
}

/// SwiftData-backed repository managing lemma-deduplicated flashcards, context accumulation,
/// FSRS review scheduling, and review statistics.
@MainActor
public final class FlashcardRepository {
    public let modelContainer: ModelContainer
    public let modelContext: ModelContext
    public let lemmatizer: any WordLemmatizing
    public let scheduler: FSRSScheduler
    public let calendar: Calendar
    public let masteredStabilityThreshold: Double

    public init(
        modelContainer: ModelContainer,
        lemmatizer: any WordLemmatizing = EnglishLemmatizer(),
        scheduler: FSRSScheduler = FSRSScheduler(),
        calendar: Calendar = .current,
        masteredStabilityThreshold: Double = 21.0
    ) {
        self.modelContainer = modelContainer
        self.modelContext = modelContainer.mainContext
        self.lemmatizer = lemmatizer
        self.scheduler = scheduler
        self.calendar = calendar
        self.masteredStabilityThreshold = masteredStabilityThreshold
    }

    /// Creates an isolated in-memory `ModelContainer` configured for `FlashcardSchema.models`.
    public static func makeInMemoryContainer() throws -> ModelContainer {
        let schema = Schema(FlashcardSchema.models)
        let config = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)
        return try ModelContainer(for: schema, configurations: [config])
    }

    /// Saves a dictionary lookup result into the flashcard store.
    /// Deduplicates by canonical lemma (1 word = 1 card): if a card with the same lemma exists,
    /// increments `encounterCount` and appends a new `ContextEntry` instead of creating a duplicate.
    @discardableResult
    public func saveFromLookup(
        entry: DictionaryEntry,
        contextSentence: String? = nil,
        sourceApp: String? = nil,
        sourceURL: String? = nil,
        now: Date = Date()
    ) throws -> Flashcard {
        let canonicalLemma = normalizeLemma(for: entry)
        let trimmedSentence = contextSentence?.trimmingCharacters(in: .whitespacesAndNewlines)

        if let existing = try fetchByCanonicalLemma(canonicalLemma) {
            existing.encounterCount += 1
            existing.updatedAt = now

            if existing.kkPhonetic == nil, let phonetic = entry.kkPhonetic {
                existing.kkPhonetic = phonetic
            }
            if existing.definitions.isEmpty, !entry.definitions.isEmpty {
                existing.definitions = entry.definitions
            }
            if existing.examples.isEmpty, !entry.examples.isEmpty {
                existing.examples = entry.examples
            }
            if existing.audioURL == nil, let audioURL = entry.audioURL {
                existing.audioURL = audioURL
            }

            if let sentence = trimmedSentence, !sentence.isEmpty {
                let context = ContextEntry(
                    sentence: sentence,
                    sourceApp: sourceApp,
                    sourceURL: sourceURL,
                    capturedAt: now,
                    flashcard: existing
                )
                modelContext.insert(context)
                var currentContexts = existing.contexts ?? []
                currentContexts.append(context)
                existing.contexts = currentContexts
            }

            try modelContext.save()
            return existing
        }

        let card = Flashcard(
            word: entry.word,
            lemma: canonicalLemma,
            kkPhonetic: entry.kkPhonetic,
            definitions: entry.definitions,
            examples: entry.examples,
            audioURL: entry.audioURL,
            encounterCount: 1,
            fsrsState: .new(at: now),
            createdAt: now,
            updatedAt: now
        )
        modelContext.insert(card)

        if let sentence = trimmedSentence, !sentence.isEmpty {
            let context = ContextEntry(
                sentence: sentence,
                sourceApp: sourceApp,
                sourceURL: sourceURL,
                capturedAt: now,
                flashcard: card
            )
            modelContext.insert(context)
            card.contexts = [context]
        }

        try modelContext.save()
        return card
    }

    /// Fetches all flashcards due at or before `now`, ordered by earliest `dueAt` first.
    public func fetchDueCards(asOf now: Date = Date()) throws -> [Flashcard] {
        let cutoff = now
        let descriptor = FetchDescriptor<Flashcard>(
            predicate: #Predicate<Flashcard> { $0.dueAt <= cutoff },
            sortBy: [
                SortDescriptor(\.dueAt, order: .forward),
                SortDescriptor(\.createdAt, order: .forward)
            ]
        )
        return try modelContext.fetch(descriptor)
    }

    /// Fetches all flashcards sorted by most recently created first.
    public func fetchAll() throws -> [Flashcard] {
        let descriptor = FetchDescriptor<Flashcard>(
            sortBy: [SortDescriptor(\.createdAt, order: .reverse)]
        )
        return try modelContext.fetch(descriptor)
    }

    /// Looks up a flashcard by word or lemma (normalized through the repository's lemmatizer).
    public func fetchByLemma(_ wordOrLemma: String) throws -> Flashcard? {
        let canonical = lemmatizer.lemmatize(wordOrLemma)
        guard !canonical.isEmpty else { return nil }
        return try fetchByCanonicalLemma(canonical)
    }

    /// Applies an FSRS review rating to `flashcard` at `now`, persists the updated memory state,
    /// and appends a `ReviewLog` entry.
    @discardableResult
    public func recordReview(
        flashcard: Flashcard,
        rating: FSRSRating,
        now: Date = Date()
    ) throws -> FSRSScheduleResult {
        let result = scheduler.schedule(card: flashcard.fsrsState, rating: rating, now: now)
        flashcard.fsrsState = result.nextState
        flashcard.updatedAt = now

        let log = ReviewLog(
            rating: rating,
            reviewedAt: now,
            scheduledDays: result.scheduledDays,
            elapsedDays: result.elapsedDays,
            flashcard: flashcard
        )
        modelContext.insert(log)
        var logs = flashcard.reviewLogs ?? []
        logs.append(log)
        flashcard.reviewLogs = logs

        try modelContext.save()
        return result
    }

    /// Deletes `flashcard` and cascades deletion to its `ContextEntry` and `ReviewLog` records.
    public func delete(flashcard: Flashcard) throws {
        modelContext.delete(flashcard)
        try modelContext.save()
    }

    /// Computes review progress summary statistics as of `now`.
    public func reviewStats(asOf now: Date = Date()) throws -> ReviewStats {
        let cards = try fetchAll()
        let logs = try modelContext.fetch(FetchDescriptor<ReviewLog>())

        let dueCount = cards.filter { $0.dueAt <= now }.count
        let masteredCount = cards.filter {
            $0.state == .review && $0.stability >= masteredStabilityThreshold
        }.count
        let reviewedTodayCount = logs.filter {
            calendar.isDate($0.reviewedAt, inSameDayAs: now)
        }.count

        let retentionRate: Double
        if logs.isEmpty {
            retentionRate = 0.0
        } else {
            let recalledCount = logs.filter { $0.rating != .again }.count
            retentionRate = Double(recalledCount) / Double(logs.count)
        }

        return ReviewStats(
            dueCount: dueCount,
            totalCount: cards.count,
            reviewedTodayCount: reviewedTodayCount,
            masteredCount: masteredCount,
            retentionRate: retentionRate
        )
    }

    // MARK: - Private Helpers

    private func normalizeLemma(for entry: DictionaryEntry) -> String {
        let raw = entry.lemma.trimmingCharacters(in: .whitespacesAndNewlines)
        let candidate = raw.isEmpty ? entry.word : raw
        let lemmatized = lemmatizer.lemmatize(candidate)
        return lemmatized.isEmpty ? candidate.lowercased() : lemmatized
    }

    private func fetchByCanonicalLemma(_ canonicalLemma: String) throws -> Flashcard? {
        let target = canonicalLemma
        let descriptor = FetchDescriptor<Flashcard>(
            predicate: #Predicate<Flashcard> { $0.lemma == target }
        )
        return try modelContext.fetch(descriptor).first
    }
}
