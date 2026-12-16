import Foundation

/// Zero-config default configuration for the Delphin Cloudflare Workers Layer 3 enrichment proxy.
/// Overridable via user settings or the `DELPHIN_PROXY_BASE_URL` environment variable.
public enum DelphinProxyDefaults {
    /// Production edge cache proxy URL enabled out of the box with zero user configuration.
    public static let defaultBaseURL: URL = URL(string: "https://api.delphin.app")!

    /// Optional environment variable overriding the default proxy endpoint (e.g. staging or local wrangler).
    public static let environmentVariableName = "DELPHIN_PROXY_BASE_URL"

    /// Resolves the effective proxy base URL with precedence:
    /// 1. Valid user override string
    /// 2. Valid `DELPHIN_PROXY_BASE_URL` environment variable
    /// 3. Built-in `defaultBaseURL`
    public static func resolvedBaseURL(
        userOverride: String? = nil,
        environment: [String: String] = ProcessInfo.processInfo.environment
    ) -> URL {
        if let userURL = validatedHTTPURL(from: userOverride) {
            return userURL
        }
        if let envURL = validatedHTTPURL(from: environment[environmentVariableName]) {
            return envURL
        }
        return defaultBaseURL
    }

    /// Validates that a raw string is a well-formed `http` or `https` URL with a non-empty host.
    public static func validatedHTTPURL(from raw: String?) -> URL? {
        guard let raw else { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let url = URL(string: trimmed),
              let scheme = url.scheme?.lowercased(),
              scheme == "https" || scheme == "http",
              url.host != nil else {
            return nil
        }
        return url
    }
}
