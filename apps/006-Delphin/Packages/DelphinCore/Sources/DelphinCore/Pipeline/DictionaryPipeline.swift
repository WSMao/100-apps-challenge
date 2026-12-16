import Foundation

/// Three-tier dictionary lookup pipeline:
/// 1. Custom dictionary (`CustomDictionaryProviding`, Layer 1, highest priority)
/// 2. Bundled offline SQLite dictionary (`OfflineDictionaryStoring`, Layer 2, < 50ms)
/// 3. Optional cloud cache proxy enrichment (`CloudDictionaryEnriching`, Layer 3)
public struct DictionaryPipeline: Sendable {
    private let offlineStore: any OfflineDictionaryStoring
    private let customProvider: (any CustomDictionaryProviding)?
    private let cloudEnricher: (any CloudDictionaryEnriching)?
    private let lemmatizer: any WordLemmatizing
    private let suggester: SpellingSuggester

    public init(
        offlineStore: any OfflineDictionaryStoring,
        customProvider: (any CustomDictionaryProviding)? = nil,
        cloudEnricher: (any CloudDictionaryEnriching)? = nil,
        lemmatizer: any WordLemmatizing = EnglishLemmatizer(),
        suggester: SpellingSuggester = SpellingSuggester()
    ) {
        self.offlineStore = offlineStore
        self.customProvider = customProvider
        self.cloudEnricher = cloudEnricher
        self.lemmatizer = lemmatizer
        self.suggester = suggester
    }

    public static func defaultOffline(
        customProvider: (any CustomDictionaryProviding)? = nil,
        cloudEnricher: (any CloudDictionaryEnriching)? = nil
    ) throws -> DictionaryPipeline {
        let store = try SQLiteOfflineDictionaryStore.bundled()
        return DictionaryPipeline(
            offlineStore: store,
            customProvider: customProvider,
            cloudEnricher: cloudEnricher
        )
    }

    public static func defaultWithCloudProxy(
        baseURL: URL,
        transport: any HTTPTransporting = URLSessionHTTPTransport(),
        customProvider: (any CustomDictionaryProviding)? = nil
    ) throws -> DictionaryPipeline {
        let store = try SQLiteOfflineDictionaryStore.bundled()
        let proxyClient = CloudDictionaryProxyClient(baseURL: baseURL, transport: transport)
        return DictionaryPipeline(
            offlineStore: store,
            customProvider: customProvider,
            cloudEnricher: proxyClient
        )
    }

    public func lookup(query: String) async -> DictionaryLookupResult {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalized = trimmed.lowercased()
        guard !normalized.isEmpty else {
            return .notFound(query: trimmed, suggestions: [])
        }

        let offlineEntry = lookupOffline(normalized: normalized)
        let resolvedLemma = offlineEntry?.lemma ?? lemmatizer.lemmatize(normalized)

        // Layer 1: Custom Dictionary (highest priority)
        if let customProvider,
           let customEntry = await customProvider.lookup(term: normalized, lemma: resolvedLemma) {
            let additional = offlineEntry.map { [$0] } ?? []
            let mergedCustom = DictionaryEntry(
                word: customEntry.word,
                lemma: customEntry.lemma,
                kkPhonetic: customEntry.kkPhonetic ?? offlineEntry?.kkPhonetic,
                definitions: customEntry.definitions,
                examples: customEntry.examples,
                audioURL: customEntry.audioURL ?? offlineEntry?.audioURL,
                source: .custom,
                additionalEntries: customEntry.additionalEntries + additional
            )
            return .found(mergedCustom)
        }

        // Layer 2: Offline Dictionary (+ optional Layer 3 Cloud Enrichment)
        if let offlineEntry {
            if let cloudEnricher,
               let enrichment = try? await cloudEnricher.enrich(word: offlineEntry.word, lemma: offlineEntry.lemma) {
                let enriched = DictionaryEntry(
                    word: offlineEntry.word,
                    lemma: offlineEntry.lemma,
                    kkPhonetic: offlineEntry.kkPhonetic ?? enrichment.kkPhonetic,
                    definitions: offlineEntry.definitions.isEmpty ? enrichment.definitions : offlineEntry.definitions,
                    examples: enrichment.examples.isEmpty ? offlineEntry.examples : enrichment.examples,
                    audioURL: enrichment.audioURL ?? offlineEntry.audioURL,
                    source: offlineEntry.source,
                    additionalEntries: offlineEntry.additionalEntries
                )
                return .found(enriched)
            }
            return .found(offlineEntry)
        }

        // Layer 3 fallback when offline dictionary has no entry
        if let cloudEnricher,
           let enrichment = try? await cloudEnricher.enrich(word: normalized, lemma: resolvedLemma),
           !enrichment.definitions.isEmpty {
            let cloudEntry = DictionaryEntry(
                word: normalized,
                lemma: resolvedLemma,
                kkPhonetic: enrichment.kkPhonetic,
                definitions: enrichment.definitions,
                examples: enrichment.examples,
                audioURL: enrichment.audioURL,
                source: .cloud
            )
            return .found(cloudEntry)
        }

        // Not found: generate ranked "Did you mean..." suggestions from offline lexicon
        let maxDist = suggester.maxEditDistance(forQueryLength: normalized.count)
        let minLen = max(1, normalized.count - maxDist)
        let maxLen = normalized.count + maxDist
        let candidates = (try? offlineStore.candidateWords(lengthIn: minLen...maxLen)) ?? []
        let suggestions = suggester.suggest(for: normalized, candidates: candidates)

        return .notFound(query: trimmed, suggestions: suggestions)
    }

    private func lookupOffline(normalized: String) -> DictionaryEntry? {
        if let exact = try? offlineStore.lookup(word: normalized) {
            return exact
        }
        for candidate in lemmatizer.candidates(for: normalized) {
            if let entry = try? offlineStore.lookup(word: candidate) {
                return entry
            }
        }
        return nil
    }
}
