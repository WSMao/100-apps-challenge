import Foundation

public enum TranslationTargetLanguage: String, CaseIterable, Codable, Equatable, Hashable, Identifiable, Sendable {
    case traditionalChinese = "zh-TW"
    case english = "en"
    case japanese = "ja"
    case korean = "ko"
    case simplifiedChinese = "zh-CN"
    case spanish = "es"
    case french = "fr"
    case german = "de"

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .traditionalChinese:
            return "Traditional Chinese (Taiwan)"
        case .english:
            return "English"
        case .japanese:
            return "Japanese"
        case .korean:
            return "Korean"
        case .simplifiedChinese:
            return "Simplified Chinese"
        case .spanish:
            return "Spanish"
        case .french:
            return "French"
        case .german:
            return "German"
        }
    }

    public static func defaultForSystemLocale(
        preferredLanguages: [String] = Locale.preferredLanguages
    ) -> TranslationTargetLanguage {
        guard let primary = preferredLanguages.first?.lowercased() else {
            return .traditionalChinese
        }
        if primary.hasPrefix("zh-hant") || primary.contains("zh-tw") || primary.contains("zh-hk") || primary.contains("zh-mo") {
            return .traditionalChinese
        }
        if primary.hasPrefix("zh-hans") || primary.contains("zh-cn") || primary.contains("zh-sg") {
            return .simplifiedChinese
        }
        if primary.hasPrefix("ja") { return .japanese }
        if primary.hasPrefix("ko") { return .korean }
        if primary.hasPrefix("es") { return .spanish }
        if primary.hasPrefix("fr") { return .french }
        if primary.hasPrefix("de") { return .german }
        return .english
    }

    public var promptDirective: String {
        switch self {
        case .traditionalChinese:
            return "Translate the spoken content into natural Traditional Chinese (繁體中文, Taiwan usage and terminology). NEVER output Simplified Chinese characters."
        case .english:
            return "Translate the spoken content into natural, idiomatic English."
        case .japanese:
            return "Translate the spoken content into natural Japanese (日本語)."
        case .korean:
            return "Translate the spoken content into natural Korean (한국어)."
        case .simplifiedChinese:
            return "Translate the spoken content into natural Simplified Chinese (简体中文)."
        case .spanish:
            return "Translate the spoken content into natural Spanish (Español)."
        case .french:
            return "Translate the spoken content into natural French (Français)."
        case .german:
            return "Translate the spoken content into natural German (Deutsch)."
        }
    }
}
