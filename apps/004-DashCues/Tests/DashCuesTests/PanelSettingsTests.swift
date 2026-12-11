import XCTest
@testable import DashCuesCore

@MainActor
final class PanelSettingsTests: XCTestCase {
    private func makeDefaults() -> (UserDefaults, String) {
        let suite = "DashCues.SelfTest.\(UUID())"
        return (UserDefaults(suiteName: suite)!, suite)
    }

    func testDefaultsAreAdaptiveAndUnsorted() {
        let settings = PanelSettings()
        XCTAssertFalse(settings.sortByTag)
        XCTAssertFalse(settings.reversed)
        XCTAssertFalse(settings.keyOnly)
        XCTAssertEqual(settings.fixedColumns, 0)
        XCTAssertFalse(settings.showTagColumn)
        XCTAssertTrue(settings.highlightMatches)
        XCTAssertEqual(settings.textSize, .medium)
        XCTAssertEqual(settings.viewSettings, PanelViewSettings())
    }

    func testViewSettingsFeedTheLayoutDecision() {
        var settings = PanelSettings()
        settings.keyOnly = true
        settings.fixedColumns = 3
        XCTAssertEqual(settings.viewSettings, PanelViewSettings(keyOnly: true, fixedColumns: 3))
        XCTAssertEqual(PanelLayoutDecision.decide(width: 2000, kind: .shortcuts, settings: settings.viewSettings).columns, 3)
        XCTAssertFalse(PanelLayoutDecision.decide(width: 2000, kind: .keyValue, settings: settings.viewSettings).showValueColumn)
    }

    func testStorePersistsChangesAcrossInstances() {
        let (defaults, suite) = makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        let first = PanelSettingsStore(defaults: defaults)
        first.update { $0.sortByTag = true; $0.reversed = true; $0.fixedColumns = 2; $0.textSize = .large }
        let second = PanelSettingsStore(defaults: defaults)
        XCTAssertTrue(second.settings.sortByTag)
        XCTAssertTrue(second.settings.reversed)
        XCTAssertEqual(second.settings.fixedColumns, 2)
        XCTAssertEqual(second.settings.textSize, .large)
    }

    func testCorruptStoredDataFallsBackToDefaults() {
        let (defaults, suite) = makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        defaults.set(Data("not json".utf8), forKey: PanelSettingsStore.key)
        XCTAssertEqual(PanelSettingsStore(defaults: defaults).settings, PanelSettings())
    }

    func testFixedColumnsAreClampedToOneThroughFour() {
        let store = PanelSettingsStore(defaults: nil)
        store.update { $0.fixedColumns = 9 }
        XCTAssertEqual(store.settings.fixedColumns, 4)
        store.update { $0.fixedColumns = -3 }
        XCTAssertEqual(store.settings.fixedColumns, 0)
    }

    func testStoreWithoutDefaultsDoesNotPersist() {
        let store = PanelSettingsStore(defaults: nil)
        store.update { $0.keyOnly = true }
        XCTAssertTrue(store.settings.keyOnly)
    }

    // MARK: Ordering

    private let library = ["B", "A"]
    private func item(_ id: String, _ tags: [String]) -> KeyValueEntry { KeyValueEntry(id: id, key: id, value: "", tags: tags) }

    func testDefaultOrderKeepsInputOrder() {
        let items = [item("1", ["A"]), item("2", ["B"]), item("3", [])]
        XCTAssertEqual(PanelOrdering.arrange(items, tags: \.tags, library: library, settings: PanelSettings()).map(\.id), ["1", "2", "3"])
    }

    func testSortByTagGroupsInLibraryOrderWithUnclassifiedLast() {
        var settings = PanelSettings()
        settings.sortByTag = true
        let items = [item("1", ["A"]), item("2", []), item("3", ["B"]), item("4", ["A"])]
        XCTAssertEqual(PanelOrdering.arrange(items, tags: \.tags, library: library, settings: settings).map(\.id), ["3", "1", "4", "2"])
    }

    func testReversedReversesGroupOrderAndItemsInsideGroups() {
        var settings = PanelSettings()
        settings.sortByTag = true
        settings.reversed = true
        let items = [item("1", ["A"]), item("2", []), item("3", ["B"]), item("4", ["A"])]
        XCTAssertEqual(PanelOrdering.arrange(items, tags: \.tags, library: library, settings: settings).map(\.id), ["2", "4", "1", "3"])
    }

    func testReversedWithoutTagSortReversesPlainOrder() {
        var settings = PanelSettings()
        settings.reversed = true
        let items = [item("1", []), item("2", []), item("3", [])]
        XCTAssertEqual(PanelOrdering.arrange(items, tags: \.tags, library: library, settings: settings).map(\.id), ["3", "2", "1"])
    }

    private func result(_ id: String, _ tags: [String]) -> PanelResultItem {
        PanelResultItem(id: id, appID: "a", sheetID: "s", itemID: id, kind: .keyValue, fields: [], tags: tags, matchedTags: [], notes: "")
    }

    func testResultsReverseAppsSheetsAndItems() {
        let sheet1 = PanelResultSheet(id: "s1", name: "S1", kind: .keyValue, items: [result("1", []), result("2", [])])
        let sheet2 = PanelResultSheet(id: "s2", name: "S2", kind: .keyValue, items: [result("3", [])])
        let results = PanelSearchResults(terms: ["x"], apps: [
            PanelResultApp(id: "a1", name: "A1", sheets: [sheet1, sheet2]),
            PanelResultApp(id: "a2", name: "A2", sheets: [sheet2]),
        ])
        var settings = PanelSettings()
        settings.reversed = true
        let out = PanelOrdering.arrange(results, libraries: [:], settings: settings)
        XCTAssertEqual(out.apps.map(\.id), ["a2", "a1"])
        XCTAssertEqual(out.apps[1].sheets.map(\.id), ["s2", "s1"])
        XCTAssertEqual(out.apps[1].sheets[1].items.map(\.itemID), ["2", "1"])
        XCTAssertEqual(out.terms, ["x"])
    }

    func testResultsSortByTagUsesAppTagLibrary() {
        let sheet = PanelResultSheet(id: "s", name: "S", kind: .keyValue, items: [result("1", ["A"]), result("2", ["B"])])
        let results = PanelSearchResults(terms: [], apps: [PanelResultApp(id: "a1", name: "A1", sheets: [sheet])])
        var settings = PanelSettings()
        settings.sortByTag = true
        let out = PanelOrdering.arrange(results, libraries: ["a1": ["B", "A"]], settings: settings)
        XCTAssertEqual(out.items.map(\.itemID), ["2", "1"])
    }
}
