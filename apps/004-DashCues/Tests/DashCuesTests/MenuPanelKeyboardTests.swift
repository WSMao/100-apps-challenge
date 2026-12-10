import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// 新選單面板的鍵盤流程(真實 MenuPanel + MenuPanelView,事件經 NSApp.sendEvent)。
final class MenuPanelKeyboardTests: XCTestCase {
    private struct Fixture {
        let panel: MenuPanel
        let model: MenuPanelModel
        let store: ShortcutStore
        let gitID: String
        let vimID: String
        let defaults: UserDefaults
        let suite: String
        let dir: URL
        var closed: Closed
        @MainActor func teardown() {
            panel.makeFirstResponder(nil)
            panel.contentViewController = nil
            panel.orderOut(nil)
            panel.close()
            HostedWindow.drain()
            defaults.removePersistentDomain(forName: suite)
            try? FileManager.default.removeItem(at: dir)
        }
    }

    final class Closed { var count = 0 }

    @MainActor
    private func makeFixture() throws -> Fixture {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-panel-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let gitID = try store.addApplication(name: "Git", bundleIdentifier: "com.example.git", symbolName: "terminal")
        let vimID = try store.addApplication(name: "Vim", bundleIdentifier: "com.example.vim", symbolName: "terminal")
        _ = try store.createSheet(kind: .keyValue, name: "常用指令", applicationID: gitID)
        try store.setPinned(true, applicationID: vimID)
        let suite = "DashCues.SelfTest.\(UUID())"
        let defaults = UserDefaults(suiteName: suite)!
        let navigation = SharedContentNavigation(defaults: defaults)
        let closed = Closed()
        let model = MenuPanelModel(store: store, onClose: { closed.count += 1 })
        let panel = MenuPanel.make(
            model: model,
            rootView: MenuPanelView(
                store: store, pinnedWindowManager: PinnedMapWindowManager(), model: model,
                contentNavigation: navigation, clipboardWriter: { _ in true }
            ),
            size: NSSize(width: 900, height: 600)
        )
        panel.makeKeyAndOrderFront(nil)
        return Fixture(panel: panel, model: model, store: store, gitID: gitID, vimID: vimID,
                       defaults: defaults, suite: suite, dir: dir, closed: closed)
    }

    @MainActor
    private func send(_ fixture: Fixture, keyCode: UInt16, characters: String = "") {
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: fixture.panel.windowNumber, context: nil,
            characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: keyCode
        ) else { return }
        NSApp.postEvent(event, atStart: false)
        HostedWindow.drain()
    }

    private let down: UInt16 = 125, up: UInt16 = 126, right: UInt16 = 124, enter: UInt16 = 36
    private let esc: UInt16 = 53, backspace: UInt16 = 51

    @MainActor
    func testOpensEmptyWithCursorInSearchFieldAndPinnedAppFirst() throws {
        let f = try makeFixture()
        defer { f.teardown() }
        XCTAssertTrue(HostedWindow.waitUntil { f.panel.firstResponder is NSText }, "Cursor must be in the search field.")
        XCTAssertEqual(f.model.filter.chips, [])
        let ids = f.model.visibleApplications.map(\.id)
        XCTAssertEqual(ids.first, f.vimID, "Pinned apps come first.")
        XCTAssertTrue(ids.contains(f.gitID))
    }

    @MainActor
    func testKeyboardFlowSelectsAppThenSheetAndBackspaceUnwinds() throws {
        let f = try makeFixture()
        defer { f.teardown() }
        XCTAssertTrue(HostedWindow.waitUntil { f.panel.firstResponder is NSText })

        send(f, keyCode: down)
        XCTAssertEqual(f.model.filter.focus, .list)
        XCTAssertEqual(f.model.highlightedAppID, f.vimID)
        for _ in 0..<20 where f.model.highlightedAppID != f.gitID { send(f, keyCode: down) }
        XCTAssertEqual(f.model.highlightedAppID, f.gitID)
        send(f, keyCode: enter)
        XCTAssertEqual(f.model.filter.chips, [.app(f.gitID)])
        XCTAssertEqual(f.model.filter.focus, .searchField)
        let sheets = try XCTUnwrap(f.store.application(id: f.gitID)).sheets
        XCTAssertGreaterThanOrEqual(sheets.count, 2)
        XCTAssertEqual(f.model.browsedSheetID, sheets.first?.id, "Defaults to the first Sheet.")

        send(f, keyCode: down)
        send(f, keyCode: right)
        XCTAssertEqual(f.model.browsedSheetID, sheets[1].id)
        XCTAssertEqual(f.model.filter.chips, [.app(f.gitID)], "Browsing a tab must not add a chip.")
        send(f, keyCode: enter)
        XCTAssertEqual(f.model.filter.chips, [.app(f.gitID), .sheet(sheets[1].id)])

        send(f, keyCode: backspace)
        XCTAssertEqual(f.model.filter.chips, [.app(f.gitID)])
        send(f, keyCode: backspace)
        XCTAssertEqual(f.model.filter.chips, [])
        XCTAssertEqual(f.closed.count, 0)
    }

    @MainActor
    func testTypingFiltersAppsAndEscClearsTextBeforeClosing() throws {
        let f = try makeFixture()
        defer { f.teardown() }
        XCTAssertTrue(HostedWindow.waitUntil { f.panel.firstResponder is NSText })

        send(f, keyCode: 5, characters: "g")
        XCTAssertTrue(HostedWindow.waitUntil { f.model.filter.pendingText == "g" })
        XCTAssertEqual(f.model.visibleApplications.map(\.id), [f.gitID])

        send(f, keyCode: esc)
        XCTAssertEqual(f.model.filter.pendingText, "")
        XCTAssertEqual(f.closed.count, 0, "Esc with pending text only clears it.")
        send(f, keyCode: esc)
        XCTAssertEqual(f.closed.count, 1)
    }

    @MainActor
    func testResigningKeyClosesPanel() throws {
        let f = try makeFixture()
        defer { f.teardown() }
        f.panel.resignKey()
        XCTAssertEqual(f.closed.count, 1)
    }
}

/// 關鍵字 chip 與全域階層搜尋結果的鍵盤流程。
final class MenuPanelSearchKeyboardTests: XCTestCase {
    private var dir: URL!
    private var panel: MenuPanel!
    private var model: MenuPanelModel!
    private var store: ShortcutStore!
    private var defaults: UserDefaults!
    private var suite = ""
    private var copied: [String] = []
    private let down: UInt16 = 125, up: UInt16 = 126, left: UInt16 = 123, enter: UInt16 = 36
    private let esc: UInt16 = 53, backspace: UInt16 = 51

    @MainActor
    private func setUpPanel() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-panel-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let git = try store.addApplication(name: "Git", bundleIdentifier: "com.example.git", symbolName: "terminal")
        let vim = try store.addApplication(name: "Vim", bundleIdentifier: "com.example.vim", symbolName: "terminal")
        let gitSheet = try store.createSheet(kind: .keyValue, name: "常用指令", applicationID: git)
        let vimSheet = try store.createSheet(kind: .keyValue, name: "Motions", applicationID: vim)
        try store.saveKeyValueEntry(
            KeyValueEntry(id: "e1", key: "worktree add", value: "git worktree add ../x", tags: ["branch"]),
            cheatsheetID: gitSheet, applicationID: git)
        try store.saveKeyValueEntry(
            KeyValueEntry(id: "v1", key: "yy", value: "yank worktree line"),
            cheatsheetID: vimSheet, applicationID: vim)
        suite = "DashCues.SelfTest.\(UUID())"
        defaults = UserDefaults(suiteName: suite)!
        model = MenuPanelModel(store: store, onClose: {})
        panel = MenuPanel.make(
            model: model,
            rootView: MenuPanelView(
                store: store, pinnedWindowManager: PinnedMapWindowManager(), model: model,
                contentNavigation: SharedContentNavigation(defaults: defaults),
                clipboardWriter: { [unowned self] in copied.append($0); return true }
            ),
            size: NSSize(width: 900, height: 600)
        )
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
        defaults.removePersistentDomain(forName: suite)
        try? FileManager.default.removeItem(at: dir)
    }

    @MainActor
    private func send(_ keyCode: UInt16, characters: String = "", modifiers: NSEvent.ModifierFlags = []) {
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: modifiers,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber, context: nil,
            characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: keyCode
        ) else { return }
        NSApp.postEvent(event, atStart: false)
        HostedWindow.drain()
    }

    @MainActor
    private func typeAndCommit(_ text: String) {
        model.setPendingText(text)
        send(enter)
    }

    @MainActor
    func testEnterCommitsKeywordChipsAndGlobalSearchSpansApps() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        typeAndCommit("worktree")
        XCTAssertEqual(model.filter.chips, [.keyword("worktree")])
        XCTAssertEqual(model.filter.pendingText, "")
        XCTAssertTrue(model.isSearching)
        XCTAssertEqual(model.searchResults.items.map(\.itemID).sorted(), ["e1", "v1"])
        typeAndCommit("yank")
        XCTAssertEqual(model.filter.chips, [.keyword("worktree"), .keyword("yank")])
        XCTAssertEqual(model.searchResults.items.map(\.itemID), ["v1"])
    }

    @MainActor
    func testEnterWithEmptyTextDoesNothing() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        send(enter)
        XCTAssertEqual(model.filter.chips, [])
    }

    @MainActor
    func testArrowKeysNavigateResultsAndEnterTogglesPreview() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        typeAndCommit("worktree")
        send(down)
        XCTAssertEqual(model.filter.focus, .list)
        let first = model.searchResults.items[0].id
        XCTAssertEqual(model.resultCursor.itemID, first)
        send(down)
        XCTAssertEqual(model.resultCursor.itemID, model.searchResults.items[1].id)
        send(down)
        XCTAssertEqual(model.resultCursor.itemID, model.searchResults.items[1].id, "Stops at the last result.")
        send(up)
        send(up)
        XCTAssertEqual(model.filter.focus, .searchField, "Up from the first result returns to the search field.")

        send(down)
        send(enter)
        XCTAssertTrue(model.resultCursor.expanded)
        send(esc)
        XCTAssertFalse(model.resultCursor.expanded, "Esc closes the preview before anything else.")
        send(enter)
        send(enter)
        XCTAssertFalse(model.resultCursor.expanded, "Enter toggles the preview.")
    }

    @MainActor
    func testCommandCCopiesFocusedFieldAndLeftRightSwitchesField() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        typeAndCommit("yank")
        send(8, characters: "c", modifiers: .command)
        XCTAssertEqual(copied, [], "⌘C in the search field is not intercepted.")
        send(down)
        send(8, characters: "c", modifiers: .command)
        XCTAssertEqual(copied, ["yank worktree line"], "Defaults to the Value.")
        send(left)
        send(8, characters: "c", modifiers: .command)
        XCTAssertEqual(copied.last, "yy")
    }

    @MainActor
    func testBackspaceRemovesKeywordChipAndReturnsToBrowsing() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        typeAndCommit("worktree")
        send(backspace)
        XCTAssertEqual(model.filter.chips, [])
        XCTAssertFalse(model.isSearching)
    }

    @MainActor
    func testKeywordNarrowsWithinAppChipScope() throws {
        try setUpPanel()
        defer { tearDownPanel() }
        let vim = try XCTUnwrap(store.applications.first { $0.name == "Vim" })
        model.selectApp(vim.id)
        typeAndCommit("worktree")
        XCTAssertEqual(model.searchResults.items.map(\.itemID), ["v1"])
    }
}
