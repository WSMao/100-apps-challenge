import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// 釘選視窗套用面板設定(/sort、/view)、與面板相同的內容排版,以及滑鼠點選後 ⌘C。
final class PinnedFilterSettingsTests: XCTestCase {
    private final class Recorder { var copied: [String] = [] }

    private struct Fixture {
        let store: ShortcutStore
        let manager: PinnedFilterWindowManager
        let settings: PanelSettingsStore
        let gitID: String
        let kvID: String
        let keysID: String
        let rec: Recorder
        let dir: URL
        @MainActor func teardown() {
            for filter in Array(manager.pinnedFilters) { manager.close(filter) }
            HostedWindow.drain()
            try? FileManager.default.removeItem(at: dir)
        }
    }

    @MainActor
    private func makeFixture() throws -> Fixture {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-pinset-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let gitID = try store.addApplication(name: "Git", bundleIdentifier: "com.example.git", symbolName: "terminal")
        let kvID = try store.createSheet(kind: .keyValue, name: "常用指令", applicationID: gitID)
        for (id, key) in [("e1", "alpha"), ("e2", "beta"), ("e3", "gamma")] {
            try store.saveKeyValueEntry(KeyValueEntry(id: id, key: key, value: "value of \(key)"), cheatsheetID: kvID, applicationID: gitID)
        }
        let keysID = try store.createSheet(kind: .shortcuts, name: "按鍵表", applicationID: gitID)
        try store.saveShortcut(ShortcutItem(id: "s1", title: "Commit", keys: ["⌘", "K"], notes: "stage first"), applicationID: gitID, sheetID: keysID)
        try store.saveShortcut(ShortcutItem(id: "s2", title: "Push", keys: ["⌘", "P"]), applicationID: gitID, sheetID: keysID)
        let rec = Recorder()
        let settings = PanelSettingsStore(defaults: nil)
        let manager = PinnedFilterWindowManager(store: store, settings: settings, clipboardWriter: { rec.copied.append($0); return true })
        return Fixture(store: store, manager: manager, settings: settings, gitID: gitID, kvID: kvID, keysID: keysID, rec: rec, dir: dir)
    }

    @MainActor
    private func pin(_ f: Fixture, _ chips: [FilterChip]) throws -> (PinnedFilterPanel, PinnedFilterModel) {
        f.manager.pin(chips: chips)
        let panel = try XCTUnwrap(f.manager.window(for: PinnedFilter(chips: chips)!) as? PinnedFilterPanel)
        return (panel, try XCTUnwrap(panel.model))
    }

    @MainActor
    private func cmdC(_ window: NSWindow) -> Bool {
        let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: .command,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
            characters: "c", charactersIgnoringModifiers: "c", isARepeat: false, keyCode: 8
        )!
        return window.performKeyEquivalent(with: event)
    }

    @MainActor
    func testSheetPinRendersThePanelsContentViewAndKeywordPinListsResults() throws {
        let f = try makeFixture(); defer { f.teardown() }
        let (_, sheetModel) = try pin(f, [.app(f.gitID), .sheet(f.kvID)])
        XCTAssertTrue(sheetModel.showsResults == false)
        XCTAssertTrue(HostedWindow.waitUntil { sheetModel.content.itemCount == 3 },
                      "The window renders PanelSheetContentView, which reports its items.")
        XCTAssertEqual(sheetModel.content.layout.columns, 1)
        let (_, keywordModel) = try pin(f, [.app(f.gitID), .sheet(f.kvID), .keyword("a")])
        XCTAssertTrue(keywordModel.showsResults)
        HostedWindow.drain(0.3)
        XCTAssertEqual(keywordModel.content.itemCount, 0, "Keyword pins list results instead of the content grid.")
    }

    @MainActor
    func testSortSettingsReorderContentAndResultsLive() throws {
        let f = try makeFixture(); defer { f.teardown() }
        let (_, content) = try pin(f, [.app(f.gitID), .sheet(f.kvID)])
        XCTAssertEqual(content.contentItems.map(\.id), ["e1", "e2", "e3"])
        let (_, results) = try pin(f, [.app(f.gitID), .sheet(f.kvID), .keyword("a")])
        XCTAssertEqual(results.results.items.map(\.itemID), ["e1", "e2", "e3"])
        var changes = 0
        let observation = content.objectWillChange.sink { changes += 1 }
        defer { observation.cancel() }

        f.settings.update { $0.reversed = true }
        XCTAssertEqual(content.contentItems.map(\.id), ["e3", "e2", "e1"])
        XCTAssertEqual(results.results.items.map(\.itemID), ["e3", "e2", "e1"])
        XCTAssertGreaterThan(changes, 0, "The window re-renders when a panel setting changes.")
    }

    @MainActor
    func testMouseClickThenCommandCCopiesInContentAndResults() throws {
        let f = try makeFixture(); defer { f.teardown() }
        let (panel, model) = try pin(f, [.app(f.gitID), .sheet(f.kvID)])
        XCTAssertTrue(HostedWindow.waitUntil { model.content.itemCount == 3 })
        XCTAssertFalse(cmdC(panel))
        model.clickContentCell(index: 1, field: 0)
        XCTAssertTrue(cmdC(panel))
        XCTAssertEqual(f.rec.copied, ["beta"])
        model.clickContentCell(index: 1, field: 1)
        XCTAssertEqual(model.content.expandedIndex, 1, "Clicking the selected cell toggles its preview.")
        XCTAssertTrue(cmdC(panel))
        XCTAssertEqual(f.rec.copied.last, "value of beta")

        let (resultPanel, resultModel) = try pin(f, [.app(f.gitID), .sheet(f.kvID), .keyword("a")])
        XCTAssertFalse(cmdC(resultPanel))
        let second = resultModel.results.items[1]
        resultModel.clickResult(itemID: second.id, field: 0)
        XCTAssertTrue(cmdC(resultPanel))
        XCTAssertEqual(f.rec.copied.last, "beta")
    }

    @MainActor
    func testKeyboardInContentModeSelectsExpandsAndSwitchesField() throws {
        let f = try makeFixture(); defer { f.teardown() }
        let (panel, model) = try pin(f, [.app(f.gitID), .sheet(f.keysID)])
        XCTAssertTrue(HostedWindow.waitUntil { model.content.itemCount == 2 })
        XCTAssertTrue(model.handle(keyCode: PanelKey.downArrow))
        XCTAssertEqual(model.content.selectedIndex, 0)
        XCTAssertTrue(cmdC(panel))
        XCTAssertEqual(f.rec.copied, ["⌘K"])
        XCTAssertTrue(model.handle(keyCode: PanelKey.returnKey))
        XCTAssertEqual(model.content.expandedIndex, 0)
        XCTAssertTrue(model.handle(keyCode: PanelKey.escape))
        XCTAssertNil(model.content.expandedIndex)
        XCTAssertFalse(model.handle(keyCode: PanelKey.escape), "Esc with nothing open is left to the window.")
    }

    @MainActor
    func testAppPinShowsSheetTabsAndClickSwitchesSheet() throws {
        let f = try makeFixture(); defer { f.teardown() }
        let (_, model) = try pin(f, [.app(f.gitID)])
        let sheets = try XCTUnwrap(f.store.application(id: f.gitID)).sheets
        XCTAssertGreaterThanOrEqual(sheets.count, 2)
        XCTAssertEqual(model.displayedSheet?.id, sheets.first?.id)
        model.browseSheet(f.kvID)
        XCTAssertEqual(model.displayedSheet?.id, f.kvID)
        XCTAssertEqual(model.contentItems.map(\.id), ["e1", "e2", "e3"])
    }
}
