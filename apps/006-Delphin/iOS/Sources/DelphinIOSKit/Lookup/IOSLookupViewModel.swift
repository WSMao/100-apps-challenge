import Foundation
import Observation
import DelphinCore

/// ViewModel driving instant 3-tier dictionary lookup, pronunciation playback,
/// spelling suggestions, and one-tap lemma-deduplicated flashcard saving on iOS.
@MainActor
@Observable
public final class IOSLookupViewModel {
    public var query: String = ""
    public var contextSentence: String = ""
    public var sourceApp: String?
    public var sourceURL: String?

    public private(set) var result: DictionaryLookupResult?
    public private(set) var isSearching: Bool = false
    public private(set) var savedFlashcard: Flashcard?
    public private(set) var saveBannerMessage: String?
    public private(set) var errorMessage: String?

    private let pipeline: DictionaryPipeline
    private let flashcardRepository: FlashcardRepository
    public let pronunciationService: PronunciationService

    public init(
        pipeline: DictionaryPipeline,
        flashcardRepository: FlashcardRepository,
        pronunciationService: PronunciationService = PronunciationService()
    ) {
        self.pipeline = pipeline
        self.flashcardRepository = flashcardRepository
        self.pronunciationService = pronunciationService
    }

    // MARK: - Derived State

    public var currentEntry: DictionaryEntry? {
        guard case .found(let entry) = result else { return nil }
        return entry
    }

    public var suggestions: [String] {
        guard case .notFound(_, let suggestions) = result else { return [] }
        return suggestions
    }

    public var isCurrentEntryCustom: Bool {
        currentEntry?.source == .custom
    }

    public var isPlayingWord: Bool {
        guard let word = currentEntry?.word else { return false }
        return pronunciationService.activeTarget == .word(word)
    }

    public func isPlayingExample(at index: Int) -> Bool {
        guard let examples = currentEntry?.examples, examples.indices.contains(index) else {
            return false
        }
        return pronunciationService.activeTarget == .sentence(
            id: examplePlaybackID(index: index),
            text: examples[index].english
        )
    }

    // MARK: - Actions

    /// Executes a 3-tier dictionary lookup. Optionally accepts captured context from iOS Share Sheet,
    /// Clipboard, Live Text OCR, or Reader (#304).
    public func lookup(
        _ rawQuery: String? = nil,
        contextSentence: String? = nil,
        sourceApp: String? = nil,
        sourceURL: String? = nil
    ) async {
        if let rawQuery {
            self.query = rawQuery
        }
        if let contextSentence {
            self.contextSentence = contextSentence
        }
        if let sourceApp {
            self.sourceApp = sourceApp
        }
        if let sourceURL {
            self.sourceURL = sourceURL
        }

        let trimmed = self.query.trimmingCharacters(in: .whitespacesAndNewlines)
        saveBannerMessage = nil
        errorMessage = nil

        guard !trimmed.isEmpty else {
            result = nil
            return
        }

        isSearching = true
        defer { isSearching = false }

        result = await pipeline.lookup(query: trimmed)
    }

    /// Selects a "Did you mean..." suggestion and immediately re-runs lookup.
    public func selectSuggestion(_ suggestion: String) async {
        await lookup(suggestion)
    }

    /// Saves the currently displayed `DictionaryEntry` into the SwiftData flashcard store,
    /// attaching any captured `contextSentence`, `sourceApp`, and `sourceURL`.
    @discardableResult
    public func saveCurrentEntryToFlashcards(now: Date = Date()) -> Flashcard? {
        guard let entry = currentEntry else { return nil }
        errorMessage = nil

        let trimmedContext = contextSentence.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            let card = try flashcardRepository.saveFromLookup(
                entry: entry,
                contextSentence: trimmedContext.isEmpty ? nil : trimmedContext,
                sourceApp: sourceApp,
                sourceURL: sourceURL,
                now: now
            )
            savedFlashcard = card
            if card.encounterCount > 1 {
                saveBannerMessage = "已更新「\(card.word)」生字卡（累計 \(card.encounterCount) 次）"
            } else {
                saveBannerMessage = "已加入「\(card.word)」至生字卡"
            }
            return card
        } catch {
            errorMessage = error.localizedDescription
            return nil
        }
    }

    /// Plays pronunciation for the current entry's word (real audio URL with AVSpeechSynthesizer fallback).
    public func playCurrentWord() async {
        guard let entry = currentEntry else { return }
        await pronunciationService.playWord(entry.word, audioURL: entry.audioURL)
    }

    /// Plays pronunciation for an example sentence via `AVSpeechSynthesizer`.
    public func playExample(_ example: BilingualExample, index: Int) async {
        await pronunciationService.playSentence(example.english, id: examplePlaybackID(index: index))
    }

    public func stopPlayback() {
        pronunciationService.stop()
    }

    public func clear() {
        pronunciationService.stop()
        query = ""
        contextSentence = ""
        sourceApp = nil
        sourceURL = nil
        result = nil
        savedFlashcard = nil
        saveBannerMessage = nil
        errorMessage = nil
    }

    private func examplePlaybackID(index: Int) -> String {
        let word = currentEntry?.word ?? "entry"
        return "lookup-\(word)-example-\(index)"
    }
}
