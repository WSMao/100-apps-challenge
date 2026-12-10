import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// /pin 與 ⌘P:把目前的篩選 chips 釘成浮動視窗(真實 MenuPanel + PinnedFilterWindowManager)。
final class PinnedFilterWindowTests: XCTestCase {
    private final class Recorder {
        var closed = 0
        var copied: [String] = []
    }

    private struct Fixture {
        let panel: MenuPanel
        let model: MenuPanelModel
        let store: ShortcutStore
        let manager: PinnedFilterWindowManager
        let gitID: String
        let kvID: String
        let keysID: String
        let rec: Recorder
        let dir: URL
        @MainActor func teardown() {
            for filter in Array(manager.pinnedFilters) { manager.close(filter) }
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
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-pin-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let gitID = try store.addApplication(name: "Git", bundleIdentifier: "com.example.git", symbolName: "terminal")
        let kvID = try store.createSheet(kind: .keyValue, name: "常用指令", applicationID: gitID)
        try store.saveKeyValueEntry(KeyValueEntry(id: "e1", key: "worktree add", value: "git worktree add ../x"),
                                    cheatsheetID: kvID, applicationID: gitID)
        try store.saveKeyValueEntry(KeyValueEntry(id: "e2", key: "status", value: "git status -sb"),
                                    cheatsheetID: kvID, applicationID: gitID)
        let keysID = try store.createSheet(kind: .shortcuts, name: "按鍵表", applicationID: gitID)
        try store.saveShortcut(ShortcutItem(id: "s1", title: "Commit", keys: ["⌘", "K"]), applicationID: gitID, sheetID: keysID)
        let rec = Recorder()
        let manager = PinnedFilterWindowManager(store: store, clipboardWriter: { rec.copied.append($0); return true })
        let suite = "DashCues.SelfTest.\(UUID())"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        let model = MenuPanelModel(
            store: store,
            onPin: { manager.pin($0) },
            onClose: { rec.closed += 1 }
        )
        let panel = MenuPanel.make(
            model: model,
            rootView: MenuPanelView(
                store: store, pinnedWindowManager: PinnedMapWindowManager(), model: model,
                contentNavigation: SharedContentNavigation(defaults: defaults), clipboardWriter: { _ in true }
            ),
            size: NSSize(width: 900, height: 600)
        )
        panel.makeKeyAndOrderFront(nil)
        return Fixture(panel: panel, model: model, store: store, manager: manager, gitID: gitID, kvID: kvID,
                       keysID: keysID, rec: rec, dir: dir)
    }

    @MainActor
    private func send(_ f: Fixture, keyCode: UInt16, characters: String = "", modifiers: NSEvent.ModifierFlags = []) {
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: modifiers,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: f.panel.windowNumber, context: nil,
            characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: keyCode
        ) else { return }
        NSApp.postEvent(event, atStart: false)
        HostedWindow.drain()
    }

    @MainActor
    private func cmd(_ panel: NSWindow, _ key: String, keyCode: UInt16) -> Bool {
        let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: .command,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber, context: nil,
            characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: keyCode
        )!
        return panel.performKeyEquivalent(with: event)
    }

    @MainActor
    private func ready(_ f: Fixture) {
        XCTAssertTrue(HostedWindow.waitUntil { f.panel.firstResponder is NSText })
    }

    @MainActor
    func testSlashPinCreatesFloatingWindowWithFilterTitle() throws {
        let f = try makeFixture(); defer { f.teardown() }
        ready(f)
        f.model.selectApp(f.gitID)
        f.model.confirmSheet(f.kvID)
        f.model.commitKeyword("worktree")
        send(f, keyCode: 44, characters: "/")
        XCTAssertTrue(HostedWindow.waitUntil { f.model.isCommandMode })
        XCTAssertTrue(f.model.commandMatches.contains(.pin))
        f.model.setPendingText("/pi")
        XCTAssertEqual(f.model.commandMatches, [.pin])
        send(f, keyCode: 36)
        XCTAssertEqual(f.manager.pinnedFilters.count, 1)
        let filter = PinnedFilter(chips: [.app(f.gitID), .sheet(f.kvID), .keyword("worktree")])!
        let window = try XCTUnwrap(f.manager.window(for: filter))
        XCTAssertEqual(window.title, "Git › 常用指令 › \"worktree\"")
        XCTAssertEqual(window.level, .floating)
        XCTAssertEqual(f.rec.closed, 1, "The panel closes after pinning.")
    }

    @MainActor
    func testCmdPPinsShortcutSheetFilter() throws {
        let f = try makeFixture(); defer { f.teardown() }
        ready(f)
        f.model.selectApp(f.gitID)
        f.model.confirmSheet(f.keysID)
        XCTAssertTrue(cmd(f.panel, "p", keyCode: 35))
        let filter = PinnedFilter(chips: [.app(f.gitID), .sheet(f.keysID)])!
        let window = try XCTUnwrap(f.manager.window(for: filter))
        XCTAssertEqual(window.title, "Git › 按鍵表")
        let pinnedModel = try XCTUnwrap((window as? PinnedFilterPanel)?.model)
        XCTAssertEqual(pinnedModel.results.items.map(\.itemID), ["s1"])
    }

    @MainActor
    func testPinningWithoutChipsIsRefusedWithVisibleHint() throws {
        let f = try makeFixture(); defer { f.teardown() }
        ready(f)
        XCTAssertTrue(cmd(f.panel, "p", keyCode: 35))
        XCTAssertNotNil(f.model.pinHint)
        XCTAssertTrue(f.manager.pinnedFilters.isEmpty)
        XCTAssertEqual(f.rec.closed, 0, "The panel stays open so the hint can be read.")

        f.model.setPendingText("a")
        XCTAssertNil(f.model.pinHint, "Typing dismisses the hint.")
        f.model.setPendingText("")
        f.model.setPendingText("/")
        f.model.runCommand(.pin)
        XCTAssertNotNil(f.model.pinHint)
        XCTAssertTrue(f.manager.pinnedFilters.isEmpty)
    }

    @MainActor
    func testPinningTheSameFilterTwiceFocusesTheExistingWindow() throws {
        let f = try makeFixture(); defer { f.teardown() }
        XCTAssertEqual(f.manager.pin(chips: [.app(f.gitID)]), .created)
        XCTAssertEqual(f.manager.pin(chips: [.app(f.gitID)]), .focused)
        XCTAssertEqual(f.manager.pinnedFilters.count, 1)
        XCTAssertEqual(f.manager.pin(chips: [.app(f.gitID), .keyword("x")]), .created)
        XCTAssertEqual(f.manager.pinnedFilters.count, 2)
        XCTAssertEqual(f.manager.pin(chips: []), .refused)
    }

    @MainActor
    func testClosingTheWindowUnpins() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.manager.pin(chips: [.app(f.gitID)])
        let filter = PinnedFilter(applicationID: f.gitID)
        f.manager.window(for: filter)?.close()
        XCTAssertFalse(f.manager.isPinned(filter))
        XCTAssertEqual(f.manager.pin(chips: [.app(f.gitID)]), .created, "Can be pinned again after closing.")
    }

    @MainActor
    func testPinnedWindowRefiltersLiveAndTitleFollowsRename() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.manager.pin(chips: [.app(f.gitID), .sheet(f.kvID), .keyword("worktree")])
        let filter = PinnedFilter(chips: [.app(f.gitID), .sheet(f.kvID), .keyword("worktree")])!
        let window = try XCTUnwrap(f.manager.window(for: filter))
        let model = try XCTUnwrap((window as? PinnedFilterPanel)?.model)
        XCTAssertEqual(model.results.items.map(\.itemID), ["e1"])
        try f.store.saveKeyValueEntry(KeyValueEntry(id: "e3", key: "worktree list", value: "git worktree list"),
                                      cheatsheetID: f.kvID, applicationID: f.gitID)
        XCTAssertEqual(model.results.items.map(\.itemID), ["e1", "e3"].sorted(), "New data appears without re-pinning.")
        try f.store.renameKeyValueCheatsheet(id: f.kvID, name: "Cmds", applicationID: f.gitID)
        XCTAssertTrue(HostedWindow.waitUntil { window.title == "Git › Cmds › \"worktree\"" })
    }

    @MainActor
    func testCmdCCopiesTheFocusedFieldInThePinnedWindow() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.manager.pin(chips: [.app(f.gitID), .sheet(f.kvID)])
        let window = try XCTUnwrap(f.manager.window(for: PinnedFilter(chips: [.app(f.gitID), .sheet(f.kvID)])!))
        XCTAssertFalse(cmd(window, "c", keyCode: 8), "Nothing focused yet: ⌘C is not consumed.")
        let model = try XCTUnwrap((window as? PinnedFilterPanel)?.model)
        XCTAssertTrue(model.handle(keyCode: 125))   // first item
        XCTAssertTrue(cmd(window, "c", keyCode: 8))
        XCTAssertEqual(f.rec.copied, [model.results.items[0].fields[1].text], "Default focus is the Value field.")
        XCTAssertTrue(model.handle(keyCode: 123))   // Key field
        XCTAssertTrue(cmd(window, "c", keyCode: 8))
        XCTAssertEqual(f.rec.copied.last, model.results.items[0].fields[0].text)
    }
}
