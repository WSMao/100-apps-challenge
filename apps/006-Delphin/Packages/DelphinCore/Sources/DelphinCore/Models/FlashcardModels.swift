import Foundation
import SwiftData

/// Registry of SwiftData model types for flashcards, contexts, and review logs.
/// Exposed so macOS (#300) and iOS (#301) apps can compose a unified CloudKit `Schema`.
public enum FlashcardSchema {
    public static var models: [any PersistentModel.Type] {
        [Flashcard.self, ContextEntry.self, ReviewLog.self]
    }
}

/// CloudKit-compatible SwiftData model representing a single lemma-keyed vocabulary flashcard.
/// All stored attributes are optional or have default values, all relationships are optional
/// with explicit inverses, and no `@Attribute(.unique)` constraints are used.
@Model
public final class Flashcard {
    public var id: UUID = UUID()
    public var word: String = ""
    public var lemma: String = ""
    public var kkPhonetic: String?
    public var definitionsJSON: String = "[]"
    public var examplesJSON: String = "[]"
    public var audioURLString: String?
    public var encounterCount: Int = 1

    // FSRS memory state fields
    public var stability: Double = 0
    public var difficulty: Double = 0
    public var reps: Int = 0
    public var lapses: Int = 0
    public var stateRaw: String = FSRSState.new.rawValue
    public var dueAt: Date = Date()
    public var lastReviewedAt: Date?

    // Timestamps
    public var createdAt: Date = Date()
    public var updatedAt: Date = Date()

    // Relationships (optional with explicit inverses for CloudKit compatibility)
    @Relationship(deleteRule: .cascade, inverse: \ContextEntry.flashcard)
    public var contexts: [ContextEntry]? = []

    @Relationship(deleteRule: .cascade, inverse: \ReviewLog.flashcard)
    public var reviewLogs: [ReviewLog]? = []

    public init(
        id: UUID = UUID(),
        word: String,
        lemma: String,
        kkPhonetic: String? = nil,
        definitions: [DictionaryDefinition] = [],
        examples: [BilingualExample] = [],
        audioURL: URL? = nil,
        encounterCount: Int = 1,
        fsrsState: FSRSCardState? = nil,
        createdAt: Date = Date(),
        updatedAt: Date? = nil
    ) {
        self.id = id
        self.word = word
        self.lemma = lemma
        self.kkPhonetic = kkPhonetic
        self.definitionsJSON = Self.encodeJSON(definitions)
        self.examplesJSON = Self.encodeJSON(examples)
        self.audioURLString = audioURL?.absoluteString
        self.encounterCount = encounterCount

        let initialFSRS = fsrsState ?? FSRSCardState.new(at: createdAt)
        self.stability = initialFSRS.stability
        self.difficulty = initialFSRS.difficulty
        self.reps = initialFSRS.reps
        self.lapses = initialFSRS.lapses
        self.stateRaw = initialFSRS.state.rawValue
        self.dueAt = initialFSRS.dueAt
        self.lastReviewedAt = initialFSRS.lastReviewedAt

        self.createdAt = createdAt
        self.updatedAt = updatedAt ?? createdAt
        self.contexts = []
        self.reviewLogs = []
    }

    // MARK: - Typed Accessors

    public var definitions: [DictionaryDefinition] {
        get { Self.decodeJSON(definitionsJSON, fallback: []) }
        set { definitionsJSON = Self.encodeJSON(newValue) }
    }

    public var examples: [BilingualExample] {
        get { Self.decodeJSON(examplesJSON, fallback: []) }
        set { examplesJSON = Self.encodeJSON(newValue) }
    }

    public var audioURL: URL? {
        get { audioURLString.flatMap(URL.init(string:)) }
        set { audioURLString = newValue?.absoluteString }
    }

    public var state: FSRSState {
        get { FSRSState(rawValue: stateRaw) ?? .new }
        set { stateRaw = newValue.rawValue }
    }

    public var fsrsState: FSRSCardState {
        get {
            FSRSCardState(
                stability: stability,
                difficulty: difficulty,
                reps: reps,
                lapses: lapses,
                state: state,
                dueAt: dueAt,
                lastReviewedAt: lastReviewedAt
            )
        }
        set {
            stability = newValue.stability
            difficulty = newValue.difficulty
            reps = newValue.reps
            lapses = newValue.lapses
            stateRaw = newValue.state.rawValue
            dueAt = newValue.dueAt
            lastReviewedAt = newValue.lastReviewedAt
        }
    }

    private static func encodeJSON<T: Encodable>(_ value: T) -> String {
        guard let data = try? JSONEncoder().encode(value),
              let string = String(data: data, encoding: .utf8) else {
            return "[]"
        }
        return string
    }

    private static func decodeJSON<T: Decodable>(_ json: String, fallback: T) -> T {
        guard let data = json.data(using: .utf8),
              let decoded = try? JSONDecoder().decode(T.self, from: data) else {
            return fallback
        }
        return decoded
    }
}

/// CloudKit-compatible SwiftData model capturing an original sentence context where a word was encountered.
@Model
public final class ContextEntry {
    public var id: UUID = UUID()
    public var sentence: String = ""
    public var sourceApp: String?
    public var sourceURL: String?
    public var capturedAt: Date = Date()
    public var flashcard: Flashcard?

    public init(
        id: UUID = UUID(),
        sentence: String,
        sourceApp: String? = nil,
        sourceURL: String? = nil,
        capturedAt: Date = Date(),
        flashcard: Flashcard? = nil
    ) {
        self.id = id
        self.sentence = sentence
        self.sourceApp = sourceApp
        self.sourceURL = sourceURL
        self.capturedAt = capturedAt
        self.flashcard = flashcard
    }
}

/// CloudKit-compatible SwiftData model recording a single FSRS review event.
@Model
public final class ReviewLog {
    public var id: UUID = UUID()
    public var ratingRaw: Int = FSRSRating.good.rawValue
    public var reviewedAt: Date = Date()
    public var scheduledDays: Double = 0
    public var elapsedDays: Double = 0
    public var flashcard: Flashcard?

    public init(
        id: UUID = UUID(),
        rating: FSRSRating,
        reviewedAt: Date = Date(),
        scheduledDays: Double,
        elapsedDays: Double,
        flashcard: Flashcard? = nil
    ) {
        self.id = id
        self.ratingRaw = rating.rawValue
        self.reviewedAt = reviewedAt
        self.scheduledDays = scheduledDays
        self.elapsedDays = elapsedDays
        self.flashcard = flashcard
    }

    public var rating: FSRSRating {
        get { FSRSRating(rawValue: ratingRaw) ?? .good }
        set { ratingRaw = newValue.rawValue }
    }
}
