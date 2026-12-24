import Foundation

/// Direct zero-config fallback client querying the public Free Dictionary API
/// (`https://api.dictionaryapi.dev/api/v2/entries/en/<word>`) when the Delphin
/// Cloudflare Workers proxy is unavailable or not yet deployed.
public actor FreeDictionaryDirectClient: CloudDictionaryEnriching {
    private let baseURL: URL
    private let transport: any HTTPTransporting
    private let timeoutInterval: TimeInterval
    private var memoryCache: [String: CloudDictionaryEnrichment] = [:]

    public init(
        baseURL: URL = URL(string: "https://api.dictionaryapi.dev/api/v2/entries/en")!,
        transport: any HTTPTransporting = URLSessionHTTPTransport(),
        timeoutInterval: TimeInterval = 4.0
    ) {
        self.baseURL = baseURL
        self.transport = transport
        self.timeoutInterval = timeoutInterval
    }

    public func enrich(word: String, lemma: String) async throws -> CloudDictionaryEnrichment? {
        let candidates = Self.lookupCandidates(word: word, lemma: lemma)
        guard let cacheKey = candidates.first else {
            return nil
        }

        if let cached = memoryCache[cacheKey] {
            return cached
        }

        for candidate in candidates {
            if let enrichment = await fetchSingle(term: candidate) {
                memoryCache[cacheKey] = enrichment
                return enrichment
            }
        }
        return nil
    }

    private func fetchSingle(term: String) async -> CloudDictionaryEnrichment? {
        guard let encoded = term.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              !encoded.isEmpty else {
            return nil
        }

        let url = baseURL.appending(path: encoded)
        var request = URLRequest(url: url, timeoutInterval: timeoutInterval)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await transport.data(for: request)
        } catch {
            return nil
        }

        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
            return nil
        }

        guard let entries = try? JSONDecoder().decode([RawFreeDictEntry].self, from: data),
              let first = entries.first else {
            return nil
        }

        let phonetic = first.phonetic?.trimmingCharacters(in: .whitespacesAndNewlines)
            ?? first.phonetics?.compactMap { $0.text?.trimmingCharacters(in: .whitespacesAndNewlines) }.first(where: { !$0.isEmpty })

        let audioURL: URL? = first.phonetics?
            .compactMap { $0.audio?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .first(where: { !$0.isEmpty })
            .flatMap { raw -> URL? in
                if raw.hasPrefix("//") {
                    return URL(string: "https:\(raw)")
                }
                return URL(string: raw)
            }

        var definitions: [DictionaryDefinition] = []
        var examples: [BilingualExample] = []

        for meaning in first.meanings ?? [] {
            let pos = Self.abbreviatePartOfSpeech(meaning.partOfSpeech ?? "")
            for def in meaning.definitions ?? [] {
                let text = def.definition.trimmingCharacters(in: .whitespacesAndNewlines)
                if !text.isEmpty && definitions.count < 5 {
                    definitions.append(DictionaryDefinition(partOfSpeech: pos, meaning: text))
                }
                if let ex = def.example?.trimmingCharacters(in: .whitespacesAndNewlines),
                   !ex.isEmpty,
                   examples.count < 3 {
                    examples.append(BilingualExample(english: ex, traditionalChinese: ""))
                }
            }
        }

        guard !definitions.isEmpty || audioURL != nil || !examples.isEmpty else {
            return nil
        }

        return CloudDictionaryEnrichment(
            kkPhonetic: (phonetic?.isEmpty == false) ? phonetic : nil,
            definitions: definitions,
            examples: examples,
            audioURL: audioURL
        )
    }

    private static func lookupCandidates(word: String, lemma: String) -> [String] {
        var result: [String] = []
        let w = word.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let l = lemma.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if !w.isEmpty { result.append(w) }
        if !l.isEmpty && l != w { result.append(l) }
        return result
    }

    private static func abbreviatePartOfSpeech(_ raw: String) -> String {
        switch raw.lowercased() {
        case "noun": return "n."
        case "verb": return "v."
        case "adjective": return "adj."
        case "adverb": return "adv."
        case "preposition": return "prep."
        case "conjunction": return "conj."
        case "pronoun": return "pron."
        case "interjection": return "interj."
        default: return raw
        }
    }
}

/// Composable Layer 3 enricher that queries `primary` (Delphin Cloudflare Workers proxy) first
/// and transparently falls back to `fallback` (Free Dictionary API) when primary is unreachable.
public struct FallbackCloudEnricher: CloudDictionaryEnriching {
    private let primary: any CloudDictionaryEnriching
    private let fallback: any CloudDictionaryEnriching

    public init(
        primary: any CloudDictionaryEnriching,
        fallback: any CloudDictionaryEnriching
    ) {
        self.primary = primary
        self.fallback = fallback
    }

    public func enrich(word: String, lemma: String) async throws -> CloudDictionaryEnrichment? {
        if let result = try? await primary.enrich(word: word, lemma: lemma) {
            return result
        }
        return try? await fallback.enrich(word: word, lemma: lemma)
    }
}

private struct RawFreeDictEntry: Decodable {
    let phonetic: String?
    let phonetics: [RawFreeDictPhonetic]?
    let meanings: [RawFreeDictMeaning]?
}

private struct RawFreeDictPhonetic: Decodable {
    let text: String?
    let audio: String?
}

private struct RawFreeDictMeaning: Decodable {
    let partOfSpeech: String?
    let definitions: [RawFreeDictDefinition]?
}

private struct RawFreeDictDefinition: Decodable {
    let definition: String
    let example: String?
}
