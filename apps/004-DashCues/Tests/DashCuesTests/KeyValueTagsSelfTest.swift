@testable import DashCuesCore
import Foundation

/// Behavior checks for Key-Value 標籤 (tags) and the per-sheet 標籤欄 toggle (#107).
enum KeyValueTagsSelfTest {
    private struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    @MainActor
    static func run(store _: ShortcutStore) throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-tags-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("shortcuts.json")
        let store = try ShortcutStore(storageURL: url)

        try runDecodingChecks()
        try runStoreChecks(store: store, url: url, directory: directory)
        try runLayoutChecks()
        try runSessionChecks()
        try runNavigationChecks()
    }

    private static func runDecodingChecks() throws {
        // Legacy entries and sheets decode without tags and with the tag column off.
        let entry = try JSONDecoder().decode(KeyValueEntry.self, from: Data(#"{"id":"e","key":"k","value":"v"}"#.utf8))
        try check(entry.tags.isEmpty, "Legacy entry should have no tags.")
        let sheet = try JSONDecoder().decode(
            AppSheet.self,
            from: Data(#"{"type":"keyValue","id":"s","name":"S","entries":[{"id":"e","key":"k","value":"v"}]}"#.utf8)
        )
        guard case .keyValue(let legacy) = sheet else { throw Failure(description: "Legacy sheet kind.") }
        try check(!legacy.showsTagColumn && legacy.tagWidth == nil, "Legacy sheet should hide the tag column.")
        try check(legacy.columnOrder == [.key, .value], "Legacy column order should be unchanged.")
        try check(legacy.entries[0].tags.isEmpty, "Legacy sheet entry should have no tags.")

        // Round trip keeps tags (normalized) and the toggle.
        var modern = KeyValueCheatsheet(name: "M", entries: [KeyValueEntry(id: "a", key: "k", value: "v", tags: ["A", "a", " B "])])
        modern.showsTagColumn = true
        modern.tagWidth = 150
        let data = try JSONEncoder().encode(AppSheet.keyValue(modern))
        guard case .keyValue(let decoded) = try JSONDecoder().decode(AppSheet.self, from: data) else {
            throw Failure(description: "Round trip kind.")
        }
        try check(decoded.entries[0].tags == ["A", "B"], "Tags should round trip normalized.")
        try check(decoded.showsTagColumn && decoded.tagWidth == 150, "Toggle and width should round trip.")
    }

    @MainActor
    private static func runStoreChecks(store: ShortcutStore, url: URL, directory: URL) throws {
        let appID = try store.addApplication(name: "Tags App", bundleIdentifier: "com.example.tags", symbolName: "app")
        let sheetID = try store.createKeyValueCheatsheet(name: "Cmds", applicationID: appID)
        let otherID = try store.createKeyValueCheatsheet(name: "Other", applicationID: appID)
        func app() -> ShortcutApplication? { store.application(id: appID) }
        func sheet(_ id: String) -> KeyValueCheatsheet? { app()?.keyValueCheatsheets.first { $0.id == id } }

        try check(sheet(sheetID)?.showsTagColumn == false, "New sheet should hide the tag column by default.")

        // Several tags per entry; spelling follows the app library; library grows.
        try store.saveShortcut(ShortcutItem(title: "T", keys: ["A"], tags: ["Git"]), applicationID: appID)
        let entry = KeyValueEntry(id: "e1", key: "k", value: "v", tags: ["git", "Docker", "Docker"])
        try store.saveKeyValueEntry(entry, cheatsheetID: sheetID, applicationID: appID)
        try check(sheet(sheetID)?.entries.first?.tags == ["Git", "Docker"], "Tags should use library spelling and be unique.")
        try check(app()?.tags.contains("Docker") == true, "Saved tag should join the app library.")

        // Library rename / delete propagate to Key-Value entries.
        let current = app()
        func apply(_ edits: [TagEdit]) throws {
            try store.updateApplicationDetails(
                id: appID, name: current?.name ?? "", bundleIdentifier: current?.bundleIdentifier ?? "",
                symbolName: "app", tagEdits: edits
            )
        }
        try apply([TagEdit(original: "Git", name: "Version Control"), TagEdit(original: "Docker", name: "Docker")])
        try check(sheet(sheetID)?.entries.first?.tags == ["Version Control", "Docker"], "Rename did not update tags.")
        try apply([TagEdit(original: "Version Control", name: "Version Control")])
        try check(sheet(sheetID)?.entries.first?.tags == ["Version Control"], "Delete did not remove the tag.")

        // Toggle, width and order are stored per sheet.
        try store.updateKeyValueLayout(
            cheatsheetID: sheetID, applicationID: appID,
            columnOrder: [.tag, .key, .value], tagWidth: 180, showsTagColumn: true
        )
        try check(sheet(sheetID)?.showsTagColumn == true, "Toggle did not turn on.")
        try check(sheet(sheetID)?.tagWidth == 180 && sheet(sheetID)?.columnOrder == [.tag, .key, .value], "Tag layout was not saved.")
        try check(sheet(otherID)?.showsTagColumn == false, "Toggle must be per sheet.")

        // Persistence and backup round trip keep tags and the toggle.
        let reopened = try ShortcutStore(storageURL: url)
        let reopenedSheet = reopened.application(id: appID)?.keyValueCheatsheets.first { $0.id == sheetID }
        try check(reopenedSheet?.showsTagColumn == true && reopenedSheet?.entries.first?.tags == ["Version Control"], "Reopen lost tag data.")
        let backup = directory.appendingPathComponent("backup.json")
        try store.exportBackup(to: backup)
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, showsTagColumn: false)
        try store.restoreBackup(from: backup)
        try check(sheet(sheetID)?.showsTagColumn == true && sheet(sheetID)?.entries.first?.tags == ["Version Control"], "Backup restore lost tag data.")
    }

    private static func runLayoutChecks() throws {
        var layout = KeyValueTableLayout()
        try check(layout.visibleColumns == [.key, .value], "Tag column should be hidden by default.")
        layout.showsTagColumn = true
        try check(layout.visibleColumns == [.key, .value, .tag], "Tag column should follow key and value by default.")
        layout.columnOrder = [.tag, .value, .key]
        try check(layout.visibleColumns == [.tag, .value, .key], "Tag column should honour reordering.")
        layout.showsTagColumn = false
        try check(layout.visibleColumns == [.value, .key], "Hidden tag column should not be visible.")

        let narrow = KeyValueTableLayout(showsTagColumn: true, tagWidth: 10).resolvedColumnWidths(containerWidth: 100)
        let minW = KeyValueTableLayout.minColumnWidth
        try check(narrow[.tag] == minW && narrow[.key] == minW && narrow[.value] == minW, "Every column keeps the minimum width.")
        let wide = KeyValueTableLayout(showsTagColumn: true, tagWidth: 200).resolvedColumnWidths(containerWidth: 800)
        try check(wide[.tag] == 200 && wide[.key] == 300 && wide[.value] == 300, "Unset columns share the remaining width.")
        let two = KeyValueTableLayout().resolvedColumnWidths(containerWidth: 500)
        try check(two[.tag] == nil && two[.key] == 250, "Hidden tag column must take no width.")

        let moved = KeyValueTableLayout(showsTagColumn: true).reorderedColumns(moving: .tag, onto: .key)
        try check(moved == [.tag, .key, .value], "Dragging tag onto key should place it first.")
    }

    @MainActor
    private static func makeSession() throws -> (KeyValueEditSession, ShortcutStore, String, String) {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-tags-s-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: directory.appendingPathComponent("shortcuts.json"))
        let appID = try store.addApplication(name: "Session Tags", bundleIdentifier: "com.example.sl", symbolName: "app")
        let sheetID = try store.createKeyValueCheatsheet(name: "Cmds", applicationID: appID)
        try store.saveShortcut(ShortcutItem(title: "S", keys: ["A"], tags: ["One", "Two"]), applicationID: appID)
        try store.saveKeyValueEntry(KeyValueEntry(id: "e", key: "k", value: "v"), cheatsheetID: sheetID, applicationID: appID)
        return (KeyValueEditSession(store: store), store, appID, sheetID)
    }

    @MainActor
    private static func runSessionChecks() throws {
        let (session, store, appID, sheetID) = try makeSession()
        func tags() -> [String] {
            store.application(id: appID)?.keyValueCheatsheets.first { $0.id == sheetID }?.entries.first?.tags ?? []
        }
        let entry = KeyValueEntry(id: "e", key: "k", value: "v")

        // Column off: tags cannot be edited.
        session.begin(entry: entry, column: .key, cheatsheetID: sheetID, applicationID: appID)
        try check(!session.canEditTags, "Tags must not be editable while the column is hidden.")
        try check(!session.addTag("One") && session.draftTags.isEmpty, "Adding a tag while hidden must be ignored.")
        session.cancel()

        // Column on: add several library tags, reject unknown, remove.
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, showsTagColumn: true)
        session.begin(entry: entry, column: .tag, cheatsheetID: sheetID, applicationID: appID)
        try check(session.canEditTags && session.focusColumn == .tag, "Tag column should be editable and focusable when shown.")
        try check(session.addTag("one") && session.addTag("Two"), "Library tags should be addable.")
        try check(!session.addTag("Nope"), "Tags outside the app library must be rejected.")
        try check(!session.addTag("ONE"), "A tag cannot be added twice.")
        try check(session.draftTags == ["One", "Two"], "Draft tags should use library spelling.")
        try check(session.hasUnsavedChanges, "Tag changes should count as unsaved.")
        session.removeTag("One")
        try check(session.draftTags == ["Two"], "Tag was not removed from the draft.")
        try check(session.save() && tags() == ["Two"], "Saving did not persist tags.")

        // Cancel restores; hiding the column mid-edit keeps saved tags intact.
        session.begin(entry: KeyValueEntry(id: "e", key: "k", value: "v", tags: ["Two"]), column: .key, cheatsheetID: sheetID, applicationID: appID)
        _ = session.addTag("One")
        session.cancel()
        try check(tags() == ["Two"], "Cancel should discard tag edits.")
        session.begin(entry: KeyValueEntry(id: "e", key: "k", value: "v", tags: ["Two"]), column: .key, cheatsheetID: sheetID, applicationID: appID)
        _ = session.addTag("One")
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, showsTagColumn: false)
        session.draftKey = "k2"
        try check(session.save() && tags() == ["Two"], "Tags must not change once the column is hidden.")
    }

    @MainActor
    private static func runNavigationChecks() throws {
        let (session, store, appID, sheetID) = try makeSession()
        var copied = ""
        let nav = TableKeyboardNavigation(store: store, applicationID: appID, editSession: session, clipboardWriter: { copied = $0; return true })
        nav.selectSheet(id: sheetID)
        nav.focusArea = .table
        nav.selectedColumn = .key

        // Hidden: Tab only cycles key/value.
        try check(nav.visibleColumns == [.key, .value], "Hidden tag column must not be navigable.")
        _ = nav.handleTab(shift: false, control: false)
        _ = nav.handleTab(shift: false, control: false)
        try check(nav.selectedColumn == .key, "Tab should wrap between two columns.")

        // Shown: Tab / Shift-Tab include the tag column in display order.
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, showsTagColumn: true)
        try check(nav.visibleColumns == [.key, .value, .tag], "Shown tag column should be navigable.")
        _ = nav.handleTab(shift: false, control: false)
        _ = nav.handleTab(shift: false, control: false)
        try check(nav.selectedColumn == .tag, "Tab should reach the tag column.")
        _ = nav.handleTab(shift: false, control: false)
        try check(nav.selectedColumn == .key, "Tab should wrap past the tag column.")
        _ = nav.handleTab(shift: true, control: false)
        try check(nav.selectedColumn == .tag, "Shift-Tab should wrap backwards to the tag column.")
        _ = nav.handleLeftArrow()
        try check(nav.selectedColumn == .value, "Left arrow should move to the previous visible column.")
        _ = nav.handleRightArrow()
        try check(nav.selectedColumn == .tag, "Right arrow should move to the tag column.")

        // Reordered: the tag column moves with the order.
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, columnOrder: [.tag, .key, .value])
        nav.selectedColumn = .tag
        _ = nav.handleTab(shift: true, control: false)
        try check(nav.selectedColumn == .value, "Shift-Tab from a first tag column should wrap to the last column.")

        // Copy and edit on the tag column.
        try store.saveKeyValueEntry(KeyValueEntry(id: "e", key: "k", value: "v", tags: ["One", "Two"]), cheatsheetID: sheetID, applicationID: appID)
        nav.selectedRowIndex = 0
        nav.selectedColumn = .tag
        try check(nav.handleCopy() && copied == "One, Two", "Copy on the tag column should copy the joined tags.")
        try check(nav.handleEnter() && session.editingEntryID == "e" && session.focusColumn == .tag, "Enter on the tag column should edit tags.")
        session.cancel()
    }

    private static func check(_ condition: Bool, _ message: String) throws {
        guard condition else { throw Failure(description: message) }
    }
}
