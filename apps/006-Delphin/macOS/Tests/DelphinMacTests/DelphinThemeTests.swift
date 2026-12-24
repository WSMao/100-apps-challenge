import Foundation
import SwiftUI
import Testing
@testable import DelphinMacKit

@Suite("DelphinTheme")
@MainActor
struct DelphinThemeTests {

    private func makeIsolatedDefaults() -> (UserDefaults, String) {
        let suiteName = "com.wsmao.delphin.theme.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        return (defaults, suiteName)
    }

    @Test("Resolves exact Ocean Mist and Midnight Ray palettes for every theme preference and color scheme")
    func resolvesExactPalettesForPreferences() {
        #expect(DelphinThemePreference.system.resolvedPalette(for: .light) == .oceanMist)
        #expect(DelphinThemePreference.system.resolvedPalette(for: .dark) == .midnightRay)
        #expect(DelphinThemePreference.oceanMist.resolvedPalette(for: .light) == .oceanMist)
        #expect(DelphinThemePreference.oceanMist.resolvedPalette(for: .dark) == .oceanMist)
        #expect(DelphinThemePreference.midnightRay.resolvedPalette(for: .light) == .midnightRay)
        #expect(DelphinThemePreference.midnightRay.resolvedPalette(for: .dark) == .midnightRay)

        #expect(DelphinThemePreference.system.preferredColorScheme == nil)
        #expect(DelphinThemePreference.oceanMist.preferredColorScheme == .light)
        #expect(DelphinThemePreference.midnightRay.preferredColorScheme == .dark)
    }

    @Test("Matches canonical hex tokens from delphin-ui-concepts.html for Ocean Mist and Midnight Ray")
    func matchesCanonicalDesignTokens() {
        let ocean = DelphinThemePalette.oceanMist
        #expect(ocean.cardBackgroundHex == "#FFFFFF")
        #expect(ocean.elevatedBackgroundHex == "#F8FBFF")
        #expect(ocean.sidebarBackgroundHex == "#F0F6FC")
        #expect(ocean.canvasBackgroundHex == "#EEF6FF")
        #expect(ocean.primaryTextHex == "#0F172A")
        #expect(ocean.secondaryTextHex == "#475569")
        #expect(ocean.subtleTextHex == "#64748B")
        #expect(ocean.accentHex == "#0284C7")
        #expect(ocean.accentForegroundHex == "#FFFFFF")
        #expect(ocean.badgeForegroundHex == "#0369A1")

        let midnight = DelphinThemePalette.midnightRay
        #expect(midnight.cardBackgroundHex == "#131924")
        #expect(midnight.elevatedBackgroundHex == "#1A2232")
        #expect(midnight.sidebarBackgroundHex == "#0E131C")
        #expect(midnight.canvasBackgroundHex == "#0B0F17")
        #expect(midnight.primaryTextHex == "#F1F5F9")
        #expect(midnight.secondaryTextHex == "#CBD5E1")
        #expect(midnight.subtleTextHex == "#94A3B8")
        #expect(midnight.accentHex == "#22D3EE")
        #expect(midnight.accentForegroundHex == "#04131A")
        #expect(midnight.badgeForegroundHex == "#7DD3FC")
    }

    @Test("Persists themePreference in DelphinSettingsStore and resets back to .system")
    func persistsThemePreferenceAndResets() {
        let (defaults, suiteName) = makeIsolatedDefaults()
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = DelphinSettingsStore(userDefaults: defaults, environment: [:])
        #expect(store.themePreference == .system)

        store.themePreference = .midnightRay
        let reloadedMidnight = DelphinSettingsStore(userDefaults: defaults, environment: [:])
        #expect(reloadedMidnight.themePreference == .midnightRay)

        reloadedMidnight.themePreference = .oceanMist
        let reloadedOcean = DelphinSettingsStore(userDefaults: defaults, environment: [:])
        #expect(reloadedOcean.themePreference == .oceanMist)

        reloadedOcean.resetToDefaults()
        #expect(reloadedOcean.themePreference == .system)

        let reloadedAfterReset = DelphinSettingsStore(userDefaults: defaults, environment: [:])
        #expect(reloadedAfterReset.themePreference == .system)
    }
}
