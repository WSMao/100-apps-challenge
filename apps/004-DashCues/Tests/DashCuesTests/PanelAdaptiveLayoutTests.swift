import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// 面板內容區:真實 MenuPanel 中的多欄網格導覽、Key-Value 並排/展開、尺寸改變時即時更新。
final class PanelAdaptiveLayoutTests: XCTestCase {
    private struct Fixture {
        let panel: MenuPanel
        let model: MenuPanelModel
        let store: ShortcutStore
        let appID: String
        let shortcutSheetID: String
        let keyValueSheetID: String
        let defaults: UserDefaults
        let suite: String
        let dir: URL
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

    @MainActor
    private func makeFixture(width: CGFloat, shortcutCount: Int = 7) throws -> Fixture {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-layout-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let appID = try store.addApplication(name: "Git", bundleIdentifier: "com.example.git", symbolName: "terminal")
        let kvID = try store.createSheet(kind: .keyValue, name: "常用指令", applicationID: appID)
        let shortcutSheetID = try XCTUnwrap(store.application(id: appID)?.sheets.first { $0.kind == .shortcuts }?.id)
        for i in 0..<shortcutCount {
            try store.saveShortcut(ShortcutItem(title: "Shortcut \(i)", keys: ["⌘", "\(i)"]),
                                   applicationID: appID, sheetID: shortcutSheetID)
        }
        for i in 0..<3 {
            try store.saveKeyValueEntry(KeyValueEntry(key: "key\(i)", value: "value\(i)\nsecond line"),
                                        cheatsheetID: kvID, applicationID: appID)
        }
        let suite = "DashCues.SelfTest.\(UUID())"
        let defaults = UserDefaults(suiteName: suite)!
        let model = MenuPanelModel(store: store, onClose: {})
        let panel = MenuPanel.make(
            model: model,
            rootView: MenuPanelView(
                store: store, pinnedWindowManager: PinnedMapWindowManager(), model: model,
                contentNavigation: SharedContentNavigation(defaults: defaults), clipboardWriter: { _ in true }
            ),
            size: NSSize(width: width, height: 600)
        )
        panel.makeKeyAndOrderFront(nil)
        return Fixture(panel: panel, model: model, store: store, appID: appID,
                       shortcutSheetID: shortcutSheetID, keyValueSheetID: kvID,
                       defaults: defaults, suite: suite, dir: dir)
    }

    @MainActor
    private func send(_ f: Fixture, keyCode: UInt16) {
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: f.panel.windowNumber, context: nil,
            characters: "", charactersIgnoringModifiers: "", isARepeat: false, keyCode: keyCode
        ) else { return }
        NSApp.postEvent(event, atStart: false)
        HostedWindow.drain()
    }

    private let down: UInt16 = 125, up: UInt16 = 126, left: UInt16 = 123, right: UInt16 = 124, enter: UInt16 = 36

    @MainActor
    func testShortcutGridNavigatesColumnMajorAndResizesLive() throws {
        let f = try makeFixture(width: 900)
        defer { f.teardown() }
        f.model.selectApp(f.appID)
        f.model.confirmSheet(f.shortcutSheetID)
        XCTAssertTrue(HostedWindow.waitUntil { f.model.content.layout.columns == 3 }, "900pt -> 3 columns.")

        send(f, keyCode: down)   // search field -> content, first item
        XCTAssertEqual(f.model.filter.focus, .list)
        XCTAssertEqual(f.model.content.selectedIndex, 0)
        send(f, keyCode: down)
        XCTAssertEqual(f.model.content.selectedIndex, 1)
        send(f, keyCode: right)  // 7 items, 3 rows: column 1 row 1 = item 4
        XCTAssertEqual(f.model.content.selectedIndex, 4)
        send(f, keyCode: down)
        send(f, keyCode: right)  // column 2 has only item 6: lands on its last item
        XCTAssertEqual(f.model.content.selectedIndex, 6)
        send(f, keyCode: left)
        XCTAssertEqual(f.model.content.selectedIndex, 3)

        // Live resize: narrow panel -> single column, selection stays valid.
        f.panel.setContentSize(NSSize(width: 400, height: 600))
        XCTAssertTrue(HostedWindow.waitUntil { f.model.content.layout.columns == 1 })
        XCTAssertLessThan(try XCTUnwrap(f.model.content.selectedIndex), 7)

        // Up from the top row returns focus to the search field.
        for _ in 0..<10 { send(f, keyCode: up) }
        XCTAssertEqual(f.model.filter.focus, .searchField)
        XCTAssertNil(f.model.content.selectedIndex)
    }

    @MainActor
    func testKeyValueSideBySideWhenWideAndEnterExpandsWhenNarrow() throws {
        let f = try makeFixture(width: 900)
        defer { f.teardown() }
        f.model.selectApp(f.appID)
        f.model.confirmSheet(f.keyValueSheetID)
        XCTAssertTrue(HostedWindow.waitUntil { f.model.content.layout.showValueColumn })

        f.panel.setContentSize(NSSize(width: 400, height: 600))
        XCTAssertTrue(HostedWindow.waitUntil { !f.model.content.layout.showValueColumn }, "Narrow: Keys only.")
        send(f, keyCode: down)
        XCTAssertEqual(f.model.content.selectedIndex, 0)
        XCTAssertNil(f.model.content.expandedIndex)
        send(f, keyCode: enter)
        XCTAssertEqual(f.model.content.expandedIndex, 0)
        send(f, keyCode: down)
        XCTAssertEqual(f.model.content.selectedIndex, 1)
        send(f, keyCode: enter)
        XCTAssertEqual(f.model.content.expandedIndex, 1, "Expanding another row collapses the first.")
        send(f, keyCode: enter)
        XCTAssertNil(f.model.content.expandedIndex)

        f.panel.setContentSize(NSSize(width: 900, height: 600))
        XCTAssertTrue(HostedWindow.waitUntil { f.model.content.layout.showValueColumn }, "Wide again: Key|Value.")
    }
}
