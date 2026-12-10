import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// /sort 與 /view 設定浮層:鍵盤操作、持久化、對結果生效(真實 MenuPanel + MenuPanelView)。
final class MenuPanelSettingsOverlayTests: XCTestCase {
    private struct Fixture {
        let panel: MenuPanel
        let model: MenuPanelModel
        let store: ShortcutStore
        let gitID: String
        let sheetID: String
        let defaults: UserDefaults
        let suite: String
        let dir: URL
        let closed: Counter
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

    final class Counter { var value = 0 }

    @MainActor
    private func makeFixture(defaults existing: (UserDefaults, String)? = nil, dir existingDir: URL? = nil) throws -> Fixture {
        let dir = existingDir ?? FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-ovl-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let gitID: String
        if let existing = store.applications.first(where: { $0.name == "Git" })?.id {
            gitID = existing
        } else {
            gitID = try store.addApplication(name: "Git", bundleIdentifier: "com.example.git", symbolName: "terminal")
        }
        var sheetID = store.application(id: gitID)?.sheets.first { $0.kind == .keyValue }?.id
        if sheetID == nil {
            sheetID = try store.createSheet(kind: .keyValue, name: "常用指令", applicationID: gitID)
            for (key, tag) in [("alpha", "B"), ("beta", "A"), ("gamma", "B")] {
                try store.saveKeyValueEntry(KeyValueEntry(key: key, value: "zq \(key)", tags: [tag]), cheatsheetID: sheetID!, applicationID: gitID)
            }
        }
        let suite = existing?.1 ?? "DashCues.SelfTest.\(UUID())"
        let defaults = existing?.0 ?? UserDefaults(suiteName: suite)!
        let navigation = SharedContentNavigation(defaults: defaults)
        let closed = Counter()
        let model = MenuPanelModel(
            store: store, settings: PanelSettingsStore(defaults: defaults), onClose: { closed.value += 1 }
        )
        let panel = MenuPanel.make(
            model: model,
            rootView: MenuPanelView(
                store: store, pinnedWindowManager: PinnedMapWindowManager(), model: model,
                contentNavigation: navigation, clipboardWriter: { _ in true }
            ),
            size: NSSize(width: 900, height: 600)
        )
        panel.makeKeyAndOrderFront(nil)
        XCTAssertTrue(HostedWindow.waitUntil { panel.firstResponder is NSText })
        return Fixture(panel: panel, model: model, store: store, gitID: gitID, sheetID: sheetID!,
                       defaults: defaults, suite: suite, dir: dir, closed: closed)
    }

    @MainActor
    private func send(_ f: Fixture, keyCode: UInt16, characters: String = "") {
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: f.panel.windowNumber, context: nil,
            characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: keyCode
        ) else { return }
        NSApp.postEvent(event, atStart: false)
        HostedWindow.drain()
    }

    private let down: UInt16 = 125, up: UInt16 = 126, left: UInt16 = 123, right: UInt16 = 124
    private let enter: UInt16 = 36, esc: UInt16 = 53, space: UInt16 = 49

    @MainActor
    private func open(_ f: Fixture, _ command: String) {
        send(f, keyCode: 44, characters: "/")
        for ch in command { send(f, keyCode: 0, characters: String(ch)) }
        XCTAssertTrue(HostedWindow.waitUntil { f.model.filter.pendingText == "/\(command)" })
        send(f, keyCode: enter)
        XCTAssertTrue(HostedWindow.waitUntil { f.model.overlay.isOpen }, "/\(command) must open its overlay.")
    }

    @MainActor
    func testCommandsAreListedAndSortOverlayWorksByKeyboardOnly() throws {
        let f = try makeFixture(); defer { f.teardown() }
        send(f, keyCode: 44, characters: "/")
        XCTAssertTrue(HostedWindow.waitUntil { f.model.isCommandMode })
        XCTAssertEqual(f.model.commandMatches, [.window, .apps, .sort, .view, .pin])
        send(f, keyCode: esc)
        open(f, "sort")
        XCTAssertEqual(f.model.overlay.kind, .sort)
        XCTAssertEqual(f.model.filter.pendingText, "")
        send(f, keyCode: space)
        XCTAssertTrue(f.model.settings.settings.sortByTag)
        send(f, keyCode: space)
        XCTAssertFalse(f.model.settings.settings.sortByTag)
        send(f, keyCode: down)
        send(f, keyCode: enter)
        XCTAssertTrue(f.model.settings.settings.reversed)
        send(f, keyCode: up)
        send(f, keyCode: enter)
        XCTAssertTrue(f.model.settings.settings.sortByTag)
        send(f, keyCode: esc)
        XCTAssertFalse(f.model.overlay.isOpen)
        XCTAssertEqual(f.closed.value, 0, "Esc closes only the overlay, not the panel.")
    }

    @MainActor
    func testViewOverlayTogglesEveryOptionAndSettingsAreModal() throws {
        let f = try makeFixture(); defer { f.teardown() }
        open(f, "view")
        send(f, keyCode: space)                       // keyOnly
        send(f, keyCode: down); send(f, keyCode: right); send(f, keyCode: right)   // columns -> 2
        send(f, keyCode: down); send(f, keyCode: space)                              // tag column
        send(f, keyCode: down); send(f, keyCode: space)                              // highlight off
        send(f, keyCode: down); send(f, keyCode: right)                              // text size medium -> large
        send(f, keyCode: 0, characters: "x")                                         // swallowed
        let settings = f.model.settings.settings
        XCTAssertTrue(settings.keyOnly)
        XCTAssertEqual(settings.fixedColumns, 2)
        XCTAssertTrue(settings.showTagColumn)
        XCTAssertFalse(settings.highlightMatches)
        XCTAssertEqual(settings.textSize, .large)
        XCTAssertEqual(f.model.filter.pendingText, "", "The overlay is modal: typing does not reach the search field.")
    }

    @MainActor
    func testSettingsSurviveReopenWhileFiltersStartEmptyAndSheetSortIsUntouched() throws {
        let f = try makeFixture()
        open(f, "sort")
        send(f, keyCode: space)
        send(f, keyCode: esc)
        let dir = f.dir
        let sheetSort: KeyValueSort? = f.store.application(id: f.gitID)?.sheets.compactMap {
            if case .keyValue(let sheet) = $0 { return sheet.sort } else { return nil }
        }.first
        XCTAssertEqual(sheetSort, KeyValueSort.none, "Panel settings never touch the Sheet's stored sort.")
        f.panel.makeFirstResponder(nil)
        f.panel.contentViewController = nil
        f.panel.orderOut(nil); f.panel.close(); HostedWindow.drain()

        let g = try makeFixture(defaults: (f.defaults, f.suite), dir: dir)
        defer { g.teardown() }
        XCTAssertTrue(g.model.settings.settings.sortByTag)
        XCTAssertEqual(g.model.filter.chips, [])
        XCTAssertFalse(g.model.overlay.isOpen)
        let reloaded: KeyValueSort? = g.store.application(id: g.gitID)?.sheets.compactMap {
            if case .keyValue(let sheet) = $0 { return sheet.sort } else { return nil }
        }.first
        XCTAssertEqual(reloaded, KeyValueSort.none)
    }

    @MainActor
    func testSettingsReorderSearchResults() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.model.commitKeyword("zq")
        let keys: () -> [String] = { f.model.searchResults.items.compactMap { $0.fields.first?.text } }
        XCTAssertEqual(keys(), ["alpha", "beta", "gamma"])
        f.model.settings.update { $0.sortByTag = true }
        XCTAssertEqual(keys(), ["alpha", "gamma", "beta"], "Grouped by tag in the App's tag-library order.")
        f.model.settings.update { $0.reversed = true }
        XCTAssertEqual(keys(), ["beta", "gamma", "alpha"], "Reverse flips group order and in-group items.")
        f.model.settings.update { $0.sortByTag = false }
        XCTAssertEqual(keys(), ["gamma", "beta", "alpha"])
    }
}
