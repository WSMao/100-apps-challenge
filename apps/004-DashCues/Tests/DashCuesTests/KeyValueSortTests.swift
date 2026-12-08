import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// Sort 依標籤分組 (#108): a derived view over a Key-Value sheet; storage order never changes.
final class KeyValueSortTests: XCTestCase {
    private func entry(_ id: String, _ labels: [String] = []) -> KeyValueEntry {
        KeyValueEntry(id: id, key: id, value: id, labels: labels)
    }

    @MainActor
    private func makeStore() throws -> (ShortcutStore, URL, URL) {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-sort-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let url = directory.appendingPathComponent("shortcuts.json")
        return (try ShortcutStore(storageURL: url), url, directory)
    }

    // MARK: Grouping

    func testGroupsFollowLibraryOrderUseFirstLabelAndPutUnlabeledLast() {
        let entries = [
            entry("a", ["Docker", "Git"]),
            entry("b"),
            entry("c", ["Git"]),
            entry("d", ["Docker"]),
            entry("e", ["Git", "Docker"]),
        ]
        let groups = KeyValueGrouping.groups(entries: entries, library: ["Git", "Docker", "Unused"])
        XCTAssertEqual(groups.map(\.title), ["Git", "Docker", "未分類"])
        XCTAssertEqual(groups.map { $0.entries.map(\.id) }, [["c", "e"], ["a", "d"], ["b"]])
        XCTAssertEqual(groups.flatMap { $0.entries.map(\.id) }.sorted(), ["a", "b", "c", "d", "e"])
    }

    func testEmptyGroupsAreOmitted() {
        let groups = KeyValueGrouping.groups(entries: [entry("a", ["B"])], library: ["A", "B"])
        XCTAssertEqual(groups.map(\.title), ["B"])
        XCTAssertTrue(KeyValueGrouping.groups(entries: [], library: ["A"]).isEmpty)
    }

    func testLabelMatchingIgnoresCase() {
        let groups = KeyValueGrouping.groups(entries: [entry("a", ["git"])], library: ["Git"])
        XCTAssertEqual(groups.map(\.title), ["Git"])
    }

    func testNewEntryLabelsInheritAnchorsFirstLabel() {
        let entries = [entry("a", ["Docker", "Git"]), entry("b")]
        XCTAssertEqual(KeyValueGrouping.labelsForNewEntry(after: "a", in: entries), ["Docker"])
        XCTAssertEqual(KeyValueGrouping.labelsForNewEntry(after: "b", in: entries), [])
        XCTAssertEqual(KeyValueGrouping.labelsForNewEntry(after: nil, in: entries), [])
    }

    func testReorderingIsOnlyAllowedWithoutSort() {
        XCTAssertTrue(KeyValueSort.none.allowsReordering)
        XCTAssertFalse(KeyValueSort.label.allowsReordering)
        XCTAssertEqual(KeyValueSort.reorderDisabledHint, "切換為無才能排序")
    }

    // MARK: Persistence

    func testLegacySheetDecodesWithSortNone() throws {
        let sheet = try JSONDecoder().decode(
            AppSheet.self,
            from: Data(#"{"type":"keyValue","id":"s","name":"S","entries":[]}"#.utf8)
        )
        guard case .keyValue(let legacy) = sheet else { return XCTFail("kind") }
        XCTAssertEqual(legacy.sort, KeyValueSort.none)
        XCTAssertEqual(legacy.layout.sort, KeyValueSort.none)
    }

    func testUnknownSortValueFallsBackToNone() throws {
        let sheet = try JSONDecoder().decode(
            AppSheet.self,
            from: Data(#"{"type":"keyValue","id":"s","name":"S","entries":[],"sort":"bogus"}"#.utf8)
        )
        guard case .keyValue(let decoded) = sheet else { return XCTFail("kind") }
        XCTAssertEqual(decoded.sort, KeyValueSort.none)
    }

    @MainActor
    func testSortIsStoredPerSheetAndSurvivesReopenAndBackup() throws {
        let (store, url, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "A", bundleIdentifier: "com.example.sort", symbolName: "app")
        let one = try store.createKeyValueCheatsheet(name: "One", applicationID: appID)
        let two = try store.createKeyValueCheatsheet(name: "Two", applicationID: appID)
        func sort(_ s: ShortcutStore, _ id: String) -> KeyValueSort? {
            s.application(id: appID)?.keyValueCheatsheets.first { $0.id == id }?.sort
        }
        XCTAssertEqual(sort(store, one), KeyValueSort.none)

        try store.updateKeyValueLayout(cheatsheetID: one, applicationID: appID, sort: .label)
        XCTAssertEqual(sort(store, one), .label)
        XCTAssertEqual(sort(store, two), KeyValueSort.none)

        try store.updateKeyValueLayout(cheatsheetID: one, applicationID: appID, showsLabelColumn: true)
        XCTAssertEqual(sort(store, one), .label)

        XCTAssertEqual(sort(try ShortcutStore(storageURL: url), one), .label)

        let backup = dir.appendingPathComponent("backup.json")
        try store.exportBackup(to: backup)
        try store.updateKeyValueLayout(cheatsheetID: one, applicationID: appID, sort: KeyValueSort.none)
        try store.restoreBackup(from: backup)
        XCTAssertEqual(sort(store, one), .label)
    }

    @MainActor
    func testChangingSortNeverReordersStoredEntries() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "A", bundleIdentifier: "com.example.sort2", symbolName: "app")
        let sheetID = try store.createKeyValueCheatsheet(name: "S", applicationID: appID)
        try store.saveShortcut(ShortcutItem(title: "T", keys: ["A"], tags: ["Zed", "Alpha"]), applicationID: appID)
        for (id, labels) in [("a", ["Alpha"]), ("b", []), ("c", ["Zed"])] {
            try store.saveKeyValueEntry(entry(id, labels), cheatsheetID: sheetID, applicationID: appID)
        }
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, sort: .label)
        let sheet = try XCTUnwrap(store.application(id: appID)?.keyValueCheatsheets.first)
        XCTAssertEqual(sheet.entries.map(\.id), ["a", "b", "c"])
        let library = try XCTUnwrap(store.application(id: appID)?.tags)
        XCTAssertEqual(library, ["Zed", "Alpha"])
        XCTAssertEqual(sheet.displayEntries(library: library).map(\.id), ["c", "a", "b"])
        var plain = sheet
        plain.sort = .none
        XCTAssertEqual(plain.displayEntries(library: library).map(\.id), ["a", "b", "c"])
    }

    // MARK: Insert / navigation / sync

    @MainActor
    func testNewEntryIsInsertedBelowSelectedEntryAndLandsInItsGroup() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "A", bundleIdentifier: "com.example.sort3", symbolName: "app")
        let sheetID = try store.createKeyValueCheatsheet(name: "S", applicationID: appID)
        try store.saveShortcut(ShortcutItem(title: "T", keys: ["A"], tags: ["Git", "Docker"]), applicationID: appID)
        for (id, labels) in [("a", ["Docker"]), ("b", ["Git"]), ("c", ["Docker"])] {
            try store.saveKeyValueEntry(entry(id, labels), cheatsheetID: sheetID, applicationID: appID)
        }
        let session = KeyValueEditSession(store: store)
        let existing = store.application(id: appID)?.keyValueCheatsheets.first?.entries ?? []
        let newID = try XCTUnwrap(session.beginNew(
            cheatsheetID: sheetID, applicationID: appID, insertingAfter: "a",
            initialLabels: KeyValueGrouping.labelsForNewEntry(after: "a", in: existing)
        ))
        session.draftKey = "new"
        XCTAssertTrue(session.save())
        let sheet = try XCTUnwrap(store.application(id: appID)?.keyValueCheatsheets.first)
        XCTAssertEqual(sheet.entries.first { $0.id == newID }?.labels, ["Docker"])
        let library = try XCTUnwrap(store.application(id: appID)?.tags)
        var sorted = sheet
        sorted.sort = .label
        XCTAssertEqual(sorted.displayEntries(library: library).map(\.id), ["b", "a", newID, "c"])
    }

    @MainActor
    func testKeyboardNavigationFollowsGroupedOrderAndSyncsAcrossWindows() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "A", bundleIdentifier: "com.example.sort4", symbolName: "app")
        let sheetID = try store.createKeyValueCheatsheet(name: "S", applicationID: appID)
        try store.saveShortcut(ShortcutItem(title: "T", keys: ["A"], tags: ["Git", "Docker"]), applicationID: appID)
        for (id, labels) in [("a", ["Docker"]), ("b", ["Git"]), ("c", [])] {
            try store.saveKeyValueEntry(entry(id, labels), cheatsheetID: sheetID, applicationID: appID)
        }
        let main = TableKeyboardNavigation(store: store, applicationID: appID, editSession: nil, clipboardWriter: { _ in true })
        let pinned = TableKeyboardNavigation(store: store, applicationID: appID, editSession: nil, clipboardWriter: { _ in true })
        main.selectSheet(id: sheetID)
        pinned.selectSheet(id: sheetID)
        XCTAssertEqual(pinned.entries.map(\.id), ["a", "b", "c"])
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, sort: .label)
        XCTAssertEqual(main.entries.map(\.id), ["b", "a", "c"])
        XCTAssertEqual(pinned.entries.map(\.id), ["b", "a", "c"])
    }

    // MARK: Hosted window

    @MainActor
    func testHostedDashboardCmdNInsertsBelowSelectedRowWithinItsGroup() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let suite = "DashCues.Sort.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let contentNav = SharedContentNavigation(defaults: defaults)
        let editSession = KeyValueEditSession(store: store)
        let appID = try store.addApplication(name: "Sort", bundleIdentifier: "com.example.sorthost", symbolName: "terminal")
        try store.setPinned(true, applicationID: appID)
        let kv = try store.createSheet(kind: .keyValue, name: "Cmds", applicationID: appID)
        try store.saveShortcut(ShortcutItem(title: "T", keys: ["A"], tags: ["Git", "Docker"]), applicationID: appID)
        for (id, labels) in [("e1", ["Docker"]), ("e2", ["Git"]), ("e3", ["Docker"])] {
            try store.saveKeyValueEntry(entry(id, labels), cheatsheetID: kv, applicationID: appID)
        }
        try store.updateKeyValueLayout(cheatsheetID: kv, applicationID: appID, sort: .label)
        contentNav.selectSheet(try XCTUnwrap(store.application(id: appID)?.sheets.first { $0.id == kv }), for: appID)

        let dashboard = DashboardView(
            store: store, contentNavigation: contentNav, editSession: editSession,
            onHotKeyChanged: { _ in }, clipboardWriter: { _ in true }
        )
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 900, height: 600),
                              styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
        window.contentViewController = NSHostingController(rootView: dashboard)
        window.makeKeyAndOrderFront(nil)
        defer { window.orderOut(nil) }
        pump(0.2)
        sendKeyDown(to: window, keyCode: 124) // sidebar -> tabs
        pump(0.08)
        sendKeyDown(to: window, keyCode: 125) // tabs -> first displayed row (e2, the Git group)
        pump(0.1)
        sendKeyDown(to: window, keyCode: 45, characters: "n", modifiers: .command)
        pump(0.15)
        XCTAssertTrue(editSession.isNewEntry)
        XCTAssertEqual(editSession.insertionAnchorID, "e2")
        XCTAssertEqual(editSession.draftLabels, ["Git"])
        editSession.draftKey = "fresh"
        XCTAssertTrue(editSession.save())
        let sheet = try XCTUnwrap(store.application(id: appID)?.keyValueCheatsheets.first { $0.id == kv })
        XCTAssertEqual(sheet.entries.map(\.key), ["e1", "e2", "fresh", "e3"])
        XCTAssertEqual(sheet.entries.first { $0.key == "fresh" }?.labels, ["Git"])
    }

    @MainActor
    private func pump(_ seconds: TimeInterval) {
        RunLoop.main.run(until: Date().addingTimeInterval(seconds))
    }

    @MainActor
    private func sendKeyDown(to window: NSWindow, keyCode: UInt16, characters: String = "", modifiers: NSEvent.ModifierFlags = []) {
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: modifiers,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
            characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: keyCode
        ) else { return }
        NSApp.postEvent(event, atStart: false)
        while let queued = NSApp.nextEvent(matching: .any, until: Date().addingTimeInterval(0.02), inMode: .default, dequeue: true) {
            NSApp.sendEvent(queued)
        }
    }
}
