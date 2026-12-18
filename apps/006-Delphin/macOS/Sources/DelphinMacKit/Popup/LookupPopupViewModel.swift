import Foundation
import Observation
import DelphinCore

/// Injectable lookup seam so `DictionaryPipeline` can be used in production
/// and deterministic stubs can be injected in tests.
public protocol DictionaryLookingUp: Sendable {
    func lookup(query: String) async -> DictionaryLookupResult
}

extension DictionaryPipeline: DictionaryLookingUp {}

/// Display state for the floating lookup popup card.
public enum LookupPopupState: Sendable, Equatable {
    case idle
    case loading(query: String)
    case found(DictionaryEntry)
    case notFound(query: String, message: String, suggestions: [String])
}

/// A recorded lookup item shown in the Main Window's Lookup History tab.
public struct LookupHistoryRecord: Identifiable, Sendable, Equatable {
    public let id: UUID
    public let query: String
    public let resolvedWord: String?
    public let source: DictionaryEntrySource?
    public let contextSentence: String?
    public let sourceApp: String?
    public let lookedUpAt: Date

    public init(
        id: UUID = UUID(),
        query: String,
        resolvedWord: String?,
        source: DictionaryEntrySource?,
        contextSentence: String?,
        sourceApp: String?,
        lookedUpAt: Date = Date()
    ) {
        self.id = id
        self.query = query
        self.resolvedWord = resolvedWord
        self.source = source
        self.contextSentence = contextSentence
        self.sourceApp = sourceApp
        self.lookedUpAt = lookedUpAt
    }
}

/// ViewModel backing the floating lookup popup card and its history trail.
@MainActor
@Observable
public final class LookupPopupViewModel {
    /// Phase 1 explicitly hides the bottom AI follow-up input box (US-1.6).
    public let isAIFollowUpInputEnabled: Bool = false

    public private(set) var state: LookupPopupState = .idle
    public private(set) var currentContextSentence: String?
    public private(set) var currentSourceApp: String?
    public private(set) var currentSourceURL: String?
    public private(set) var isSavedToFlashcards: Bool = false
    public private(set) var savedEncounterCount: Int = 0
    public private(set) var saveErrorMessage: String?
    public private(set) var lookupHistory: [LookupHistoryRecord] = []

    public let pronunciationService: PronunciationService

    private var dictionaryLookup: any DictionaryLookingUp
    private let flashcardRepository: FlashcardRepository
    private let customDictionaryRepository: CustomDictionaryRepository?
    private let maxHistoryCount: Int
    private var lookupGeneration: UInt64 = 0

    public var canAddToCustomDictionary: Bool {
        customDictionaryRepository != nil
    }

    public var isCustomEntry: Bool {
        if case .found(let entry) = state {
            return entry.source == .custom
        }
        return false
    }

    public var activePlaybackTarget: PlaybackTarget? {
        pronunciationService.activeTarget
    }

    public init(
        dictionaryLookup: any DictionaryLookingUp,
        flashcardRepository: FlashcardRepository,
        pronunciationService: PronunciationService,
        customDictionaryRepository: CustomDictionaryRepository? = nil,
        maxHistoryCount: Int = 100
    ) {
        self.dictionaryLookup = dictionaryLookup
        self.flashcardRepository = flashcardRepository
        self.pronunciationService = pronunciationService
        self.customDictionaryRepository = customDictionaryRepository
        self.maxHistoryCount = maxHistoryCount
    }

    /// Optional callback notified after a new Custom Dictionary entry is created from the popup.
    public var onCustomDictionaryUpdated: (() -> Void)?

    /// Adds a missing term directly into the Custom Dictionary and immediately re-queries it
    /// so the popup transitions to the newly created custom entry.
    @discardableResult
    public func addWordToCustomDictionary(
        term: String,
        phonetic: String,
        definition: String,
        examplesText: String
    ) async throws -> CustomDictionaryItem {
        guard let customDictionaryRepository else {
            throw CustomDictionaryError.emptyTerm
        }
        let examples = examplesText
            .split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        let created = try await customDictionaryRepository.create(
            term: term,
            phonetic: phonetic,
            definition: definition,
            examples: examples
        )
        onCustomDictionaryUpdated?()
        await lookup(
            query: created.term,
            contextSentence: currentContextSentence,
            sourceApp: currentSourceApp,
            sourceURL: currentSourceURL
        )
        return created
    }

    /// Replaces the underlying lookup pipeline (e.g., when proxy URL setting changes).
    public func updateDictionaryLookup(_ newLookup: any DictionaryLookingUp) {
        self.dictionaryLookup = newLookup
    }

    public func lookup(
        query: String,
        contextSentence: String? = nil,
        sourceApp: String? = nil,
        sourceURL: String? = nil
    ) async {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            state = .notFound(query: "", message: "查無此單字", suggestions: [])
            return
        }

        pronunciationService.stop()
        lookupGeneration &+= 1
        let generation = lookupGeneration

        currentContextSentence = contextSentence
        currentSourceApp = sourceApp
        currentSourceURL = sourceURL
        isSavedToFlashcards = false
        savedEncounterCount = 0
        saveErrorMessage = nil
        state = .loading(query: trimmed)

        let result = await dictionaryLookup.lookup(query: trimmed)
        guard lookupGeneration == generation else { return }

        switch result {
        case .found(let entry):
            state = .found(entry)
            if let existing = try? flashcardRepository.fetchByLemma(entry.lemma) {
                savedEncounterCount = existing.encounterCount
            }
            recordHistory(
                query: trimmed,
                resolvedWord: entry.word,
                source: entry.source,
                contextSentence: contextSentence,
                sourceApp: sourceApp
            )
        case .notFound(let missedQuery, let suggestions):
            state = .notFound(
                query: missedQuery,
                message: "查無此單字",
                suggestions: suggestions
            )
            recordHistory(
                query: trimmed,
                resolvedWord: nil,
                source: nil,
                contextSentence: contextSentence,
                sourceApp: sourceApp
            )
        }
    }

    /// Re-queries a clicked "Did you mean..." suggestion while preserving original reading context.
    public func retryWithSuggestion(_ suggestion: String) async {
        await lookup(
            query: suggestion,
            contextSentence: currentContextSentence,
            sourceApp: currentSourceApp,
            sourceURL: currentSourceURL
        )
    }

    /// One-click save to Flashcards, accumulating context and encounter counts on duplicate lemmas.
    @discardableResult
    public func saveToFlashcards() throws -> Flashcard? {
        guard case .found(let entry) = state else {
            return nil
        }

        do {
            let card = try flashcardRepository.saveFromLookup(
                entry: entry,
                contextSentence: currentContextSentence,
                sourceApp: currentSourceApp,
                sourceURL: currentSourceURL
            )
            isSavedToFlashcards = true
            savedEncounterCount = card.encounterCount
            saveErrorMessage = nil
            return card
        } catch {
            saveErrorMessage = error.localizedDescription
            throw error
        }
    }

    public func playWord() async {
        guard case .found(let entry) = state else { return }
        await pronunciationService.playWord(entry.word, audioURL: entry.audioURL)
    }

    public func playExample(at index: Int) async {
        guard case .found(let entry) = state,
              entry.examples.indices.contains(index) else {
            return
        }
        let example = entry.examples[index]
        await pronunciationService.playSentence(example.english, id: "\(entry.lemma)-ex-\(index)")
    }

    public func stopAudio() {
        pronunciationService.stop()
    }

    public func clearHistory() {
        lookupHistory.removeAll()
    }

    public func reset() {
        pronunciationService.stop()
        lookupGeneration &+= 1
        state = .idle
        currentContextSentence = nil
        currentSourceApp = nil
        currentSourceURL = nil
        isSavedToFlashcards = false
        savedEncounterCount = 0
        saveErrorMessage = nil
    }

    private func recordHistory(
        query: String,
        resolvedWord: String?,
        source: DictionaryEntrySource?,
        contextSentence: String?,
        sourceApp: String?
    ) {
        let record = LookupHistoryRecord(
            query: query,
            resolvedWord: resolvedWord,
            source: source,
            contextSentence: contextSentence,
            sourceApp: sourceApp
        )
        lookupHistory.insert(record, at: 0)
        if lookupHistory.count > maxHistoryCount {
            lookupHistory.removeLast(lookupHistory.count - maxHistoryCount)
        }
    }
}
