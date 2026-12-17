import AppKit
import SwiftUI

/// User-selectable visual theme preference matching Delphin's finalized dual-theme system.
public enum DelphinThemePreference: String, CaseIterable, Codable, Identifiable, Sendable {
    case system
    case oceanMist
    case midnightRay

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .system: return "跟隨系統"
        case .oceanMist: return "Ocean Mist 淺色"
        case .midnightRay: return "Midnight Ray 暗黑"
        }
    }

    public var subtitle: String {
        switch self {
        case .system: return "淺色自動套用 Ocean Mist，深色自動套用 Midnight Ray"
        case .oceanMist: return "版本 A · 純白卡片、海豚湛藍重點色、輕海洋層次"
        case .midnightRay: return "版本 C · 深邃石墨底、細緻描邊、電光青高光"
        }
    }

    /// SwiftUI `.preferredColorScheme(_:)` override (`nil` follows macOS system appearance).
    public var preferredColorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .oceanMist: return .light
        case .midnightRay: return .dark
        }
    }

    /// AppKit `NSAppearance` override for borderless floating `NSPanel` windows.
    public var preferredNSAppearance: NSAppearance? {
        switch self {
        case .system: return nil
        case .oceanMist: return NSAppearance(named: .aqua)
        case .midnightRay: return NSAppearance(named: .darkAqua)
        }
    }

    /// Resolves the concrete `DelphinThemePalette` for the current SwiftUI `ColorScheme`.
    public func resolvedPalette(for colorScheme: ColorScheme) -> DelphinThemePalette {
        switch self {
        case .system:
            return colorScheme == .dark ? .midnightRay : .oceanMist
        case .oceanMist:
            return .oceanMist
        case .midnightRay:
            return .midnightRay
        }
    }
}

/// Canonical color and surface tokens from `apps/006-Delphin/docs/design/delphin-ui-concepts.html`.
public struct DelphinThemePalette: Equatable, Sendable {
    public let name: String
    public let isDark: Bool

    public let cardBackgroundHex: String
    public let elevatedBackgroundHex: String
    public let sidebarBackgroundHex: String
    public let canvasBackgroundHex: String
    public let primaryTextHex: String
    public let secondaryTextHex: String
    public let subtleTextHex: String
    public let accentHex: String
    public let accentForegroundHex: String
    public let badgeForegroundHex: String

    public let borderRGBA: (Double, Double, Double, Double)
    public let accentSoftRGBA: (Double, Double, Double, Double)
    public let badgeBackgroundRGBA: (Double, Double, Double, Double)

    public static func == (lhs: DelphinThemePalette, rhs: DelphinThemePalette) -> Bool {
        lhs.name == rhs.name
            && lhs.isDark == rhs.isDark
            && lhs.cardBackgroundHex == rhs.cardBackgroundHex
            && lhs.elevatedBackgroundHex == rhs.elevatedBackgroundHex
            && lhs.sidebarBackgroundHex == rhs.sidebarBackgroundHex
            && lhs.canvasBackgroundHex == rhs.canvasBackgroundHex
            && lhs.primaryTextHex == rhs.primaryTextHex
            && lhs.secondaryTextHex == rhs.secondaryTextHex
            && lhs.subtleTextHex == rhs.subtleTextHex
            && lhs.accentHex == rhs.accentHex
            && lhs.accentForegroundHex == rhs.accentForegroundHex
            && lhs.badgeForegroundHex == rhs.badgeForegroundHex
            && lhs.borderRGBA == rhs.borderRGBA
            && lhs.accentSoftRGBA == rhs.accentSoftRGBA
            && lhs.badgeBackgroundRGBA == rhs.badgeBackgroundRGBA
    }

    /// Version A: Ocean Mist (Light)
    public static let oceanMist = DelphinThemePalette(
        name: "Ocean Mist",
        isDark: false,
        cardBackgroundHex: "#FFFFFF",
        elevatedBackgroundHex: "#F8FBFF",
        sidebarBackgroundHex: "#F0F6FC",
        canvasBackgroundHex: "#EEF6FF",
        primaryTextHex: "#0F172A",
        secondaryTextHex: "#475569",
        subtleTextHex: "#64748B",
        accentHex: "#0284C7",
        accentForegroundHex: "#FFFFFF",
        badgeForegroundHex: "#0369A1",
        borderRGBA: (14, 116, 144, 0.14),
        accentSoftRGBA: (2, 132, 199, 0.12),
        badgeBackgroundRGBA: (14, 165, 233, 0.12)
    )

    /// Version C: Midnight Ray (Dark)
    public static let midnightRay = DelphinThemePalette(
        name: "Midnight Ray",
        isDark: true,
        cardBackgroundHex: "#131924",
        elevatedBackgroundHex: "#1A2232",
        sidebarBackgroundHex: "#0E131C",
        canvasBackgroundHex: "#0B0F17",
        primaryTextHex: "#F1F5F9",
        secondaryTextHex: "#CBD5E1",
        subtleTextHex: "#94A3B8",
        accentHex: "#22D3EE",
        accentForegroundHex: "#04131A",
        badgeForegroundHex: "#7DD3FC",
        borderRGBA: (148, 163, 184, 0.18),
        accentSoftRGBA: (34, 211, 238, 0.14),
        badgeBackgroundRGBA: (56, 189, 248, 0.16)
    )

    public var cardBackground: Color { Color(delphinHex: cardBackgroundHex) }
    public var elevatedBackground: Color { Color(delphinHex: elevatedBackgroundHex) }
    public var sidebarBackground: Color { Color(delphinHex: sidebarBackgroundHex) }
    public var canvasBackground: Color { Color(delphinHex: canvasBackgroundHex) }
    public var primaryText: Color { Color(delphinHex: primaryTextHex) }
    public var secondaryText: Color { Color(delphinHex: secondaryTextHex) }
    public var subtleText: Color { Color(delphinHex: subtleTextHex) }
    public var accent: Color { Color(delphinHex: accentHex) }
    public var accentForeground: Color { Color(delphinHex: accentForegroundHex) }
    public var badgeForeground: Color { Color(delphinHex: badgeForegroundHex) }

    public var border: Color {
        Color(
            red: borderRGBA.0 / 255.0,
            green: borderRGBA.1 / 255.0,
            blue: borderRGBA.2 / 255.0,
            opacity: borderRGBA.3
        )
    }

    public var accentSoft: Color {
        Color(
            red: accentSoftRGBA.0 / 255.0,
            green: accentSoftRGBA.1 / 255.0,
            blue: accentSoftRGBA.2 / 255.0,
            opacity: accentSoftRGBA.3
        )
    }

    public var badgeBackground: Color {
        Color(
            red: badgeBackgroundRGBA.0 / 255.0,
            green: badgeBackgroundRGBA.1 / 255.0,
            blue: badgeBackgroundRGBA.2 / 255.0,
            opacity: badgeBackgroundRGBA.3
        )
    }

    public var cardShadowColor: Color {
        isDark
            ? Color.black.opacity(0.55)
            : Color(red: 2.0 / 255.0, green: 132.0 / 255.0, blue: 199.0 / 255.0, opacity: 0.18)
    }

    public var cornerRadius: CGFloat {
        isDark ? 16 : 18
    }

    // Semantic FSRS rating colors matching delphin-ui-concepts.html
    public var ratingAgainForeground: Color { Color(delphinHex: "#F43F5E") }
    public var ratingAgainBackground: Color { Color(delphinHex: "#F43F5E").opacity(0.12) }
    public var ratingAgainBorder: Color { Color(delphinHex: "#FB7185").opacity(0.40) }

    public var ratingHardForeground: Color { Color(delphinHex: "#F59E0B") }
    public var ratingHardBackground: Color { Color(delphinHex: "#F59E0B").opacity(0.12) }
    public var ratingHardBorder: Color { Color(delphinHex: "#FBBF24").opacity(0.40) }

    public var ratingGoodForeground: Color { Color(delphinHex: "#10B981") }
    public var ratingGoodBackground: Color { Color(delphinHex: "#10B981").opacity(0.12) }
    public var ratingGoodBorder: Color { Color(delphinHex: "#34D399").opacity(0.40) }
}

private struct DelphinThemePaletteKey: EnvironmentKey {
    static let defaultValue: DelphinThemePalette = .oceanMist
}

public extension EnvironmentValues {
    var delphinPalette: DelphinThemePalette {
        get { self[DelphinThemePaletteKey.self] }
        set { self[DelphinThemePaletteKey.self] = newValue }
    }
}

public extension Color {
    /// Initializes a `Color` from a 6-digit hex string like `#0284C7`.
    init(delphinHex hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var value: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&value)
        let r = Double((value >> 16) & 0xFF) / 255.0
        let g = Double((value >> 8) & 0xFF) / 255.0
        let b = Double(value & 0xFF) / 255.0
        self.init(red: r, green: g, blue: b)
    }
}
