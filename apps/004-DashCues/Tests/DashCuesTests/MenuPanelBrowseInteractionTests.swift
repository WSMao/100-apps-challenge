import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// 瀏覽模式(App / Sheet chip、無關鍵字)的 ⌘C、滑鼠點選與 Enter 展開預覽;搜尋結果列的滑鼠點選。
final class MenuPanelBrowseInteractionTests: XCTestCase {
    private final class Recorder {
        var copied: [String] = []
        var closed = 0
        var jumped: [PanelResultItem] = []
    }

    private struct Fixture {
        let panel: MenuPanel
        let model: MenuPanelModel
        let store: ShortcutStore
        let appID: String
        let kvID: String
        let keysID: String
        let rec: Recorder
        let dir: URL
        @MainActor func teardown() {
            panel.makeFirstResponder(nil)
            panel.contentViewController = nil
            panel.orderOut(nil)
            panel.close()
            HostedWindow.drain()
            try? FileManager.default.removeItem(at: dir)
        }
    }

    @MainActor
    private func makeFixture() throws -> Fixture {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-browse-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let appID = try store.addApplication(name: "Git", bundleIdentifier: "com.example.git", symbolName: "terminal")
        let kvID = try store.createSheet(kind: .keyValue, name: "常用指令", applicationID: appID)
        try store.saveKeyValueEntry(KeyValueEntry(id: "e1", key: "status", value: "git status -sb"),
                                    cheatsheetID: kvID, applicationID: appID)
        try store.saveKeyValueEntry(KeyValueEntry(id: "e2", key: "worktree", value: "git worktree add"),
                                    cheatsheetID: kvID, applicationID: appID)
        let keysID = try store.createSheet(kind: .shortcuts, name: "按鍵表", applicationID: appID)
        try store.saveShortcut(ShortcutItem(id: "s1", title: "Commit", keys: ["⌘", "K"], notes: "commit staged"),
                               applicationID: appID, sheetID: keysID)
        try store.saveShortcut(ShortcutItem(id: "s2", title: "Push", keys: ["⌘", "P"]),
                               applicationID: appID, sheetID: keysID)
        let rec = Recorder()
        let model = MenuPanelModel(
            store: store,
            onJumpToEntry: { rec.jumped.append($0) },
            clipboardWriter: { rec.copied.append($0); return true },
            onClose: { rec.closed += 1 }
        )
        let panel = MenuPanel.make(model: model, rootView: MenuPanelView(store: store, model: model),
                                   size: NSSize(width: 400, height: 600))
        panel.makeKeyAndOrderFront(nil)
        XCTAssertTrue(HostedWindow.waitUntil { panel.firstResponder is NSText })
        return Fixture(panel: panel, model: model, store: store, appID: appID, kvID: kvID, keysID: keysID, rec: rec, dir: dir)
    }

    @MainActor
    private func key(_ f: Fixture, _ keyCode: UInt16, characters: String = "") {
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: f.panel.windowNumber, context: nil,
            characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: keyCode
        ) else { return }
        NSApp.postEvent(event, atStart: false)
        HostedWindow.drain()
    }

    @MainActor
    private func cmdC(_ f: Fixture) -> Bool {
        let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: .command,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: f.panel.windowNumber, context: nil,
            characters: "c", charactersIgnoringModifiers: "c", isARepeat: false, keyCode: 8
        )!
        return f.panel.performKeyEquivalent(with: event)
    }

    @MainActor
    func testCommandCCopiesFocusedFieldInBrowsedKeyValueSheet() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.model.selectApp(f.appID)
        f.model.confirmSheet(f.kvID)
        XCTAssertTrue(HostedWindow.waitUntil { f.model.content.itemCount == 2 })
        XCTAssertFalse(cmdC(f), "Nothing selected yet: ⌘C is not consumed.")
        key(f, PanelKey.downArrow)
        XCTAssertTrue(cmdC(f))
        XCTAssertEqual(f.rec.copied, ["git status -sb"], "Defaults to the Value.")
        key(f, PanelKey.leftArrow)
        XCTAssertTrue(cmdC(f))
        XCTAssertEqual(f.rec.copied.last, "status")
        XCTAssertEqual(f.model.copyFeedback, "已複製 Key")
    }

    @MainActor
    func testCommandCCopiesShortcutKeysAndTitleInBrowsedShortcutSheet() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.model.selectApp(f.appID)
        f.model.confirmSheet(f.keysID)
        XCTAssertTrue(HostedWindow.waitUntil { f.model.content.itemCount == 2 })
        key(f, PanelKey.downArrow)
        XCTAssertTrue(cmdC(f))
        XCTAssertEqual(f.rec.copied, ["⌘K"])
        f.model.clickContentCell(index: 1, field: 0)
        XCTAssertTrue(cmdC(f))
        XCTAssertEqual(f.rec.copied.last, "Push")
    }

    @MainActor
    func testClickingCellsSelectsThenTogglesPreviewAndSetsField() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.model.selectApp(f.appID)
        f.model.confirmSheet(f.kvID)
        XCTAssertTrue(HostedWindow.waitUntil { f.model.content.itemCount == 2 })
        f.model.clickContentCell(index: 1, field: 0)
        XCTAssertEqual(f.model.filter.focus, .list)
        XCTAssertEqual(f.model.content.selectedIndex, 1)
        XCTAssertEqual(f.model.content.fieldIndex, 0)
        XCTAssertNil(f.model.content.expandedIndex, "First click only selects.")
        f.model.clickContentCell(index: 1, field: 1)
        XCTAssertEqual(f.model.content.expandedIndex, 1, "Clicking the selected cell expands it.")
        XCTAssertEqual(f.model.content.fieldIndex, 1)
        f.model.clickContentCell(index: 1, field: 1)
        XCTAssertNil(f.model.content.expandedIndex)
        f.model.clickContentCell(index: 0, field: 1)
        XCTAssertEqual(f.model.content.selectedIndex, 0)
        XCTAssertNil(f.model.content.expandedIndex)
    }

    @MainActor
    func testClickingWhileOnlyBrowsingTabsConfirmsTheSheet() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.model.selectApp(f.appID)
        f.model.browseSheet(f.kvID)
        XCTAssertTrue(HostedWindow.waitUntil { f.model.content.itemCount == 2 })
        f.model.clickContentCell(index: 0, field: 1)
        XCTAssertEqual(f.model.filter.sheetID, f.kvID)
        XCTAssertEqual(f.model.content.selectedIndex, 0)
    }

    @MainActor
    func testEnterExpandsShortcutCellPreview() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.model.selectApp(f.appID)
        f.model.confirmSheet(f.keysID)
        XCTAssertTrue(HostedWindow.waitUntil { f.model.content.itemCount == 2 })
        key(f, PanelKey.downArrow)
        XCTAssertNil(f.model.content.expandedIndex)
        key(f, PanelKey.returnKey)
        XCTAssertEqual(f.model.content.expandedIndex, 0, "Enter on a Shortcut cell opens its preview.")
        key(f, PanelKey.returnKey)
        XCTAssertNil(f.model.content.expandedIndex)
    }

    @MainActor
    func testClickingSearchResultRowsSelectsFieldThenTogglesPreview() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.model.commitKeyword("git")
        let items = f.model.searchResults.items
        XCTAssertGreaterThanOrEqual(items.count, 2)
        f.model.clickResult(itemID: items[1].id, field: 0)
        XCTAssertEqual(f.model.filter.focus, .list)
        XCTAssertEqual(f.model.resultCursor.itemID, items[1].id)
        XCTAssertEqual(f.model.resultCursor.fieldIndex, 0)
        XCTAssertFalse(f.model.resultCursor.expanded)
        XCTAssertTrue(cmdC(f))
        XCTAssertEqual(f.rec.copied.last, items[1].fields[0].text)
        f.model.clickResult(itemID: items[1].id, field: 1)
        XCTAssertTrue(f.model.resultCursor.expanded, "Clicking the selected row toggles its preview.")
        f.model.clickResult(itemID: items[1].id, field: nil)
        XCTAssertFalse(f.model.resultCursor.expanded)
        XCTAssertEqual(f.model.resultCursor.fieldIndex, 1, "A click outside the fields keeps the focused field.")
    }
}
