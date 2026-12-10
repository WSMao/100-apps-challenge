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
