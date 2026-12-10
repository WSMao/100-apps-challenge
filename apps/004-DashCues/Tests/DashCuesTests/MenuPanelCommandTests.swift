import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// `/` 指令模式、/window、/apps(真實 MenuPanel + MenuPanelView)。
final class MenuPanelCommandTests: XCTestCase {
    final class Recorder {
        var closed = 0
        var opened: [(app: String?, sheet: String?)] = []
    }

    private struct Fixture {
        let panel: MenuPanel
        let model: MenuPanelModel
        let store: ShortcutStore
        let gitID: String
        let vimID: String
        let gitSheetID: String
        let rec: Recorder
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
    private func makeFixture() throws -> Fixture {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-cmd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let gitID = try store.addApplication(name: "Git", bundleIdentifier: "com.example.git", symbolName: "terminal")
        let vimID = try store.addApplication(name: "Vim", bundleIdentifier: "com.example.vim", symbolName: "terminal")
        let gitSheetID = try store.createSheet(kind: .keyValue, name: "常用指令", applicationID: gitID)
        let suite = "DashCues.SelfTest.\(UUID())"
        let defaults = UserDefaults(suiteName: suite)!
        let navigation = SharedContentNavigation(defaults: defaults)
        let rec = Recorder()
        let model = MenuPanelModel(
            store: store,
            onOpenWindow: { rec.opened.append(($0, $1)) },
            onClose: { rec.closed += 1 }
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
        return Fixture(panel: panel, model: model, store: store, gitID: gitID, vimID: vimID, gitSheetID: gitSheetID,
                       rec: rec, defaults: defaults, suite: suite, dir: dir)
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

    private let down: UInt16 = 125, up: UInt16 = 126, enter: UInt16 = 36, esc: UInt16 = 53, slash: UInt16 = 44

    @MainActor
    private func ready(_ f: Fixture) {
        XCTAssertTrue(HostedWindow.waitUntil { f.panel.firstResponder is NSText })
    }

    @MainActor
    func testSlashOnEmptyFieldEntersCommandModeListingCommands() throws {
        let f = try makeFixture(); defer { f.teardown() }
        ready(f)
        send(f, keyCode: slash, characters: "/")
        XCTAssertTrue(HostedWindow.waitUntil { f.model.filter.pendingText == "/" })
        XCTAssertTrue(f.model.isCommandMode)
        XCTAssertEqual(f.model.commandMatches, [.window, .apps, .sort, .view, .pin])
        send(f, keyCode: 0, characters: "a")
        XCTAssertTrue(HostedWindow.waitUntil { f.model.filter.pendingText == "/a" })
        XCTAssertEqual(f.model.commandMatches, [.apps])
    }

    @MainActor
    func testSlashWorksWithChipsPresentAndSlashMidTextIsNotACommand() throws {
        let f = try makeFixture(); defer { f.teardown() }
        ready(f)
        f.model.selectApp(f.gitID)
        send(f, keyCode: slash, characters: "/")
        XCTAssertTrue(HostedWindow.waitUntil { f.model.isCommandMode })
        send(f, keyCode: esc)
        XCTAssertFalse(f.model.isCommandMode)
        XCTAssertEqual(f.model.filter.chips, [.app(f.gitID)])
        send(f, keyCode: 5, characters: "g")
        send(f, keyCode: slash, characters: "/")
        XCTAssertTrue(HostedWindow.waitUntil { f.model.filter.pendingText == "g/" })
        XCTAssertFalse(f.model.isCommandMode)
    }

    @MainActor
    func testArrowsSelectAndEnterRunsWindowWithAppAndSheetOnly() throws {
        let f = try makeFixture(); defer { f.teardown() }
        ready(f)
        f.model.selectApp(f.gitID)
        f.model.confirmSheet(f.gitSheetID)
        f.model.commitKeyword("worktree")
        send(f, keyCode: slash, characters: "/")
        XCTAssertTrue(HostedWindow.waitUntil { f.model.isCommandMode })
        XCTAssertEqual(f.model.commandHighlight, 0)
        send(f, keyCode: down)
        XCTAssertEqual(f.model.commandHighlight, 1)
        send(f, keyCode: up)
        XCTAssertEqual(f.model.commandHighlight, 0)
        send(f, keyCode: enter)
        XCTAssertEqual(f.rec.opened.count, 1)
        XCTAssertEqual(f.rec.opened.first?.app, f.gitID)
        XCTAssertEqual(f.rec.opened.first?.sheet, f.gitSheetID)
        XCTAssertEqual(f.rec.closed, 1)
    }

    @MainActor
    func testWindowWithoutChipsOpensPlainMainWindow() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.model.setPendingText("/")
        f.model.runCommand(.window)   // same entry point as a mouse click
        XCTAssertEqual(f.rec.opened.count, 1)
        XCTAssertNil(f.rec.opened.first?.app)
        XCTAssertNil(f.rec.opened.first?.sheet)
        XCTAssertEqual(f.rec.closed, 1)
    }

    @MainActor
    func testAppsPickerAddsAppChipKeepingExistingChips() throws {
        let f = try makeFixture(); defer { f.teardown() }
        ready(f)
        f.model.commitKeyword("git")
        send(f, keyCode: slash, characters: "/")
        send(f, keyCode: 0, characters: "a")
        XCTAssertTrue(HostedWindow.waitUntil { f.model.commandMatches == [.apps] })
        send(f, keyCode: enter)
        XCTAssertTrue(f.model.isAppsPickerActive)
        XCTAssertEqual(f.model.filter.pendingText, "")
        XCTAssertEqual(f.model.pickerApplications.map(\.id), [f.gitID], "Scoped by the keyword chip.")
        send(f, keyCode: down)
        send(f, keyCode: enter)
        XCTAssertFalse(f.model.isAppsPickerActive)
        XCTAssertNotNil(f.model.filter.appID)
        XCTAssertTrue(f.model.filter.chips.contains(.keyword("git")), "Existing chips are kept.")
    }

    @MainActor
    func testAppsPickerIsEmptyWhenAppChipExistsAndEscLeavesPicker() throws {
        let f = try makeFixture(); defer { f.teardown() }
        ready(f)
        f.model.selectApp(f.gitID)
        f.model.runCommand(.apps)
        XCTAssertTrue(f.model.isAppsPickerActive)
        XCTAssertEqual(f.model.pickerApplications, [])
        send(f, keyCode: esc)
        XCTAssertFalse(f.model.isAppsPickerActive)
        XCTAssertEqual(f.rec.closed, 0)
    }

    @MainActor
    func testPickerClickSelection() throws {
        let f = try makeFixture(); defer { f.teardown() }
        f.model.runCommand(.apps)
        f.model.selectApp(f.vimID)
        XCTAssertFalse(f.model.isAppsPickerActive)
        XCTAssertEqual(f.model.filter.chips, [.app(f.vimID)])
    }

    @MainActor
    func testSharedNavigationPublishesDashboardOpenRequest() {
        let suite = "DashCues.SelfTest.\(UUID())"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let nav = SharedContentNavigation(defaults: defaults)
        XCTAssertNil(nav.pendingOpen)
        nav.requestOpen(applicationID: "a1", sheetID: "s1")
        XCTAssertEqual(nav.pendingOpen?.applicationID, "a1")
        XCTAssertEqual(nav.lastSelectedCheatsheetIDs["a1"], "s1")
        let first = nav.pendingOpen
        nav.requestOpen(applicationID: "a1", sheetID: nil)
        XCTAssertNotEqual(nav.pendingOpen, first, "Each request is distinct so an open window re-applies it.")
        nav.completeOpen(nav.pendingOpen!)
        XCTAssertNil(nav.pendingOpen)
    }
}
