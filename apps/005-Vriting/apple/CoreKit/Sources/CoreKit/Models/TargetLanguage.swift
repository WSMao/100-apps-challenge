import Foundation

public enum TargetLanguage: String, CaseIterable, Codable, Equatable, Hashable, Identifiable, Sendable {
    case auto
    case traditionalChinese = "zh-TW"
    case simplifiedChinese = "zh-CN"
    case english = "en"
    case japanese = "ja"

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .auto:
            return "Auto (Match Speech)"
        case .traditionalChinese:
            return "Traditional Chinese (繁體中文)"
        case .simplifiedChinese:
            return "Simplified Chinese (简体中文)"
        case .english:
            return "English"
        case .japanese:
            return "Japanese (日本語)"
        }
    }

    public static func defaultForSystemLocale(preferredLanguages: [String] = Locale.preferredLanguages) -> TargetLanguage {
        guard let primary = preferredLanguages.first?.lowercased() else {
            return .auto
        }
        if primary.hasPrefix("zh-hant") || primary.contains("zh-tw") || primary.contains("zh-hk") || primary.contains("zh-mo") {
            return .traditionalChinese
        }
        if primary.hasPrefix("zh-hans") || primary.contains("zh-cn") || primary.contains("zh-sg") {
            return .simplifiedChinese
        }
        return .auto
    }

    public var promptDirective: String {
        switch self {
        case .auto:
            return "Write the final output in the same language spoken in the audio (preserving intentional mixed-language technical terms)."
        case .traditionalChinese:
            return "Strictly write the final output in Traditional Chinese (繁體中文, Taiwan usage and terminology). NEVER output Simplified Chinese characters. Preserve appropriate English technical terms."
        case .simplifiedChinese:
            return "Write the final output in Simplified Chinese (简体中文), preserving appropriate English technical terms."
        case .english:
            return "Write the final output in natural, idiomatic English."
        case .japanese:
            return "Write the final output in natural Japanese (日本語)."
        }
    }
}
