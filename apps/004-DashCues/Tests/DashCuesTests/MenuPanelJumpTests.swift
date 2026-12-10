import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// 從搜尋結果跳到主視窗中的該筆資料(⌘Enter / 跳轉按鈕),含主視窗實際消化跳轉請求。
final class MenuPanelJumpTests: XCTestCase {
    private struct World {
        let store: ShortcutStore
        let dir: URL
        let appA: String
        let appB: String
        let kvB: String
        let keysB: String
    }

    @MainActor
    private func makeWorld() throws -> World {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-jump-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let appA = try store.addApplication(name: "Alpha", bundleIdentifier: "com.example.alpha", symbolName: "terminal")
        let appB = try store.addApplication(name: "Beta", bundleIdentifier: "com.example.beta", symbolName: "terminal")
        let kvB = try store.createSheet(kind: .keyValue, name: "Cmds", applicationID: appB)
        try store.saveKeyValueEntry(KeyValueEntry(id: "kv1", key: "zebra", value: "stripes"), cheatsheetID: kvB, applicationID: appB)
        let keysB = try store.createSheet(kind: .shortcuts, name: "Keys", applicationID: appB)
        try store.saveShortcut(ShortcutItem(id: "sc1", title: "Zoom zebra", keys: ["⌘", "Z"]), applicationID: appB, sheetID: keysB)
        return World(store: store, dir: dir, appA: appA, appB: appB, kvB: kvB, keysB: keysB)
    }

    @MainActor
    private func defaults() -> (UserDefaults, String) {
        let suite = "DashCues.SelfTest.\(UUID())"
        return (UserDefaults(suiteName: suite)!, suite)
    }

    @MainActor
    private func resultItem(_ w: World, id: String) throws -> PanelResultItem {
        let apps = w.store.pinnedApplications + w.store.otherApplications
        let results = PanelResultGenerator.results(chips: [.keyword("zebra")], applications: apps)
        return try XCTUnwrap(results.items.first { $0.itemID == id })
    }

    @MainActor
    func testRequestJumpToKeyValueItemOpensAppSheetAndEntry() throws {
        let w = try makeWorld(); defer { try? FileManager.default.removeItem(at: w.dir) }
        let (d, suite) = defaults(); defer { d.removePersistentDomain(forName: suite) }
        let nav = SharedContentNavigation(defaults: d)
        XCTAssertTrue(nav.requestJump(to: try resultItem(w, id: "kv1"), store: w.store))
        XCTAssertEqual(nav.pendingOpen?.applicationID, w.appB)
        XCTAssertEqual(nav.pendingJump, KeyValueJump(applicationID: w.appB, cheatsheetID: w.kvB, entryID: "kv1"))
        XCTAssertEqual(nav.lastSelectedCheatsheetIDs[w.appB], w.kvB)
        XCTAssertEqual(nav.selectedContentType, .keyValue)
    }

    @MainActor
    func testRequestJumpToShortcutItemOpensAppSheetAndShortcut() throws {
        let w = try makeWorld(); defer { try? FileManager.default.removeItem(at: w.dir) }
        let (d, suite) = defaults(); defer { d.removePersistentDomain(forName: suite) }
        let nav = SharedContentNavigation(defaults: d)
        XCTAssertTrue(nav.requestJump(to: try resultItem(w, id: "sc1"), store: w.store))
        XCTAssertEqual(nav.pendingOpen?.applicationID, w.appB)
        XCTAssertEqual(nav.pendingShortcutJump, ShortcutJump(applicationID: w.appB, sheetID: w.keysB, shortcutID: "sc1"))
        XCTAssertEqual(nav.lastSelectedCheatsheetIDs[w.appB], w.keysB)
        XCTAssertEqual(nav.selectedContentType, .shortcuts)
    }

    @MainActor
    func testRequestJumpToDeletedItemFails() throws {
        let w = try makeWorld(); defer { try? FileManager.default.removeItem(at: w.dir) }
        let (d, suite) = defaults(); defer { d.removePersistentDomain(forName: suite) }
        let nav = SharedContentNavigation(defaults: d)
        let item = try resultItem(w, id: "kv1")
        try w.store.deleteApplication(id: w.appB)
        XCTAssertFalse(nav.requestJump(to: item, store: w.store))
        XCTAssertNil(nav.pendingOpen)
    }

    // MARK: Panel

    private final class Recorder { var closed = 0; var jumped: [PanelResultItem] = [] }

    @MainActor
    private func makePanel(_ w: World, rec: Recorder) -> (MenuPanel, MenuPanelModel) {
        let model = MenuPanelModel(store: w.store, onJumpToEntry: { rec.jumped.append($0) }, onClose: { rec.closed += 1 })
        let panel = MenuPanel.make(model: model, rootView: MenuPanelView(store: w.store, model: model),
                                   size: NSSize(width: 700, height: 500))
        panel.makeKeyAndOrderFront(nil)
        XCTAssertTrue(HostedWindow.waitUntil { panel.firstResponder is NSText })
        return (panel, model)
    }

    @MainActor
    private func cmdEnter(_ panel: NSWindow) -> Bool {
        let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: .command,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber, context: nil,
            characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: PanelKey.returnKey
        )!
        return panel.performKeyEquivalent(with: event)
    }

    @MainActor
    private func teardown(_ panel: MenuPanel) {
        panel.makeFirstResponder(nil)
        panel.contentViewController = nil
        panel.orderOut(nil)
        panel.close()
        HostedWindow.drain()
    }

    @MainActor
    func testCommandEnterJumpsFocusedResultAndClosesPanel() throws {
        let w = try makeWorld(); defer { try? FileManager.default.removeItem(at: w.dir) }
        let rec = Recorder()
        let (panel, model) = makePanel(w, rec: rec)
        defer { teardown(panel) }
        model.commitKeyword("zebra")
        XCTAssertFalse(cmdEnter(panel), "No result focused (cursor in the search field): not consumed.")
        XCTAssertEqual(rec.jumped.count, 0)
        XCTAssertTrue(model.handle(keyCode: PanelKey.downArrow))
        let focused = try XCTUnwrap(model.resultCursor.itemID)
        XCTAssertTrue(cmdEnter(panel))
        XCTAssertEqual(rec.jumped.map(\.id), [focused])
        XCTAssertEqual(rec.closed, 1, "The panel closes after jumping.")
    }

    @MainActor
    func testJumpButtonPathClosesAndJumps() throws {
        let w = try makeWorld(); defer { try? FileManager.default.removeItem(at: w.dir) }
        let rec = Recorder()
        let (panel, model) = makePanel(w, rec: rec)
        defer { teardown(panel) }
        model.commitKeyword("zebra")
        let item = try XCTUnwrap(model.searchResults.items.first)
        model.jump(to: item)
        XCTAssertEqual(rec.jumped, [item])
        XCTAssertEqual(rec.closed, 1)
    }

    // MARK: Main window consumes the request

    @MainActor
    private func hostDashboard(_ w: World, nav: SharedContentNavigation) -> HostedWindow {
        let dashboard = DashboardView(
            store: w.store, contentNavigation: nav, editSession: KeyValueEditSession(store: w.store),
            onHotKeyChanged: { _ in }, clipboardWriter: { _ in true }
        )
        return HostedWindow(rootView: dashboard)
    }

    @MainActor
    func testMainWindowConsumesShortcutJumpToAnotherApp() throws {
        let w = try makeWorld(); defer { try? FileManager.default.removeItem(at: w.dir) }
        let (d, suite) = defaults(); defer { d.removePersistentDomain(forName: suite) }
        let nav = SharedContentNavigation(defaults: d)
        let hosted = hostDashboard(w, nav: nav); defer { hosted.teardown() }
        XCTAssertTrue(hosted.waitUntilDashboardReady())
        let initial = w.store.applications.first?.id
        let target = w.store.applications.first { $0.id != initial }!.id
        XCTAssertNotEqual(target, initial)
        let sheets = try XCTUnwrap(w.store.application(id: target)).sheets
        let sheet = try XCTUnwrap(sheets.first { $0.kind == .shortcuts })
        try w.store.saveShortcut(ShortcutItem(id: "jump-me", title: "Jump me", keys: ["⌘", "J"]), applicationID: target, sheetID: sheet.id)
        nav.requestShortcutJump(applicationID: target, sheetID: sheet.id, shortcutID: "jump-me")
        XCTAssertTrue(HostedWindow.waitUntil { nav.pendingShortcutJump == nil },
                      "The main window must switch to the App and consume the shortcut jump.")
    }

    @MainActor
    func testMainWindowConsumesKeyValueJumpToAnotherApp() throws {
        let w = try makeWorld(); defer { try? FileManager.default.removeItem(at: w.dir) }
        let (d, suite) = defaults(); defer { d.removePersistentDomain(forName: suite) }
        let nav = SharedContentNavigation(defaults: d)
        let hosted = hostDashboard(w, nav: nav); defer { hosted.teardown() }
        XCTAssertTrue(hosted.waitUntilDashboardReady())
        XCTAssertTrue(nav.requestJump(to: try resultItem(w, id: "kv1"), store: w.store))
        XCTAssertTrue(HostedWindow.waitUntil { nav.pendingJump == nil && nav.pendingOpen == nil })
    }
}
