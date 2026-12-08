import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// Sort 依標籤分組 (#108): a derived view over a Key-Value sheet; storage order never changes.
final class KeyValueSortTests: XCTestCase {
    private func entry(_ id: String, _ tags: [String] = []) -> KeyValueEntry {
        KeyValueEntry(id: id, key: id, value: id, tags: tags)
    }

    @MainActor
    private func makeStore() throws -> (ShortcutStore, URL, URL) {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-sort-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let url = directory.appendingPathComponent("shortcuts.json")
        return (try ShortcutStore(storageURL: url), url, directory)
    }

    // MARK: Grouping

    func testGroupsFollowLibraryOrderUseFirstTagAndPutUntaggedLast() {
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

    func testTagMatchingIgnoresCase() {
        let groups = KeyValueGrouping.groups(entries: [entry("a", ["git"])], library: ["Git"])
        XCTAssertEqual(groups.map(\.title), ["Git"])
    }

    func testNewEntryTagsInheritAnchorsFirstTag() {
        let entries = [entry("a", ["Docker", "Git"]), entry("b")]
        XCTAssertEqual(KeyValueGrouping.tagsForNewEntry(after: "a", in: entries), ["Docker"])
        XCTAssertEqual(KeyValueGrouping.tagsForNewEntry(after: "b", in: entries), [])
        XCTAssertEqual(KeyValueGrouping.tagsForNewEntry(after: nil, in: entries), [])
    }

    func testReorderingIsOnlyAllowedWithoutSort() {
        XCTAssertTrue(KeyValueSort.none.allowsReordering)
        XCTAssertFalse(KeyValueSort.tag.allowsReordering)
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

        try store.updateKeyValueLayout(cheatsheetID: one, applicationID: appID, sort: .tag)
        XCTAssertEqual(sort(store, one), .tag)
        XCTAssertEqual(sort(store, two), KeyValueSort.none)

        try store.updateKeyValueLayout(cheatsheetID: one, applicationID: appID, showsTagColumn: true)
        XCTAssertEqual(sort(store, one), .tag)

        XCTAssertEqual(sort(try ShortcutStore(storageURL: url), one), .tag)

        let backup = dir.appendingPathComponent("backup.json")
        try store.exportBackup(to: backup)
        try store.updateKeyValueLayout(cheatsheetID: one, applicationID: appID, sort: KeyValueSort.none)
        try store.restoreBackup(from: backup)
        XCTAssertEqual(sort(store, one), .tag)
    }

    @MainActor
    func testChangingSortNeverReordersStoredEntries() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "A", bundleIdentifier: "com.example.sort2", symbolName: "app")
        let sheetID = try store.createKeyValueCheatsheet(name: "S", applicationID: appID)
        try store.saveShortcut(ShortcutItem(title: "T", keys: ["A"], tags: ["Zed", "Alpha"]), applicationID: appID)
        for (id, tags) in [("a", ["Alpha"]), ("b", []), ("c", ["Zed"])] {
            try store.saveKeyValueEntry(entry(id, tags), cheatsheetID: sheetID, applicationID: appID)
        }
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, sort: .tag)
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
        for (id, tags) in [("a", ["Docker"]), ("b", ["Git"]), ("c", ["Docker"])] {
            try store.saveKeyValueEntry(entry(id, tags), cheatsheetID: sheetID, applicationID: appID)
        }
        let session = KeyValueEditSession(store: store)
        let existing = store.application(id: appID)?.keyValueCheatsheets.first?.entries ?? []
        let newID = try XCTUnwrap(session.beginNew(
            cheatsheetID: sheetID, applicationID: appID, insertingAfter: "a",
            initialTags: KeyValueGrouping.tagsForNewEntry(after: "a", in: existing)
        ))
        session.draftKey = "new"
        XCTAssertTrue(session.save())
        let sheet = try XCTUnwrap(store.application(id: appID)?.keyValueCheatsheets.first)
        XCTAssertEqual(sheet.entries.first { $0.id == newID }?.tags, ["Docker"])
        let library = try XCTUnwrap(store.application(id: appID)?.tags)
        var sorted = sheet
        sorted.sort = .tag
        XCTAssertEqual(sorted.displayEntries(library: library).map(\.id), ["b", "a", newID, "c"])
    }

    @MainActor
    func testKeyboardNavigationFollowsGroupedOrderAndSyncsAcrossWindows() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "A", bundleIdentifier: "com.example.sort4", symbolName: "app")
        let sheetID = try store.createKeyValueCheatsheet(name: "S", applicationID: appID)
        try store.saveShortcut(ShortcutItem(title: "T", keys: ["A"], tags: ["Git", "Docker"]), applicationID: appID)
        for (id, tags) in [("a", ["Docker"]), ("b", ["Git"]), ("c", [])] {
            try store.saveKeyValueEntry(entry(id, tags), cheatsheetID: sheetID, applicationID: appID)
        }
        let main = TableKeyboardNavigation(store: store, applicationID: appID, editSession: nil, clipboardWriter: { _ in true })
        let pinned = TableKeyboardNavigation(store: store, applicationID: appID, editSession: nil, clipboardWriter: { _ in true })
        main.selectSheet(id: sheetID)
        pinned.selectSheet(id: sheetID)
        XCTAssertEqual(pinned.entries.map(\.id), ["a", "b", "c"])
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, sort: .tag)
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
        for (id, tags) in [("e1", ["Docker"]), ("e2", ["Git"]), ("e3", ["Docker"])] {
            try store.saveKeyValueEntry(entry(id, tags), cheatsheetID: kv, applicationID: appID)
        }
        try store.updateKeyValueLayout(cheatsheetID: kv, applicationID: appID, sort: .tag)
        contentNav.selectSheet(try XCTUnwrap(store.application(id: appID)?.sheets.first { $0.id == kv }), for: appID)

        let dashboard = DashboardView(
            store: store, contentNavigation: contentNav, editSession: editSession,
            onHotKeyChanged: { _ in }, clipboardWriter: { _ in true }
        )
        let hosted = HostedWindow(rootView: dashboard)
        defer { hosted.teardown() }
        let window = hosted.window
        XCTAssertTrue(hosted.waitUntilDashboardReady(), "Dashboard must install its key monitor and focus the sidebar.")
        hosted.sendKeyDown(keyCode: 124) // sidebar -> tabs
        XCTAssertTrue(HostedWindow.waitUntil { CmdNInsertTests.hasIdentifier("dashboard.tab-focused", in: window.contentView) })
        hosted.sendKeyDown(keyCode: 125) // tabs -> first displayed row (e2, the Git group)
        XCTAssertTrue(HostedWindow.waitUntil { CmdNInsertTests.hasIdentifier("key-value.cell-focused", in: window.contentView) })
        hosted.sendKeyDown(keyCode: 45, characters: "n", modifiers: .command)
        XCTAssertTrue(HostedWindow.waitUntil { editSession.isEditing })
        XCTAssertTrue(editSession.isNewEntry)
        XCTAssertEqual(editSession.insertionAnchorID, "e2")
        XCTAssertEqual(editSession.draftTags, ["Git"])
        editSession.draftKey = "fresh"
        XCTAssertTrue(editSession.save())
        let sheet = try XCTUnwrap(store.application(id: appID)?.keyValueCheatsheets.first { $0.id == kv })
        XCTAssertEqual(sheet.entries.map(\.key), ["e1", "e2", "fresh", "e3"])
        XCTAssertEqual(sheet.entries.first { $0.key == "fresh" }?.tags, ["Git"])
    }

    // MARK: Tag naming in stored data

    func testEntryAndSheetEncodeTagKeysAndLegacyDataStillDecodes() throws {
        let sheet = KeyValueCheatsheet(name: "S", entries: [entry("a", ["Docker"])], tagWidth: 120, showsTagColumn: true, sort: .tag)
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(sheet)) as? [String: Any])
        XCTAssertEqual(object["tagWidth"] as? Double, 120)
        XCTAssertEqual(object["showsTagColumn"] as? Bool, true)
        XCTAssertNil(object["labelWidth"])
        XCTAssertNil(object["showsLabelColumn"])
        let entries = try XCTUnwrap(object["entries"] as? [[String: Any]])
        XCTAssertEqual(entries.first?["tags"] as? [String], ["Docker"])
        XCTAssertNil(entries.first?["labels"])

        let legacy = Data(#"{"id":"s","name":"Old","entries":[{"id":"e","key":"k","value":"v"}]}"#.utf8)
        let decoded = try JSONDecoder().decode(KeyValueCheatsheet.self, from: legacy)
        XCTAssertEqual(decoded.entries.first?.tags, [])
        XCTAssertFalse(decoded.showsTagColumn)
        XCTAssertNil(decoded.tagWidth)
        XCTAssertEqual(decoded.sort, .none)
    }

    // MARK: One Sort menu per window

    @MainActor
    func testEachWindowShowsExactlyOneSortMenu() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let suite = "DashCues.SortMenu.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let contentNav = SharedContentNavigation(defaults: defaults)
        let appID = try store.addApplication(name: "Menu", bundleIdentifier: "com.example.sortmenu", symbolName: "terminal")
        try store.setPinned(true, applicationID: appID)
        let kv = try store.createSheet(kind: .keyValue, name: "Cmds", applicationID: appID)
        try store.saveKeyValueEntry(entry("e1", ["Docker"]), cheatsheetID: kv, applicationID: appID)
        contentNav.selectSheet(try XCTUnwrap(store.application(id: appID)?.sheets.first { $0.id == kv }), for: appID)

        // Main window.
        let dashboard = DashboardView(
            store: store, contentNavigation: contentNav, editSession: KeyValueEditSession(store: store),
            onHotKeyChanged: { _ in }, clipboardWriter: { _ in true }
        )
        let main = HostedWindow(rootView: dashboard)
        defer { main.teardown() }
        XCTAssertTrue(main.waitUntilDashboardReady())
        XCTAssertTrue(HostedWindow.waitUntil { sortMenuCount(in: main.window.contentView) >= 1 })
        HostedWindow.drain(0.2)
        XCTAssertEqual(sortMenuCount(in: main.window.contentView), 1,
                       "Main window must show exactly one Sort menu.")

        // Popover and pinned windows host the read-only Key-Value view.
        let readOnly = KeyValueCheatsheetView(
            store: store, contentNavigation: contentNav, applicationID: appID, sheetID: kv,
            onError: { _ in }, onCopySuccess: { _ in }, clipboardWriter: { _ in true }, isReadOnly: true
        )
        let compact = HostedWindow(rootView: readOnly, size: NSSize(width: 520, height: 400))
        defer { compact.teardown() }
        XCTAssertTrue(HostedWindow.waitUntil { sortMenuCount(in: compact.window.contentView) >= 1 })
        HostedWindow.drain(0.2)
        XCTAssertEqual(sortMenuCount(in: compact.window.contentView), 1,
                       "Popover / pinned window must show exactly one Sort menu.")
    }

    /// The Sort menu is a pop-up button whose selected item reads 「排序：…」.
    @MainActor
    private func sortMenuCount(in root: NSView?) -> Int {
        func count(_ view: NSView) -> Int {
            let own = (view as? NSPopUpButton)?.titleOfSelectedItem?.hasPrefix("排序") == true ? 1 : 0
            return own + view.subviews.reduce(0) { $0 + count($1) }
        }
        return root.map(count) ?? 0
    }
}
