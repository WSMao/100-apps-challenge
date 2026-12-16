import Foundation

/// Injectable HTTP transport seam for `CloudDictionaryProxyClient`.
public protocol HTTPTransporting: Sendable {
    func data(for request: URLRequest) async throws -> (Data, URLResponse)
}

/// Default `URLSession`-backed HTTP transport.
public struct URLSessionHTTPTransport: HTTPTransporting {
    private let session: URLSession

    public init(session: URLSession = .shared) {
        self.session = session
    }

    public func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        try await session.data(for: request)
    }
}

/// Layer 3 client that fetches normalized dictionary enrichments from the Delphin
/// Cloudflare Workers edge cache proxy (`GET /v1/enrich?word=<word>&lemma=<lemma>`).
public actor CloudDictionaryProxyClient: CloudDictionaryEnriching {
    private let baseURL: URL
    private let transport: any HTTPTransporting
    private let timeoutInterval: TimeInterval
    private var memoryCache: [String: CloudDictionaryEnrichment] = [:]

    public init(
        baseURL: URL,
        transport: any HTTPTransporting = URLSessionHTTPTransport(),
        timeoutInterval: TimeInterval = 3.0
    ) {
        self.baseURL = baseURL
        self.transport = transport
        self.timeoutInterval = timeoutInterval
    }

    public func enrich(word: String, lemma: String) async throws -> CloudDictionaryEnrichment? {
        let normalizedWord = word.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let normalizedLemma = lemma.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let cacheKey = normalizedLemma.isEmpty ? normalizedWord : normalizedLemma

        guard !cacheKey.isEmpty else {
            return nil
        }

        if let cached = memoryCache[cacheKey] {
            return cached
        }

        guard let requestURL = buildEnrichURL(word: normalizedWord.isEmpty ? cacheKey : normalizedWord, lemma: cacheKey) else {
            return nil
        }

        var request = URLRequest(url: requestURL, timeoutInterval: timeoutInterval)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await transport.data(for: request)
        } catch {
            return nil
        }

        guard let httpResponse = response as? HTTPURLResponse, httpResponse.statusCode == 200 else {
            return nil
        }

        guard let enrichment = try? JSONDecoder().decode(CloudDictionaryEnrichment.self, from: data) else {
            return nil
        }

        memoryCache[cacheKey] = enrichment
        return enrichment
    }

    private func buildEnrichURL(word: String, lemma: String) -> URL? {
        let endpointURL = baseURL.appending(path: "v1/enrich")
        guard var components = URLComponents(url: endpointURL, resolvingAgainstBaseURL: false) else {
            return nil
        }
        components.queryItems = [
            URLQueryItem(name: "word", value: word),
            URLQueryItem(name: "lemma", value: lemma),
        ]
        return components.url
    }
}
