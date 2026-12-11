import Foundation

public struct VritingRuntimeConfiguration: Equatable, Sendable {
    public let gemini: GeminiConfiguration

    public init(gemini: GeminiConfiguration) {
        self.gemini = gemini
    }

    public static func resolve(
        infoDictionary: [String: Any]? = Bundle.main.infoDictionary,
        environment: [String: String] = ProcessInfo.processInfo.environment
    ) -> VritingRuntimeConfiguration {
        let plistKey = sanitizeKey(infoDictionary?["GEMINI_API_KEY"] as? String)
        let envKey = sanitizeKey(environment["GEMINI_API_KEY"])
        let resolvedKey = plistKey ?? envKey ?? ""

        let rawBaseURL = (infoDictionary?["VRITING_API_BASE_URL"] as? String)
            ?? environment["VRITING_API_BASE_URL"]
            ?? ""
        let trimmedBase = rawBaseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let baseURL = (!trimmedBase.isEmpty ? URL(string: trimmedBase) : nil)
            ?? GeminiConfiguration.defaultBaseURL

        return VritingRuntimeConfiguration(
            gemini: GeminiConfiguration(apiKey: resolvedKey, baseURL: baseURL)
        )
    }

    private static func sanitizeKey(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              !trimmed.hasPrefix("$("),
              trimmed != "your_gemini_api_key_here"
        else {
            return nil
        }
        return trimmed
    }
}
