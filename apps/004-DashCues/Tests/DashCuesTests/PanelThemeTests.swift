import XCTest
@testable import DashCuesCore

/// Theme setting (default, persistence, backward-compatible decoding), token resolution and the pure
/// presentation rules of the restyled panel.
@MainActor
final class PanelThemeTests: XCTestCase {
    private func makeDefaults() -> (UserDefaults, String) {
        let suite = "DashCues.SelfTest.\(UUID())"
        return (UserDefaults(suiteName: suite)!, suite)
    }

    func testThemeDefaultsToSystem() {
        XCTAssertEqual(PanelSettings().theme, .system)
        XCTAssertEqual(PanelThemeSetting.allCases, [.system, .light, .dark])
    }

    func testThemePersistsAcrossStoreInstances() {
        let (defaults, suite) = makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        PanelSettingsStore(defaults: defaults).update { $0.theme = .dark }
        XCTAssertEqual(PanelSettingsStore(defaults: defaults).settings.theme, .dark)
    }

    func testSettingsStoredBeforeThemeExistedStillDecode() throws {
        let (defaults, suite) = makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        let legacy = #"{"sortByTag":true,"reversed":false,"keyOnly":true,"fixedColumns":2,"showTagColumn":false,"highlightMatches":false,"textSize":"large"}"#
        defaults.set(Data(legacy.utf8), forKey: PanelSettingsStore.key)
        let settings = PanelSettingsStore(defaults: defaults).settings
        XCTAssertEqual(settings.theme, .system)
        XCTAssertTrue(settings.sortByTag)
        XCTAssertTrue(settings.keyOnly)
        XCTAssertEqual(settings.fixedColumns, 2)
        XCTAssertFalse(settings.highlightMatches)
        XCTAssertEqual(settings.textSize, .large)
    }

    func testSystemThemeFollowsTheAppearanceAndExplicitThemesIgnoreIt() {
        XCTAssertTrue(PanelTheme.resolve(.system, systemIsDark: true).isDark)
        XCTAssertFalse(PanelTheme.resolve(.system, systemIsDark: false).isDark)
        XCTAssertFalse(PanelTheme.resolve(.light, systemIsDark: true).isDark)
        XCTAssertTrue(PanelTheme.resolve(.dark, systemIsDark: false).isDark)
    }

    func testTokensMatchTheDesignPalettes() {
        let dark = PanelTheme.resolve(.dark, systemIsDark: false).palette
        XCTAssertEqual(dark.panel, 0x161922)
        XCTAssertEqual(dark.border, 0x2B3040)
        XCTAssertEqual(dark.appBorder, 0x3A4160)
        XCTAssertEqual(dark.hitBackground, 0x2F6F5A)
        let light = PanelTheme.resolve(.light, systemIsDark: true).palette
        XCTAssertEqual(light.panel, 0xFFFFFF)
        XCTAssertEqual(light.hitBackground, 0xFFE58A)
        XCTAssertEqual(light.appBorder, 0xB8C0D6)
    }

    func testLogoReplacesTheAppTagOnlyWhenTheAppHasNoLogoAtAll() {
        XCTAssertTrue(AppLogoRule.hasLogo(customIconDecodes: true, installedIconAvailable: false, symbolName: "app"))
        XCTAssertTrue(AppLogoRule.hasLogo(customIconDecodes: false, installedIconAvailable: true, symbolName: "app"))
        XCTAssertTrue(AppLogoRule.hasLogo(customIconDecodes: false, installedIconAvailable: false, symbolName: "terminal"))
        XCTAssertFalse(AppLogoRule.hasLogo(customIconDecodes: false, installedIconAvailable: false, symbolName: "app"))
        XCTAssertFalse(AppLogoRule.hasLogo(customIconDecodes: false, installedIconAvailable: false, symbolName: ""))
    }

    func testSheetKindIconAndLabel() {
        XCTAssertEqual(SheetKind.shortcuts.panelSymbolName, "command")
        XCTAssertEqual(SheetKind.keyValue.panelSymbolName, "list.bullet.rectangle")
        XCTAssertEqual(SheetKind.shortcuts.panelKindLabel, "快捷鍵")
        XCTAssertEqual(SheetKind.keyValue.panelKindLabel, "Key-Value")
    }

    func testSettingsRowsApplyTheTheme() {
        var settings = PanelSettings()
        PanelSettingRow.themeDark.activate(&settings)
        XCTAssertEqual(settings.theme, .dark)
        XCTAssertTrue(PanelSettingRow.themeDark.isOn(settings))
        XCTAssertFalse(PanelSettingRow.themeSystem.isOn(settings))
        PanelSettingRow.themeLight.activate(&settings)
        XCTAssertEqual(settings.theme, .light)
        XCTAssertEqual(PanelOverlayKind.settings.rows, [.themeSystem, .themeLight, .themeDark])
        XCTAssertEqual(PanelOverlayKind.settings.commandName, "settings")
    }

    func testSlashSettingsParses() {
        XCTAssertEqual(SlashCommandParser.matches(for: "/set"), [.settings])
        XCTAssertEqual(SlashCommandParser.matches(for: "/s"), [.sort, .settings])
    }
}
