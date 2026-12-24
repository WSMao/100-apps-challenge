import Foundation
import SwiftData

/// Layer 1 `DictionaryPipeline` provider backed by SwiftData `CustomDictionaryEntry` records.
/// Checks exact matches (for proper nouns, acronyms, and multi-word phrases/sentences) before lemmatized forms.
public struct SwiftDataCustomDictionaryProvider: CustomDictionaryProviding, Sendable {
    private let repository: CustomDictionaryRepository
    private let lemmatizer: any WordLemmatizing

    public init(
        repository: CustomDictionaryRepository,
        lemmatizer: any WordLemmatizing = EnglishLemmatizer()
    ) {
        self.repository = repository
        self.lemmatizer = lemmatizer
    }

    public init(
        modelContainer: ModelContainer,
        lemmatizer: any WordLemmatizing = EnglishLemmatizer()
    ) {
        self.repository = CustomDictionaryRepository(modelContainer: modelContainer)
        self.lemmatizer = lemmatizer
    }

    public func lookup(term: String, lemma: String) async -> DictionaryEntry? {
        let candidates = buildCandidateKeys(term: term, lemma: lemma)
        guard !candidates.isEmpty else { return nil }

        guard let item = try? await repository.lookupFirstMatch(normalizedTerms: candidates) else {
            return nil
        }

        return DictionaryEntry(
            word: item.term,
            lemma: item.normalizedTerm,
            kkPhonetic: item.phonetic.isEmpty ? nil : item.phonetic,
            definitions: [
                DictionaryDefinition(partOfSpeech: "custom", meaning: item.definition)
            ],
            examples: item.examples.map { BilingualExample(english: $0, traditionalChinese: "") },
            audioURL: nil,
            source: .custom
        )
    }

    private func buildCandidateKeys(term: String, lemma: String) -> [String] {
        var keys: [String] = []
        var seen: Set<String> = []

        func append(_ raw: String) {
            let normalized = CustomDictionaryEntry.normalizeTerm(raw)
            guard !normalized.isEmpty, !seen.contains(normalized) else { return }
            seen.insert(normalized)
            keys.append(normalized)
        }

        // 1. Exact normalized term (highest priority: preserves phrases, sentences, proper nouns, exact inflections)
        append(term)

        // 2. Caller-provided lemma
        append(lemma)

        // 3. Additional lemmatizer candidates for single-word queries not present in offline lexicon
        if let primary = keys.first, !primary.contains(" ") {
            for candidate in lemmatizer.candidates(for: primary) {
                append(candidate)
            }
        }

        return keys
    }
}
