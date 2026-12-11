import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// PR-feedback behaviour of the menu panel (#202/#203/#204): live search, tab Down, Cmd+F, Esc stepping.
final class MenuPanelFeedbackTests: XCTestCase {
    private final class Clock { var now: TimeInterval = 100 }
    private final class Counter { var value = 0 }

    private var dir: URL!
    private var panel: MenuPanel!
    private var model: MenuPanelModel!
    private var store: ShortcutStore!
    private var clock = Clock()
    private var closed = Counter()
    private var gitID = "", kvSheetID = ""
    private let down: UInt16 = 125, up: UInt16 = 126, right: UInt16 = 124, enter: UInt16 = 36
    private let esc: UInt16 = 53

    @MainActor
    private func setUpPanel() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-panel-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        gitID = try store.addApplication(name: "Git", bundleIdentifier: "com.example.git", symbolName: "terminal")
        let vim = try store.addApplication(name: "Vim", bundleIdentifier: "com.example.vim", symbolName: "terminal")
        kvSheetID = try store.createSheet(kind: .keyValue, name: "常用指令", applicationID: gitID)
        let vimSheet = try store.createSheet(kind: .keyValue, name: "Motions", applicationID: vim)
        try store.saveKeyValueEntry(KeyValueEntry(id: "e1", key: "worktree add", value: "git worktree add ../x"),
                                    cheatsheetID: kvSheetID, applicationID: gitID)
        try store.saveKeyValueEntry(KeyValueEntry(id: "e2", key: "stash", value: "git stash"),
                                    cheatsheetID: kvSheetID, applicationID: gitID)
        try store.saveKeyValueEntry(KeyValueEntry(id: "v1", key: "yy", value: "yank worktree line"),
                                    cheatsheetID: vimSheet, applicationID: vim)
        let closed = self.closed, clock = self.clock
        model = MenuPanelModel(store: store, now: { clock.now }, onClose: { closed.value += 1 })
        panel = MenuPanel.make(model: model, rootView: MenuPanelView(store: store, model: model),
                               size: NSSize(width: 900, height: 600))
        panel.makeKeyAndOrderFront(nil)
        XCTAssertTrue(HostedWindow.waitUntil { self.panel.firstResponder is NSText })
    }

    @MainActor
    private func tearDownPanel() {
        panel.makeFirstResponder(nil)
        panel.contentViewController = nil
        panel.orderOut(nil)
        panel.close()
        HostedWindow.drain()
        try? FileManager.default.removeItem(at: dir)
    }

    @MainActor
    private func send(_ keyCode: UInt16, characters: String = "", modifiers: NSEvent.ModifierFlags = [], advance: TimeInterval = 1) {
        clock.now += advance
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: modifiers,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber, context: nil,
            characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: keyCode
        ) else { return }
        NSApp.postEvent(event, atStart: false)
        HostedWindow.drain()
    }

    /// Opens Git with the 常用指令 Sheet browsed (tabs focused, no Sheet chip).
    @MainActor
    private func browseGitSheet() {
        model.selectApp(gitID)
        model.browseSheet(kvSheetID)
        send(down) // search field -> tabs
        XCTAssertEqual(model.filter.focus, .list)
    }

    // MARK: Live search (#203)

    @MainActor
    func testTypingShowsResultsLiveAndClearingReturnsToAppList() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        model.setPendingText("worktree")
        XCTAssertTrue(model.isSearching)
        XCTAssertEqual(model.filter.chips, [], "Live text is not a chip until Enter.")
        XCTAssertEqual(model.searchResults.items.map(\.itemID).sorted(), ["e1", "v1"])
        model.setPendingText("")
        XCTAssertFalse(model.isSearching)
        XCTAssertFalse(model.visibleApplications.isEmpty)
    }

    @MainActor
    func testLiveResultsIncludeAppNameMatchesAndRespectAppChip() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        model.setPendingText("vim")
        XCTAssertEqual(model.searchResults.apps.map(\.id).count, 1, "App-name match shows that App.")
        model.setPendingText("")
        model.selectApp(gitID)
        model.setPendingText("worktree")
        XCTAssertEqual(model.searchResults.items.map(\.itemID), ["e1"], "Scoped by the existing App chip.")
    }

    @MainActor
    func testEnterCommitsLiveTextAndDownEntersLiveResults() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        model.setPendingText("worktree")
        send(down)
        XCTAssertEqual(model.filter.focus, .list)
        XCTAssertEqual(model.resultCursor.itemID, model.searchResults.items.first?.id)
        send(up)
        XCTAssertEqual(model.filter.focus, .searchField)
        send(enter)
        XCTAssertEqual(model.filter.chips, [.keyword("worktree")])
        XCTAssertEqual(model.filter.pendingText, "")
        XCTAssertEqual(model.searchResults.items.map(\.itemID).sorted(), ["e1", "v1"])
    }

    // MARK: Cmd+F (#202)

    @MainActor
    func testCommandFMovesCursorToSearchFieldFromAnyArea() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        // From a result list.
        model.setPendingText("worktree")
        send(down)
        XCTAssertEqual(model.filter.focus, .list)
        send(3, characters: "f", modifiers: .command)
        XCTAssertEqual(model.filter.focus, .searchField)
        XCTAssertTrue(HostedWindow.waitUntil { self.panel.firstResponder is NSText })
        // From the content area.
        model.setPendingText("")
        browseGitSheet()
        send(down)
        XCTAssertNotNil(model.content.selectedIndex)
        send(3, characters: "f", modifiers: .command)
        XCTAssertEqual(model.filter.focus, .searchField)
        XCTAssertNil(model.content.selectedIndex)
        XCTAssertEqual(model.filter.chips, [.app(gitID)], "Chips are kept.")
        // From the App list.
        send(esc); send(esc) // reset not triggered: 1s apart
        model.setPendingText("")
        send(down)
        send(3, characters: "f", modifiers: .command)
        XCTAssertEqual(model.filter.focus, .searchField)
    }

    // MARK: Tab Down (#202)

    @MainActor
    func testDownOnSheetTabEntersContentWithoutAddingSheetChip() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        browseGitSheet()
        send(down)
        XCTAssertEqual(model.filter.chips, [.app(gitID)], "No [Sheet] chip from Down.")
        XCTAssertEqual(model.content.selectedIndex, 0)
        send(down)
        XCTAssertEqual(model.content.selectedIndex, 1)
        send(enter)
        XCTAssertEqual(model.content.expandedIndex, 1, "Enter on an item expands it.")
    }

    @MainActor
    func testEnterOnTabStillAddsSheetChip() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        browseGitSheet()
        send(enter)
        XCTAssertEqual(model.filter.chips, [.app(gitID), .sheet(kvSheetID)])
    }

    // MARK: Esc (#202, ADR 0003)

    @MainActor
    func testEscStepsBackItemThenTabThenSearchFieldAndNeverCloses() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        browseGitSheet()
        send(enter)               // [Sheet] chip confirmed
        send(down)                // into content
        XCTAssertEqual(model.content.selectedIndex, 0)
        send(esc)                 // item -> tab
        XCTAssertEqual(model.filter.chips, [.app(gitID)])
        XCTAssertEqual(model.filter.focus, .list)
        XCTAssertNil(model.content.selectedIndex)
        send(esc)                 // tab -> search field
        XCTAssertEqual(model.filter.focus, .searchField)
        XCTAssertEqual(model.filter.chips, [.app(gitID)], "Slow Esc keeps the chips.")
        send(esc)
        send(esc)
        XCTAssertEqual(model.filter.focus, .searchField, "Already in the search field: cannot go back further.")
        XCTAssertEqual(closed.value, 0, "Esc never closes the panel.")
    }

    @MainActor
    func testEscFromItemReachedByTabDownGoesBackToTab() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        browseGitSheet()
        send(down)
        send(esc)
        XCTAssertNil(model.content.selectedIndex)
        XCTAssertEqual(model.filter.focus, .list)
        XCTAssertEqual(model.filter.chips, [.app(gitID)])
        send(enter)
        XCTAssertEqual(model.filter.chips, [.app(gitID), .sheet(kvSheetID)], "Back on the tab: Enter adds the chip.")
    }

    @MainActor
    func testEscInSearchFieldClearsPendingTextThenClosesOnInitialScreen() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        model.setPendingText("g")
        send(esc)
        XCTAssertEqual(model.filter.pendingText, "")
        XCTAssertEqual(closed.value, 0, "The first Esc only clears the text.")
        send(esc, advance: 1)
        XCTAssertEqual(closed.value, 1, "Nothing left to clear: Esc leaves the panel.")
        XCTAssertEqual(model.filter.chips, [])
    }

    @MainActor
    func testEscFromResultItemGoesBackToSearchField() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        model.setPendingText("worktree")
        send(enter)
        send(down)
        XCTAssertEqual(model.filter.focus, .list)
        send(esc)
        XCTAssertEqual(model.filter.focus, .searchField)
        XCTAssertEqual(model.filter.chips, [.keyword("worktree")])
    }

    @MainActor
    func testDoubleEscFromAnywhereResetsToInitialScreen() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        browseGitSheet()
        send(enter)
        send(down)
        send(esc, advance: 1)
        send(esc, advance: 0.1)
        XCTAssertEqual(model.filter, PanelFilterState())
        XCTAssertNil(model.content.selectedIndex)
        XCTAssertFalse(model.visibleApplications.isEmpty, "Back on the App list.")
        XCTAssertEqual(closed.value, 0)

        model.setPendingText("worktree")
        send(enter)
        send(down)
        send(esc, advance: 1)
        send(esc, advance: 0.1)
        XCTAssertEqual(model.filter, PanelFilterState(), "Also from search results.")
        XCTAssertFalse(model.isSearching)
    }

    @MainActor
    func testEscOnInitialScreenClosesPanel() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        send(esc)
        XCTAssertEqual(closed.value, 1)
    }

    @MainActor
    func testEscAfterDoubleEscResetClosesPanel() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        browseGitSheet()
        send(esc, advance: 1)
        send(esc, advance: 0.1)
        XCTAssertEqual(model.filter, PanelFilterState())
        XCTAssertEqual(closed.value, 0, "The reset itself does not close.")
        send(esc, advance: 0.1)
        XCTAssertEqual(closed.value, 1, "One more Esc leaves from the initial screen.")
    }

    @MainActor
    func testEscWithChipsInSearchFieldKeepsPanelOpen() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        browseGitSheet()
        send(esc, advance: 1)
        send(esc, advance: 1)
        XCTAssertFalse(model.filter.chips.isEmpty)
        XCTAssertEqual(closed.value, 0)
    }

    @MainActor
    func testOverlayEscStillClosesOnlyTheOverlay() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        model.setPendingText("/sort")
        send(enter)
        XCTAssertTrue(model.overlay.isOpen)
        send(esc)
        XCTAssertFalse(model.overlay.isOpen)
        XCTAssertEqual(closed.value, 0)
    }
}

/// Truncation rule shared by the content grid, search rows and pinned windows (#204).
final class PanelTruncationTests: XCTestCase {
    func testFocusedItemIsNeverTruncatedAndUnfocusedKeepsItsLimit() {
        XCTAssertNil(PanelTruncation.lineLimit(base: 1, focused: true, expanded: false))
        XCTAssertEqual(PanelTruncation.lineLimit(base: 1, focused: false, expanded: false), 1)
        XCTAssertEqual(PanelTruncation.lineLimit(base: 2, focused: false, expanded: false), 2)
        XCTAssertNil(PanelTruncation.lineLimit(base: 1, focused: false, expanded: true), "Enter preview still expands.")
    }
}
