import Foundation

/// Zero-config sentence/phrase translator querying Google Translate's public `translate_a/single` endpoint
/// (`sl=en`, `tl=zh-TW`) with in-memory caching by normalized text and graceful error degradation.
public actor FreeSentenceTranslationClient: SentenceTranslating {
    private let endpointURL: URL
    private let transport: any HTTPTransporting
    private let timeoutInterval: TimeInterval
    private var memoryCache: [String: String] = [:]

    public init(
        endpointURL: URL = URL(string: "https://translate.googleapis.com/translate_a/single")!,
        transport: any HTTPTransporting = URLSessionHTTPTransport(),
        timeoutInterval: TimeInterval = 5.0
    ) {
        self.endpointURL = endpointURL
        self.transport = transport
        self.timeoutInterval = timeoutInterval
    }

    public func translateToTraditionalChinese(_ text: String) async throws -> String? {
        let cleaned = Self.collapseWhitespace(text)
        guard !cleaned.isEmpty else {
            return nil
        }

        let cacheKey = cleaned.lowercased()
        if let cached = memoryCache[cacheKey] {
            return cached
        }

        guard var components = URLComponents(url: endpointURL, resolvingAgainstBaseURL: false) else {
            return nil
        }
        components.queryItems = [
            URLQueryItem(name: "client", value: "gtx"),
            URLQueryItem(name: "sl", value: "en"),
            URLQueryItem(name: "tl", value: "zh-TW"),
            URLQueryItem(name: "dt", value: "t"),
            URLQueryItem(name: "q", value: cleaned)
        ]

        guard let url = components.url else {
            return nil
        }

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

        guard let translated = Self.parseTranslation(from: data) else {
            return nil
        }

        memoryCache[cacheKey] = translated
        return translated
    }

    private static func parseTranslation(from data: Data) -> String? {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [Any],
              let segments = root.first as? [Any] else {
            return nil
        }

        var parts: [String] = []
        for item in segments {
            if let pair = item as? [Any],
               let translatedSegment = pair.first as? String,
               !translatedSegment.isEmpty {
                parts.append(translatedSegment)
            }
        }

        let joined = parts.joined().trimmingCharacters(in: .whitespacesAndNewlines)
        return joined.isEmpty ? nil : joined
    }

    private static func collapseWhitespace(_ text: String) -> String {
        text
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { !$0.isEmpty }
            .joined(separator: " ")
    }
}
