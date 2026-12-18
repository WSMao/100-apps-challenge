import Foundation

/// Layer 1 seam: User's custom dictionary (implemented in #297).
public protocol CustomDictionaryProviding: Sendable {
    func lookup(term: String, lemma: String) async -> DictionaryEntry?
}

/// Layer 2 seam: Bundled offline dictionary store.
public protocol OfflineDictionaryStoring: Sendable {
    func lookup(word: String) throws -> DictionaryEntry?
    func candidateWords(lengthIn range: ClosedRange<Int>) throws -> [String]
}

/// Layer 3 seam: Cloud cache proxy enrichment (implemented in #296).
public protocol CloudDictionaryEnriching: Sendable {
    func enrich(word: String, lemma: String) async throws -> CloudDictionaryEnrichment?
}

/// Multi-word English sentence/phrase translation seam (Traditional Chinese).
public protocol SentenceTranslating: Sendable {
    func translateToTraditionalChinese(_ text: String) async throws -> String?
}

/// Lemmatizer seam shared by the dictionary pipeline and flashcard deduplication (#298).
public protocol WordLemmatizing: Sendable {
    func lemmatize(_ word: String) -> String
    func candidates(for word: String) -> [String]
}
