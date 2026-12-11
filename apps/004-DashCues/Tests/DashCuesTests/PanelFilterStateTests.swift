import XCTest
@testable import DashCuesCore

/// 選單面板的 Filter 狀態模型:事件序列 → chip 列表 / 未確定文字 / 焦點。
final class PanelFilterStateTests: XCTestCase {
    func testStartsEmptyWithFocusInSearchField() {
        let state = PanelFilterState()
        XCTAssertEqual(state.chips, [])
        XCTAssertEqual(state.pendingText, "")
        XCTAssertEqual(state.focus, .searchField)
    }

    func testSelectingAppAddsAppChipAndClearsPendingText() {
        var state = PanelFilterState()
        state.setPendingText("git")
        state.selectApp("a1")
        XCTAssertEqual(state.chips, [.app("a1")])
        XCTAssertEqual(state.pendingText, "")
        XCTAssertEqual(state.focus, .searchField)
    }

    func testSecondAppSelectionIsIgnored() {
        var state = PanelFilterState()
        state.selectApp("a1")
        state.selectApp("a2")
        XCTAssertEqual(state.chips, [.app("a1")])
    }

    func testSheetChipRequiresAnAppChipAndFollowsIt() {
        var state = PanelFilterState()
        state.selectSheet("s1")
        XCTAssertEqual(state.chips, [], "A Sheet chip is only valid inside an App.")
        state.selectApp("a1")
        state.selectSheet("s1")
        state.selectSheet("s2")
        XCTAssertEqual(state.chips, [.app("a1"), .sheet("s1")])
        XCTAssertEqual(state.focus, .searchField)
    }

    func testCommitTurnsPendingTextIntoKeywordChip() {
        var state = PanelFilterState()
        state.selectApp("a1")
        state.setPendingText("  worktree ")
        state.commit()
        XCTAssertEqual(state.chips, [.app("a1"), .keyword("worktree")])
        XCTAssertEqual(state.pendingText, "")
        state.commit()
        XCTAssertEqual(state.chips.count, 2, "Committing empty text changes nothing.")
    }

    func testBackspaceDeletesCharactersThenInnermostChip() {
        var state = PanelFilterState()
        state.selectApp("a1")
        state.selectSheet("s1")
        state.setPendingText("ab")
        state.backspace()
        XCTAssertEqual(state.pendingText, "a")
        state.backspace()
        XCTAssertEqual(state.pendingText, "")
        XCTAssertEqual(state.chips, [.app("a1"), .sheet("s1")])
        state.backspace()
        XCTAssertEqual(state.chips, [.app("a1")])
        state.backspace()
        XCTAssertEqual(state.chips, [])
        state.backspace()
        XCTAssertEqual(state.chips, [])
    }

    // Changed for ADR 0003 (revised) / issue #202: Esc in the search field no longer closes the panel.
    func testEscapeClearsPendingTextAndNeverCloses() {
        var state = PanelFilterState()
        state.selectApp("a1")
        state.setPendingText("abc")
        XCTAssertEqual(state.escape(), .clearedText)
        XCTAssertEqual(state.pendingText, "")
        XCTAssertEqual(state.chips, [.app("a1")], "Esc with text must not touch chips.")
        XCTAssertEqual(state.escape(), .none, "Already in the field with nothing to clear: cannot go back further.")
    }

    // Changed for ADR 0003 (revised) / issue #202: the initial screen's Esc does nothing instead of closing.
    func testEscapeOnEmptyStateDoesNothing() {
        var state = PanelFilterState()
        XCTAssertEqual(state.escape(), .none)
        XCTAssertEqual(state, PanelFilterState())
    }

    func testLeaveSheetDropsOnlyTheSheetChip() {
        var state = PanelFilterState()
        state.selectApp("a1")
        state.selectSheet("s1")
        state.focusList()
        state.leaveSheet()
        XCTAssertEqual(state.chips, [.app("a1")])
        XCTAssertEqual(state.focus, .list, "Stepping back from an item lands on the Sheet tabs.")
    }

    func testResetReturnsToInitialScreen() {
        var state = PanelFilterState()
        state.selectApp("a1")
        state.selectSheet("s1")
        state.commit()
        state.setPendingText("x")
        state.focusList()
        state.reset()
        XCTAssertEqual(state, PanelFilterState())
    }

    func testPendingTextIsALiveKeywordWithoutBecomingAChip() {
        var state = PanelFilterState()
        XCTAssertFalse(state.isSearching)
        state.setPendingText("  wt ")
        XCTAssertTrue(state.isSearching)
        XCTAssertEqual(state.searchChips, [.keyword("wt")])
        XCTAssertEqual(state.chips, [], "Live text is not committed.")
        state.setPendingText("   ")
        XCTAssertFalse(state.isSearching, "Blank text is not a query.")
        state.setPendingText("")
        XCTAssertFalse(state.isSearching, "Clearing the input returns to the App list.")
    }

    func testLiveTextKeepsExistingChipScopeAndSlashIsNotAQuery() {
        var state = PanelFilterState()
        state.selectApp("a1")
        state.setPendingText("wt")
        XCTAssertEqual(state.searchChips, [.app("a1"), .keyword("wt")])
        state.commit()
        state.setPendingText("more")
        XCTAssertEqual(state.searchChips, [.app("a1"), .keyword("wt"), .keyword("more")])
        state.setPendingText("/pin")
        XCTAssertEqual(state.searchChips, [.app("a1"), .keyword("wt")])
        XCTAssertTrue(state.isSearching, "The committed keyword chip still searches.")
    }

    func testFocusMovesBetweenSearchFieldAndList() {
        var state = PanelFilterState()
        state.focusList()
        XCTAssertEqual(state.focus, .list)
        state.focusSearchField()
        XCTAssertEqual(state.focus, .searchField)
    }

    func testTypingReturnsFocusToSearchField() {
        var state = PanelFilterState()
        state.focusList()
        state.setPendingText("x")
        XCTAssertEqual(state.focus, .searchField)
    }

    func testPanelSizeIsSeventyPercentOfVisibleFrame() {
        let size = MenuPanelGeometry.panelSize(in: CGSize(width: 1600, height: 1000))
        XCTAssertEqual(size.width, 1120, accuracy: 0.5)
        XCTAssertEqual(size.height, 700, accuracy: 0.5)
    }

    func testPanelSizeIsClampedAndNeverExceedsSmallScreens() {
        let huge = MenuPanelGeometry.panelSize(in: CGSize(width: 6000, height: 4000))
        XCTAssertEqual(huge, CGSize(width: 1600, height: 1100))
        let small = MenuPanelGeometry.panelSize(in: CGSize(width: 500, height: 300))
        XCTAssertLessThanOrEqual(small.width, 500)
        XCTAssertLessThanOrEqual(small.height, 300)
        let medium = MenuPanelGeometry.panelSize(in: CGSize(width: 800, height: 500))
        XCTAssertEqual(medium, CGSize(width: 640, height: 420), "Minimum size applies when it still fits.")
    }
}
