import Foundation

/// Indicates where a dictionary entry originated in the lookup pipeline.
public enum DictionaryEntrySource: String, Codable, Sendable, Equatable, Hashable {
    case custom
    case offline
    case cloud
}

/// A single part-of-speech and Traditional Chinese definition pair.
public struct DictionaryDefinition: Codable, Sendable, Equatable, Hashable {
    public let partOfSpeech: String
    public let meaning: String

    public init(partOfSpeech: String, meaning: String) {
        self.partOfSpeech = partOfSpeech
        self.meaning = meaning
    }
}

/// A bilingual English + Traditional Chinese example sentence.
public struct BilingualExample: Codable, Sendable, Equatable, Hashable {
    public let english: String
    public let traditionalChinese: String

    public init(english: String, traditionalChinese: String) {
        self.english = english
        self.traditionalChinese = traditionalChinese
    }
}

/// Enrichment payload returned by a cloud cache proxy (Layer 3).
public struct CloudDictionaryEnrichment: Codable, Sendable, Equatable, Hashable {
    public let kkPhonetic: String?
    public let definitions: [DictionaryDefinition]
    public let examples: [BilingualExample]
    public let audioURL: URL?

    public init(
        kkPhonetic: String? = nil,
        definitions: [DictionaryDefinition] = [],
        examples: [BilingualExample] = [],
        audioURL: URL? = nil
    ) {
        self.kkPhonetic = kkPhonetic
        self.definitions = definitions
        self.examples = examples
        self.audioURL = audioURL
    }
}

/// Structured dictionary entry returned by the lookup pipeline.
public struct DictionaryEntry: Codable, Sendable, Equatable, Hashable {
    public let word: String
    public let lemma: String
    public let kkPhonetic: String?
    public let definitions: [DictionaryDefinition]
    public let examples: [BilingualExample]
    public let audioURL: URL?
    public let source: DictionaryEntrySource
    public let additionalEntries: [DictionaryEntry]

    public init(
        word: String,
        lemma: String,
        kkPhonetic: String? = nil,
        definitions: [DictionaryDefinition],
        examples: [BilingualExample] = [],
        audioURL: URL? = nil,
        source: DictionaryEntrySource,
        additionalEntries: [DictionaryEntry] = []
    ) {
        self.word = word
        self.lemma = lemma
        self.kkPhonetic = kkPhonetic
        self.definitions = definitions
        self.examples = examples
        self.audioURL = audioURL
        self.source = source
        self.additionalEntries = additionalEntries
    }
}

/// Public result returned by `DictionaryPipeline.lookup(query:)`.
public enum DictionaryLookupResult: Sendable, Equatable {
    case found(DictionaryEntry)
    case notFound(query: String, suggestions: [String])
}
