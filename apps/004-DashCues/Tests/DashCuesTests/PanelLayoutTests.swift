import XCTest
@testable import DashCuesCore

/// 純函式:面板寬度 -> 欄數 / 是否並排 Value;以及網格方向鍵導覽。
final class PanelLayoutTests: XCTestCase {
    private let adaptive = PanelViewSettings()

    // MARK: Layout decision

    func testShortcutSheetColumnsFollowWidthThresholds() {
        let w = PanelLayoutDecision.shortcutColumnMinWidth
        XCTAssertEqual(PanelLayoutDecision.decide(width: 100, kind: .shortcuts, settings: adaptive).columns, 1)
        XCTAssertEqual(PanelLayoutDecision.decide(width: 0, kind: .shortcuts, settings: adaptive).columns, 1)
        XCTAssertEqual(PanelLayoutDecision.decide(width: w - 1, kind: .shortcuts, settings: adaptive).columns, 1)
        XCTAssertEqual(PanelLayoutDecision.decide(width: w * 2 - 1, kind: .shortcuts, settings: adaptive).columns, 1)
        XCTAssertEqual(PanelLayoutDecision.decide(width: w * 2, kind: .shortcuts, settings: adaptive).columns, 2)
        XCTAssertEqual(PanelLayoutDecision.decide(width: w * 3, kind: .shortcuts, settings: adaptive).columns, 3)
        XCTAssertEqual(PanelLayoutDecision.decide(width: 100_000, kind: .shortcuts, settings: adaptive).columns,
                       PanelLayoutDecision.maxColumns)
    }

    func testShortcutSheetNeverShowsValueColumn() {
        XCTAssertFalse(PanelLayoutDecision.decide(width: 2000, kind: .shortcuts, settings: adaptive).showValueColumn)
    }

    func testKeyValueShowsValueColumnOnlyWhenWideEnough() {
        let t = PanelLayoutDecision.keyValueSideBySideMinWidth
        let narrow = PanelLayoutDecision.decide(width: t - 1, kind: .keyValue, settings: adaptive)
        XCTAssertEqual(narrow, PanelContentLayout(columns: 1, showValueColumn: false))
        let wide = PanelLayoutDecision.decide(width: t, kind: .keyValue, settings: adaptive)
        XCTAssertEqual(wide, PanelContentLayout(columns: 1, showValueColumn: true))
        XCTAssertEqual(PanelLayoutDecision.decide(width: 5000, kind: .keyValue, settings: adaptive).columns, 1)
    }

    func testKeyOnlySettingHidesValueColumnEvenWhenWide() {
        var settings = PanelViewSettings()
        settings.keyOnly = true
        XCTAssertFalse(PanelLayoutDecision.decide(width: 2000, kind: .keyValue, settings: settings).showValueColumn)
    }

    func testFixedColumnsSettingOverridesWidth() {
        var settings = PanelViewSettings()
        settings.fixedColumns = 4
        XCTAssertEqual(PanelLayoutDecision.decide(width: 100, kind: .shortcuts, settings: settings).columns, 4)
        settings.fixedColumns = 0
        XCTAssertEqual(PanelLayoutDecision.decide(width: 100, kind: .shortcuts, settings: settings).columns, 1)
    }

    // MARK: Grid navigation (column-major)

    func testGridPlacementFillsTopToBottomColumnByColumn() {
        // 7 items, 3 columns -> 3 rows: col0 = 0,1,2 ; col1 = 3,4,5 ; col2 = 6
        let grid = PanelGrid(itemCount: 7, columns: 3)
        XCTAssertEqual(grid.rows, 3)
        XCTAssertEqual(grid.usedColumns, 3)
        XCTAssertEqual(grid.position(of: 4).column, 1)
        XCTAssertEqual(grid.position(of: 4).row, 1)
        XCTAssertEqual(grid.items(inColumn: 2), [6])
    }

    func testUpDownStayInColumnAndStopAtEnds() {
        let grid = PanelGrid(itemCount: 7, columns: 3)
        XCTAssertEqual(grid.move(from: 0, .down), 1)
        XCTAssertEqual(grid.move(from: 2, .down), 2, "Bottom of column 0 does not wrap into column 1.")
        XCTAssertNil(grid.move(from: 0, .up), "Top row: nothing above.")
        XCTAssertEqual(grid.move(from: 4, .up), 3)
        XCTAssertEqual(grid.move(from: 5, .down), 5)
        XCTAssertEqual(grid.move(from: 6, .down), 6, "Last column has a single item.")
    }

    func testLeftRightKeepRowAndLandOnLastItemOfShorterColumn() {
        let grid = PanelGrid(itemCount: 7, columns: 3)
        XCTAssertEqual(grid.move(from: 1, .right), 4)
        XCTAssertEqual(grid.move(from: 4, .left), 1)
        XCTAssertEqual(grid.move(from: 5, .right), 6, "Row 2 does not exist in column 2: last item.")
        XCTAssertEqual(grid.move(from: 6, .left), 3, "Back to column 1, row 0.")
        XCTAssertEqual(grid.move(from: 0, .left), 0, "Leftmost column stays.")
        XCTAssertEqual(grid.move(from: 6, .right), 6, "Rightmost column stays.")
    }

    func testGridWithFewerItemsThanColumnsUsesOnlyNeededColumns() {
        let grid = PanelGrid(itemCount: 2, columns: 5)
        XCTAssertEqual(grid.usedColumns, 2)
        XCTAssertEqual(grid.move(from: 0, .right), 1)
        XCTAssertEqual(grid.move(from: 1, .right), 1)
    }

    func testSingleColumnAndEmptyGrid() {
        let single = PanelGrid(itemCount: 3, columns: 1)
        XCTAssertEqual(single.move(from: 0, .down), 1)
        XCTAssertEqual(single.move(from: 1, .right), 1)
        XCTAssertEqual(single.move(from: 1, .left), 1)
        let empty = PanelGrid(itemCount: 0, columns: 3)
        XCTAssertEqual(empty.usedColumns, 0)
        XCTAssertEqual(empty.move(from: 0, .down), 0)
    }
}
