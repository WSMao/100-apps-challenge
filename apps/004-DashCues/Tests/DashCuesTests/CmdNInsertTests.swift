import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// Cmd+N / toolbar "add" inserts below the selection (or at the end) for Key-Value and shortcut sheets.
final class CmdNInsertTests: XCTestCase {
    @MainActor
    private func makeStore() throws -> (ShortcutStore, URL) {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-cmdn-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return (try ShortcutStore(storageURL: directory.appendingPathComponent("shortcuts.json")), directory)
    }

    private func cmdN() -> NSEvent {
        NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: .command,
            timestamp: 0, windowNumber: 0, context: nil,
            characters: "n", charactersIgnoringModifiers: "n", isARepeat: false, keyCode: 45
        )!
    }

    // MARK: InsertionPoint

    func testInsertionAnchorIsLowestSelectedRowOrNilWhenNothingSelected() {
        let ordered = ["a", "b", "c", "d"]
        XCTAssertEqual(InsertionPoint.anchorID(selected: ["b", "c"], orderedIDs: ordered), "c")
        XCTAssertEqual(InsertionPoint.anchorID(selected: ["a"], orderedIDs: ordered), "a")
        XCTAssertNil(InsertionPoint.anchorID(selected: [], orderedIDs: ordered))
        XCTAssertNil(InsertionPoint.anchorID(selected: ["gone"], orderedIDs: ordered))
    }

    // MARK: EditSession (Key-Value)

    @MainActor
    func testEditSessionInsertsNewEntryBelowAnchorOrAtEnd() throws {
        let (store, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "A", bundleIdentifier: "com.example.a", symbolName: "app")
        let sheetID = try store.createSheet(kind: .keyValue, name: "KV", applicationID: appID)
        for id in ["a", "b", "c"] {
            try store.saveKeyValueEntry(KeyValueEntry(id: id, key: id, value: id), cheatsheetID: sheetID, applicationID: appID)
        }
        func ids() -> [String] {
            store.application(id: appID)?.keyValueCheatsheets.first { $0.id == sheetID }?.entries.map(\.id) ?? []
        }
        let session = KeyValueEditSession(store: store)

        let middle = try XCTUnwrap(session.beginNew(cheatsheetID: sheetID, applicationID: appID, insertingAfter: "a"))
        XCTAssertEqual(session.insertionAnchorID, "a")
        XCTAssertEqual(session.focusColumn, .key)
        session.draftKey = "new1"
        XCTAssertTrue(session.save())
        XCTAssertEqual(ids(), ["a", middle, "b", "c"])
        XCTAssertNil(session.insertionAnchorID)

        let last = try XCTUnwrap(session.beginNew(cheatsheetID: sheetID, applicationID: appID))
        session.draftKey = "new2"
        XCTAssertTrue(session.save())
        XCTAssertEqual(ids(), ["a", middle, "b", "c", last])

        let afterC = try XCTUnwrap(session.beginNew(cheatsheetID: sheetID, applicationID: appID, insertingAfter: "c"))
        session.draftKey = "new3"
        XCTAssertTrue(session.save())
        XCTAssertEqual(ids(), ["a", middle, "b", "c", afterC, last])
    }

    // MARK: Shortcut list model

    @MainActor
    func testShortcutAddNewInsertsBelowSelectionOrAtEnd() throws {
        let (store, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "S", bundleIdentifier: "com.example.s", symbolName: "app")
        let sheetID = try XCTUnwrap(store.application(id: appID)?.sheets.first { $0.kind == .shortcuts }?.id)
        for id in ["s1", "s2", "s3"] {
            try store.saveShortcut(ShortcutItem(id: id, title: id, keys: ["⌘", "K"], tags: []), applicationID: appID, sheetID: sheetID)
        }
        let model = ShortcutListModel(store: store, applicationID: appID, sheetID: sheetID)
        func titles() -> [String] { store.application(id: appID)?.sheetShortcuts(id: sheetID).map(\.title) ?? [] }

        model.click("s1", field: nil, modifiers: [])
        model.addNew()
        XCTAssertEqual(model.rows.map(\.title), ["s1", "", "s2", "s3"], "Pending row shows below the selection.")
        model.workingItem?.title = "mid"
        model.finishEditing()
        XCTAssertEqual(titles(), ["s1", "mid", "s2", "s3"])

        let fresh = ShortcutListModel(store: store, applicationID: appID, sheetID: sheetID)
        fresh.addNew()
        XCTAssertEqual(fresh.rows.map(\.title).last, "")
        fresh.workingItem?.title = "end"
        fresh.finishEditing()
        XCTAssertEqual(titles(), ["s1", "mid", "s2", "s3", "end"])
    }

    @MainActor
    func testShortcutModelCmdNOnlyWhenRowsExistAndNotEditing() throws {
        let (store, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "S", bundleIdentifier: "com.example.s", symbolName: "app")
        let sheetID = try XCTUnwrap(store.application(id: appID)?.sheets.first { $0.kind == .shortcuts }?.id)
        let model = ShortcutListModel(store: store, applicationID: appID, sheetID: sheetID)

        XCTAssertTrue(model.consumes(keyDown: cmdN()), "An existing but empty sheet accepts Cmd+N.")
        let emptyPendingID = try XCTUnwrap(model.pendingItem?.id)
        XCTAssertEqual(model.rows.map(\.id), [emptyPendingID])
        model.finishEditing()
        XCTAssertNil(model.pendingItem)

        let missing = ShortcutListModel(store: store, applicationID: "no-such-app", sheetID: nil)
        XCTAssertFalse(missing.consumes(keyDown: cmdN()), "No application/sheet at all ignores Cmd+N.")
        XCTAssertNil(missing.pendingItem)

        try store.saveShortcut(ShortcutItem(id: "s1", title: "one", keys: ["⌘", "K"], tags: []), applicationID: appID, sheetID: sheetID)
        model.click("s1", field: nil, modifiers: [])
        XCTAssertTrue(model.consumes(keyDown: cmdN()))
        let pendingID = try XCTUnwrap(model.pendingItem?.id)
        XCTAssertEqual(model.rows.map(\.id), ["s1", pendingID])

        // While a row is being edited, Cmd+N is not an add trigger.
        _ = model.consumes(keyDown: cmdN())
        XCTAssertEqual(model.pendingItem?.id, pendingID)
    }

    // MARK: Table navigation (Key-Value)

    @MainActor
    func testTableNavCmdNTriggersAddForMainWindowIncludingEmptySheet() throws {
        let (store, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "K", bundleIdentifier: "com.example.k", symbolName: "app")
        let sheetID = try store.createSheet(kind: .keyValue, name: "KV", applicationID: appID)
        let session = KeyValueEditSession(store: store)
        let nav = TableKeyboardNavigation(store: store, applicationID: appID, editSession: session, clipboardWriter: { _ in true })
        nav.selectSheet(id: sheetID)
        var calls = 0
        nav.onAddRequested = { calls += 1; return true }

        XCTAssertTrue(nav.consumes(keyDown: cmdN()), "An existing but empty sheet accepts Cmd+N.")
        XCTAssertEqual(calls, 1)

        let noSheetNav = TableKeyboardNavigation(store: store, applicationID: "no-such-app", editSession: session, clipboardWriter: { _ in true })
        var noSheetCalls = 0
        noSheetNav.onAddRequested = { noSheetCalls += 1; return true }
        XCTAssertFalse(noSheetNav.consumes(keyDown: cmdN()), "No sheet at all ignores Cmd+N.")
        XCTAssertEqual(noSheetCalls, 0)
        calls = 0

        try store.saveKeyValueEntry(KeyValueEntry(id: "a", key: "a", value: "a"), cheatsheetID: sheetID, applicationID: appID)
        XCTAssertTrue(nav.consumes(keyDown: cmdN()))
        XCTAssertEqual(calls, 1)

        nav.isPinnedWindow = true
        XCTAssertFalse(nav.consumes(keyDown: cmdN()), "Pinned window ignores Cmd+N.")
        XCTAssertEqual(calls, 1)
        nav.isPinnedWindow = false

        session.beginNew(cheatsheetID: sheetID, applicationID: appID)
        XCTAssertFalse(nav.consumes(keyDown: cmdN()), "No Cmd+N while an inline edit is active.")
        XCTAssertEqual(calls, 1)
    }

    // MARK: Hosted window

    @MainActor
    func testHostedDashboardCmdNInsertsBelowSelectedKeyValueRow() throws {
        let (store, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let suite = "DashCues.CmdN.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let contentNav = SharedContentNavigation(defaults: defaults)
        let editSession = KeyValueEditSession(store: store)

        let appID = try store.addApplication(name: "CmdN", bundleIdentifier: "com.example.cmdn", symbolName: "terminal")
        try store.setPinned(true, applicationID: appID)
        let kv = try store.createSheet(kind: .keyValue, name: "Cmds", applicationID: appID)
        for id in ["e1", "e2", "e3"] {
            try store.saveKeyValueEntry(KeyValueEntry(id: id, key: id, value: id), cheatsheetID: kv, applicationID: appID)
        }
        contentNav.selectSheet(try XCTUnwrap(store.application(id: appID)?.sheets.first { $0.id == kv }), for: appID)

        let dashboard = DashboardView(
            store: store, contentNavigation: contentNav, editSession: editSession,
            onHotKeyChanged: { _ in }, clipboardWriter: { _ in true }
        )
        let hosted = HostedWindow(rootView: dashboard)
        defer { hosted.teardown() }
        let window = hosted.window
        XCTAssertTrue(hosted.waitUntilDashboardReady(), "Dashboard must install its key monitor and focus the sidebar.")

        // Populated sheet: select first row via keyboard, then Cmd+N inserts below it.
        // Each step waits for the UI state it produces instead of sleeping a fixed time.
        hosted.sendKeyDown(keyCode: 124) // sidebar -> tabs
        XCTAssertTrue(HostedWindow.waitUntil { Self.hasIdentifier("dashboard.tab-focused", in: window.contentView) })
        hosted.sendKeyDown(keyCode: 125) // tabs -> first row
        XCTAssertTrue(HostedWindow.waitUntil { Self.hasIdentifier("key-value.cell-focused", in: window.contentView) })
        hosted.sendKeyDown(keyCode: 45, characters: "n", modifiers: .command)
        XCTAssertTrue(HostedWindow.waitUntil { editSession.isEditing })
        XCTAssertTrue(editSession.isEditing)
        XCTAssertTrue(editSession.isNewEntry)
        XCTAssertEqual(editSession.insertionAnchorID, "e1")
        XCTAssertEqual(editSession.focusColumn, .key)
        editSession.draftKey = "fresh"
        XCTAssertTrue(editSession.save())
        let keys = store.application(id: appID)?.keyValueCheatsheets.first { $0.id == kv }?.entries.map(\.key)
        XCTAssertEqual(keys, ["e1", "fresh", "e2", "e3"])
    }

    /// Regression: switching directly from one Key-Value sheet to another rebuilds the view (`.id(sheetID)`);
    /// the old view's `onDisappear` used to clear the Cmd+N callback the new view had just installed.
    @MainActor
    func testHostedDashboardCmdNWorksAfterSwitchingBetweenKeyValueSheets() throws {
        let (store, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let suite = "DashCues.CmdN.Switch.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let contentNav = SharedContentNavigation(defaults: defaults)
        let editSession = KeyValueEditSession(store: store)

        let appID = try store.addApplication(name: "Switch", bundleIdentifier: "com.example.switch", symbolName: "terminal")
        try store.setPinned(true, applicationID: appID)
        let first = try store.createSheet(kind: .keyValue, name: "First", applicationID: appID)
        let second = try store.createSheet(kind: .keyValue, name: "Second", applicationID: appID)
        func sheet(_ id: String) throws -> AppSheet {
            try XCTUnwrap(store.application(id: appID)?.sheets.first { $0.id == id })
        }
        contentNav.selectSheet(try sheet(first), for: appID)

        let dashboard = DashboardView(
            store: store, contentNavigation: contentNav, editSession: editSession,
            onHotKeyChanged: { _ in }, clipboardWriter: { _ in true }
        )
        let hosted = HostedWindow(rootView: dashboard)
        defer { hosted.teardown() }
        XCTAssertTrue(hosted.waitUntilDashboardReady())

        for target in [second, first, second] {
            contentNav.selectSheet(try sheet(target), for: appID)
            HostedWindow.drain(0.3)
            hosted.sendKeyDown(keyCode: 45, characters: "n", modifiers: .command)
            XCTAssertTrue(HostedWindow.waitUntil(timeout: 2) { editSession.isEditing },
                          "Cmd+N must start an add after switching to a Key-Value sheet.")
            editSession.cancel()
            HostedWindow.drain(0.2)
        }
    }

    @MainActor
    static func hasIdentifier(_ identifier: String, in root: NSView?) -> Bool {
        guard let root else { return false }
        if root.accessibilityIdentifier() == identifier { return true }
        return root.subviews.contains { hasIdentifier(identifier, in: $0) }
    }
}
