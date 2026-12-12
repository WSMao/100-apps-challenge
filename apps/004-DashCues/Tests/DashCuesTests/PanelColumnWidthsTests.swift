import XCTest
@testable import DashCuesCore

/// Per-Sheet draggable column widths of the Panel's Key-Value content (#232).
@MainActor
final class PanelColumnWidthsTests: XCTestCase {
    private func makeDefaults() -> (UserDefaults, String) {
        let suite = "DashCues.SelfTest.\(UUID())"
        return (UserDefaults(suiteName: suite)!, suite)
    }

    // MARK: Value type

    func testDefaultsAreKey34AndTag14Percent() {
        XCTAssertEqual(PanelColumnWidths.standard.key, 0.34, accuracy: 1e-9)
        XCTAssertEqual(PanelColumnWidths.standard.tag, 0.14, accuracy: 1e-9)
        XCTAssertEqual(PanelColumnWidths(), .standard)
    }

    func testInitClampsEachWidthToItsRange() {
        XCTAssertEqual(PanelColumnWidths(key: 0.01, tag: 0.01).key, 0.15, accuracy: 1e-9)
        XCTAssertEqual(PanelColumnWidths(key: 0.9, tag: 0.9).key, 0.60, accuracy: 1e-9)
        XCTAssertEqual(PanelColumnWidths(key: 0.3, tag: 0.01).tag, 0.08, accuracy: 1e-9)
        XCTAssertEqual(PanelColumnWidths(key: 0.3, tag: 0.9).tag, 0.30, accuracy: 1e-9)
    }

    func testResolvedKeepsValueAtLeastTwentyPercentWhenTheTagColumnShows() {
        let wide = PanelColumnWidths(key: 0.60, tag: 0.30)
        let shown = wide.resolved(showsTag: true)
        XCTAssertEqual(shown.key, 0.60, accuracy: 1e-9)
        XCTAssertEqual(shown.tag, 0.20, accuracy: 1e-9)
        XCTAssertEqual(shown.value(showsTag: true), 0.20, accuracy: 1e-9)
        // Hidden tag column: the stored tag width is left alone and Value takes the remainder.
        XCTAssertEqual(wide.resolved(showsTag: false), wide)
        XCTAssertEqual(wide.value(showsTag: false), 0.40, accuracy: 1e-9)
    }

    // MARK: Pure drag function

    private let width: CGFloat = 1000

    func testDraggingTheKeyValueLineSetsTheKeyWidthAndLeavesTheTag() {
        let result = PanelColumnDrag.apply(.standard, line: .keyValue, pointerX: 400, contentWidth: width, showsTag: true)
        XCTAssertEqual(result.key, 0.40, accuracy: 1e-9)
        XCTAssertEqual(result.tag, 0.14, accuracy: 1e-9)
    }

    func testDraggingTheValueTagLineSetsTheTagWidthFromTheRightEdge() {
        let result = PanelColumnDrag.apply(.standard, line: .valueTag, pointerX: 800, contentWidth: width, showsTag: true)
        XCTAssertEqual(result.tag, 0.20, accuracy: 1e-9)
        XCTAssertEqual(result.key, 0.34, accuracy: 1e-9)
    }

    func testKeyDragIsClampedToFifteenAndSixtyPercent() {
        XCTAssertEqual(PanelColumnDrag.apply(.standard, line: .keyValue, pointerX: -50, contentWidth: width, showsTag: false).key, 0.15, accuracy: 1e-9)
        XCTAssertEqual(PanelColumnDrag.apply(.standard, line: .keyValue, pointerX: 990, contentWidth: width, showsTag: false).key, 0.60, accuracy: 1e-9)
    }

    func testTagDragIsClampedToEightAndThirtyPercent() {
        XCTAssertEqual(PanelColumnDrag.apply(.standard, line: .valueTag, pointerX: 990, contentWidth: width, showsTag: true).tag, 0.08, accuracy: 1e-9)
        XCTAssertEqual(PanelColumnDrag.apply(.standard, line: .valueTag, pointerX: 0, contentWidth: width, showsTag: true).tag, 0.30, accuracy: 1e-9)
    }

    func testValueNeverDropsBelowTwentyPercentWhileDragging() {
        let tagHeavy = PanelColumnWidths(key: 0.34, tag: 0.30)
        let key = PanelColumnDrag.apply(tagHeavy, line: .keyValue, pointerX: 600, contentWidth: width, showsTag: true)
        XCTAssertEqual(key.key, 0.50, accuracy: 1e-9, "Key stops where Value would be 20 %.")
        let keyHeavy = PanelColumnWidths(key: 0.60, tag: 0.14)
        let tag = PanelColumnDrag.apply(keyHeavy, line: .valueTag, pointerX: 400, contentWidth: width, showsTag: true)
        XCTAssertEqual(tag.tag, 0.20, accuracy: 1e-9)
    }

    func testDragWithoutContentWidthChangesNothing() {
        XCTAssertEqual(PanelColumnDrag.apply(.standard, line: .keyValue, pointerX: 100, contentWidth: 0, showsTag: true), .standard)
    }

    func testBadgePercentIsTheDraggedColumnsWholePercent() {
        let widths = PanelColumnWidths(key: 0.4, tag: 0.2)
        XCTAssertEqual(PanelColumnDrag.percent(of: .keyValue, in: widths), 40)
        XCTAssertEqual(PanelColumnDrag.percent(of: .valueTag, in: widths), 20)
    }

    // MARK: Header rule

    func testHeaderShowsKeyValueAndOptionalTagWhenSideBySide() {
        XCTAssertEqual(PanelColumnHeader.labels(showsValueColumn: true, showsTagColumn: false), ["KEY", "VALUE"])
        XCTAssertEqual(PanelColumnHeader.labels(showsValueColumn: true, showsTagColumn: true), ["KEY", "VALUE", "標籤"])
        XCTAssertEqual(PanelColumnHeader.lines(showsValueColumn: true, showsTagColumn: false), [.keyValue])
        XCTAssertEqual(PanelColumnHeader.lines(showsValueColumn: true, showsTagColumn: true), [.keyValue, .valueTag])
    }

    func testKeyOnlyLayoutShowsJustTheKeyAndNoDraggableLine() {
        XCTAssertEqual(PanelColumnHeader.labels(showsValueColumn: false, showsTagColumn: false), ["KEY"])
        XCTAssertEqual(PanelColumnHeader.lines(showsValueColumn: false, showsTagColumn: true), [])
    }

    func testOnlyAKeyValueSheetWithItemsGetsAHeader() {
        XCTAssertTrue(PanelColumnHeader.isVisible(kind: .keyValue, itemCount: 3))
        XCTAssertFalse(PanelColumnHeader.isVisible(kind: .keyValue, itemCount: 0))
        XCTAssertFalse(PanelColumnHeader.isVisible(kind: .shortcuts, itemCount: 3))
    }

    // MARK: Settings, per Sheet, persistence

    func testWidthsDefaultForSheetsWithoutAnOverride() {
        XCTAssertEqual(PanelSettings().columnWidths(for: "any-sheet"), .standard)
    }

    func testSheetsKeepIndependentWidths() {
        var settings = PanelSettings()
        settings.setColumnWidths(PanelColumnWidths(key: 0.5, tag: 0.1), for: "a")
        settings.setColumnWidths(PanelColumnWidths(key: 0.2, tag: 0.25), for: "b")
        XCTAssertEqual(settings.columnWidths(for: "a").key, 0.5, accuracy: 1e-9)
        XCTAssertEqual(settings.columnWidths(for: "b").key, 0.2, accuracy: 1e-9)
        XCTAssertEqual(settings.columnWidths(for: "c"), .standard)
    }

    func testSettingTheStandardWidthsOrNilResetsTheSheet() {
        var settings = PanelSettings()
        settings.setColumnWidths(PanelColumnWidths(key: 0.5, tag: 0.1), for: "a")
        settings.setColumnWidths(nil, for: "a")
        XCTAssertEqual(settings.columnWidths(for: "a"), .standard)
        XCTAssertEqual(settings, PanelSettings(), "A reset leaves no entry behind.")
    }

    func testStorePersistsWidthsPerSheetAcrossInstances() {
        let (defaults, suite) = makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        let first = PanelSettingsStore(defaults: defaults)
        first.update { $0.setColumnWidths(PanelColumnWidths(key: 0.5, tag: 0.1), for: "a") }
        first.update { $0.setColumnWidths(PanelColumnWidths(key: 0.2, tag: 0.25), for: "b") }
        let second = PanelSettingsStore(defaults: defaults)
        XCTAssertEqual(second.settings.columnWidths(for: "a"), PanelColumnWidths(key: 0.5, tag: 0.1))
        XCTAssertEqual(second.settings.columnWidths(for: "b"), PanelColumnWidths(key: 0.2, tag: 0.25))
    }

    func testStoredSettingsWithoutColumnWidthsStillDecode() throws {
        let (defaults, suite) = makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        defaults.set(Data(#"{"sortByTag":true,"textSize":"large"}"#.utf8), forKey: PanelSettingsStore.key)
        let store = PanelSettingsStore(defaults: defaults)
        XCTAssertTrue(store.settings.sortByTag)
        XCTAssertEqual(store.settings.textSize, .large)
        XCTAssertEqual(store.settings.columnWidths(for: "a"), .standard)
    }

    func testOutOfRangeStoredWidthsAreClampedOnLoad() {
        let (defaults, suite) = makeDefaults()
        defer { defaults.removePersistentDomain(forName: suite) }
        defaults.set(Data(#"{"columnWidths":{"a":{"key":5,"tag":-1}}}"#.utf8), forKey: PanelSettingsStore.key)
        let widths = PanelSettingsStore(defaults: defaults).settings.columnWidths(for: "a")
        XCTAssertEqual(widths.key, 0.60, accuracy: 1e-9)
        XCTAssertEqual(widths.tag, 0.08, accuracy: 1e-9)
    }

    /// ADR 0001: Panel column widths never touch the Sheet or the Editor's own widths.
    func testChangingPanelWidthsLeavesTheSheetAndEditorWidthsUntouched() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-colw-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        let before = try encoder.encode(store.applications)
        let panel = PanelSettingsStore(defaults: nil)
        panel.update { $0.setColumnWidths(PanelColumnWidths(key: 0.5, tag: 0.1), for: "x") }
        XCTAssertEqual(try encoder.encode(store.applications), before)
    }
}
