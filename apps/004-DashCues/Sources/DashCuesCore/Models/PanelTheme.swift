import Foundation

/// The user's choice of panel appearance. `system` follows the macOS appearance.
enum PanelThemeSetting: String, Codable, CaseIterable, Equatable {
    case system, light, dark

    var title: String {
        switch self {
        case .system: return "跟隨系統"
        case .light: return "淺色"
        case .dark: return "深色"
        }
    }
}

/// Color tokens of one theme as 0xRRGGBB values (pure data; views turn them into `Color`).
struct PanelPalette: Equatable {
    var background, panel, bar, border, appBorder, appHeader: UInt32
    var text, subtext, mono: UInt32
    var accent, accentBorder, accentBackground: UInt32
    var blue, blueBorder: UInt32
    var hitBackground, hitText: UInt32
    var keycapBackground, keycapBorder: UInt32
    var rowLine, inner, sheetHeader: UInt32
    var chipBackground, chipBorder, chipText: UInt32
    var hasShadow: Bool

    static let dark = PanelPalette(
        background: 0x0E1016, panel: 0x161922, bar: 0x1B1F2B, border: 0x2B3040, appBorder: 0x3A4160, appHeader: 0x232842,
        text: 0xF2F4FA, subtext: 0x9AA3BD, mono: 0xB7BED6,
        accent: 0x7CF2C5, accentBorder: 0x2F6F5A, accentBackground: 0x12302A,
        blue: 0x8FB0FF, blueBorder: 0x3B4F85,
        hitBackground: 0x2F6F5A, hitText: 0xE9FFF7,
        keycapBackground: 0x232842, keycapBorder: 0x3A4160,
        rowLine: 0x232842, inner: 0x12151D, sheetHeader: 0x1B1F2B,
        chipBackground: 0x1B1F2B, chipBorder: 0x343B52, chipText: 0xC5CBE0,
        hasShadow: false
    )

    static let light = PanelPalette(
        background: 0xE9ECF3, panel: 0xFFFFFF, bar: 0xF3F5FA, border: 0xD5DAE6, appBorder: 0xB8C0D6, appHeader: 0xEAEEF8,
        text: 0x1C2030, subtext: 0x5C6482, mono: 0x3A4160,
        accent: 0x0B7A57, accentBorder: 0x8CCFB6, accentBackground: 0xE3F6EE,
        blue: 0x2F4FC4, blueBorder: 0xA9B8EE,
        hitBackground: 0xFFE58A, hitText: 0x1C2030,
        keycapBackground: 0xF3F5FA, keycapBorder: 0xB8C0D6,
        rowLine: 0xE4E8F1, inner: 0xFBFCFE, sheetHeader: 0xF3F5FA,
        chipBackground: 0xF3F5FA, chipBorder: 0xC3CADC, chipText: 0x33395A,
        hasShadow: true
    )
}

/// The one theme token type injected into the panel's views.
struct PanelTheme: Equatable {
    let isDark: Bool

    var palette: PanelPalette { isDark ? .dark : .light }

    /// `systemIsDark` is the effective macOS appearance; it only matters for `.system`.
    static func resolve(_ setting: PanelThemeSetting, systemIsDark: Bool) -> PanelTheme {
        switch setting {
        case .system: return PanelTheme(isDark: systemIsDark)
        case .light: return PanelTheme(isDark: false)
        case .dark: return PanelTheme(isDark: true)
        }
    }
}

/// Whether an App header shows a logo; when it has none the green `APP` tag is shown instead.
enum AppLogoRule {
    /// The icon chain is custom icon, then the installed app's icon, then the SF Symbol; the default
    /// placeholder symbol (`app`) or an empty name counts as no logo.
    static func hasLogo(customIconDecodes: Bool, installedIconAvailable: Bool, symbolName: String) -> Bool {
        if customIconDecodes || installedIconAvailable { return true }
        return !symbolName.isEmpty && symbolName != "app"
    }
}

extension SheetKind {
    var panelSymbolName: String {
        switch self {
        case .shortcuts: return "command"
        case .keyValue: return "list.bullet.rectangle"
        }
    }

    var panelKindLabel: String {
        switch self {
        case .shortcuts: return "快捷鍵"
        case .keyValue: return "Key-Value"
        }
    }
}
