@testable import DashCuesCore
import Foundation

/// Behavior checks for Key-Value 標籤 (labels) and the per-sheet 標籤欄 toggle (#107).
enum KeyValueLabelsSelfTest {
    private struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    @MainActor
    static func run(store _: ShortcutStore) throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-labels-\(UUID().uuidString)")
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
        // Legacy entries and sheets decode without labels and with the label column off.
        let entry = try JSONDecoder().decode(KeyValueEntry.self, from: Data(#"{"id":"e","key":"k","value":"v"}"#.utf8))
        try check(entry.labels.isEmpty, "Legacy entry should have no labels.")
        let sheet = try JSONDecoder().decode(
            AppSheet.self,
            from: Data(#"{"type":"keyValue","id":"s","name":"S","entries":[{"id":"e","key":"k","value":"v"}]}"#.utf8)
        )
        guard case .keyValue(let legacy) = sheet else { throw Failure(description: "Legacy sheet kind.") }
        try check(!legacy.showsLabelColumn && legacy.labelWidth == nil, "Legacy sheet should hide the label column.")
        try check(legacy.columnOrder == [.key, .value], "Legacy column order should be unchanged.")
        try check(legacy.entries[0].labels.isEmpty, "Legacy sheet entry should have no labels.")

        // Round trip keeps labels (normalized) and the toggle.
        var modern = KeyValueCheatsheet(name: "M", entries: [KeyValueEntry(id: "a", key: "k", value: "v", labels: ["A", "a", " B "])])
        modern.showsLabelColumn = true
        modern.labelWidth = 150
        let data = try JSONEncoder().encode(AppSheet.keyValue(modern))
        guard case .keyValue(let decoded) = try JSONDecoder().decode(AppSheet.self, from: data) else {
            throw Failure(description: "Round trip kind.")
        }
        try check(decoded.entries[0].labels == ["A", "B"], "Labels should round trip normalized.")
        try check(decoded.showsLabelColumn && decoded.labelWidth == 150, "Toggle and width should round trip.")
    }

    @MainActor
    private static func runStoreChecks(store: ShortcutStore, url: URL, directory: URL) throws {
        let appID = try store.addApplication(name: "Labels App", bundleIdentifier: "com.example.labels", symbolName: "app")
        let sheetID = try store.createKeyValueCheatsheet(name: "Cmds", applicationID: appID)
        let otherID = try store.createKeyValueCheatsheet(name: "Other", applicationID: appID)
        func app() -> ShortcutApplication? { store.application(id: appID) }
        func sheet(_ id: String) -> KeyValueCheatsheet? { app()?.keyValueCheatsheets.first { $0.id == id } }

        try check(sheet(sheetID)?.showsLabelColumn == false, "New sheet should hide the label column by default.")

        // Several labels per entry; spelling follows the app library; library grows.
        try store.saveShortcut(ShortcutItem(title: "T", keys: ["A"], tags: ["Git"]), applicationID: appID)
        let entry = KeyValueEntry(id: "e1", key: "k", value: "v", labels: ["git", "Docker", "Docker"])
        try store.saveKeyValueEntry(entry, cheatsheetID: sheetID, applicationID: appID)
        try check(sheet(sheetID)?.entries.first?.labels == ["Git", "Docker"], "Labels should use library spelling and be unique.")
        try check(app()?.tags.contains("Docker") == true, "Saved label should join the app library.")

        // Library rename / delete propagate to Key-Value entries.
        let current = app()
        func apply(_ edits: [TagEdit]) throws {
            try store.updateApplicationDetails(
                id: appID, name: current?.name ?? "", bundleIdentifier: current?.bundleIdentifier ?? "",
                symbolName: "app", tagEdits: edits
            )
        }
        try apply([TagEdit(original: "Git", name: "Version Control"), TagEdit(original: "Docker", name: "Docker")])
        try check(sheet(sheetID)?.entries.first?.labels == ["Version Control", "Docker"], "Rename did not update labels.")
        try apply([TagEdit(original: "Version Control", name: "Version Control")])
        try check(sheet(sheetID)?.entries.first?.labels == ["Version Control"], "Delete did not remove the label.")

        // Toggle, width and order are stored per sheet.
        try store.updateKeyValueLayout(
            cheatsheetID: sheetID, applicationID: appID,
            columnOrder: [.label, .key, .value], labelWidth: 180, showsLabelColumn: true
        )
        try check(sheet(sheetID)?.showsLabelColumn == true, "Toggle did not turn on.")
        try check(sheet(sheetID)?.labelWidth == 180 && sheet(sheetID)?.columnOrder == [.label, .key, .value], "Label layout was not saved.")
        try check(sheet(otherID)?.showsLabelColumn == false, "Toggle must be per sheet.")

        // Persistence and backup round trip keep labels and the toggle.
        let reopened = try ShortcutStore(storageURL: url)
        let reopenedSheet = reopened.application(id: appID)?.keyValueCheatsheets.first { $0.id == sheetID }
        try check(reopenedSheet?.showsLabelColumn == true && reopenedSheet?.entries.first?.labels == ["Version Control"], "Reopen lost label data.")
        let backup = directory.appendingPathComponent("backup.json")
        try store.exportBackup(to: backup)
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, showsLabelColumn: false)
        try store.restoreBackup(from: backup)
        try check(sheet(sheetID)?.showsLabelColumn == true && sheet(sheetID)?.entries.first?.labels == ["Version Control"], "Backup restore lost label data.")
    }

    private static func runLayoutChecks() throws {
        var layout = KeyValueTableLayout()
        try check(layout.visibleColumns == [.key, .value], "Label column should be hidden by default.")
        layout.showsLabelColumn = true
        try check(layout.visibleColumns == [.key, .value, .label], "Label column should follow key and value by default.")
        layout.columnOrder = [.label, .value, .key]
        try check(layout.visibleColumns == [.label, .value, .key], "Label column should honour reordering.")
        layout.showsLabelColumn = false
        try check(layout.visibleColumns == [.value, .key], "Hidden label column should not be visible.")

        let narrow = KeyValueTableLayout(showsLabelColumn: true, labelWidth: 10).resolvedColumnWidths(containerWidth: 100)
        let minW = KeyValueTableLayout.minColumnWidth
        try check(narrow[.label] == minW && narrow[.key] == minW && narrow[.value] == minW, "Every column keeps the minimum width.")
        let wide = KeyValueTableLayout(showsLabelColumn: true, labelWidth: 200).resolvedColumnWidths(containerWidth: 800)
        try check(wide[.label] == 200 && wide[.key] == 300 && wide[.value] == 300, "Unset columns share the remaining width.")
        let two = KeyValueTableLayout().resolvedColumnWidths(containerWidth: 500)
        try check(two[.label] == nil && two[.key] == 250, "Hidden label column must take no width.")

        let moved = KeyValueTableLayout(showsLabelColumn: true).reorderedColumns(moving: .label, onto: .key)
        try check(moved == [.label, .key, .value], "Dragging label onto key should place it first.")
    }

    @MainActor
    private static func makeSession() throws -> (KeyValueEditSession, ShortcutStore, String, String) {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-labels-s-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: directory.appendingPathComponent("shortcuts.json"))
        let appID = try store.addApplication(name: "Session Labels", bundleIdentifier: "com.example.sl", symbolName: "app")
        let sheetID = try store.createKeyValueCheatsheet(name: "Cmds", applicationID: appID)
        try store.saveShortcut(ShortcutItem(title: "S", keys: ["A"], tags: ["One", "Two"]), applicationID: appID)
        try store.saveKeyValueEntry(KeyValueEntry(id: "e", key: "k", value: "v"), cheatsheetID: sheetID, applicationID: appID)
        return (KeyValueEditSession(store: store), store, appID, sheetID)
    }

    @MainActor
    private static func runSessionChecks() throws {
        let (session, store, appID, sheetID) = try makeSession()
        func labels() -> [String] {
            store.application(id: appID)?.keyValueCheatsheets.first { $0.id == sheetID }?.entries.first?.labels ?? []
        }
        let entry = KeyValueEntry(id: "e", key: "k", value: "v")

        // Column off: labels cannot be edited.
        session.begin(entry: entry, column: .key, cheatsheetID: sheetID, applicationID: appID)
        try check(!session.canEditLabels, "Labels must not be editable while the column is hidden.")
        try check(!session.addLabel("One") && session.draftLabels.isEmpty, "Adding a label while hidden must be ignored.")
        session.cancel()

        // Column on: add several library labels, reject unknown, remove.
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, showsLabelColumn: true)
        session.begin(entry: entry, column: .label, cheatsheetID: sheetID, applicationID: appID)
        try check(session.canEditLabels && session.focusColumn == .label, "Label column should be editable and focusable when shown.")
        try check(session.addLabel("one") && session.addLabel("Two"), "Library labels should be addable.")
        try check(!session.addLabel("Nope"), "Labels outside the app library must be rejected.")
        try check(!session.addLabel("ONE"), "A label cannot be added twice.")
        try check(session.draftLabels == ["One", "Two"], "Draft labels should use library spelling.")
        try check(session.hasUnsavedChanges, "Label changes should count as unsaved.")
        session.removeLabel("One")
        try check(session.draftLabels == ["Two"], "Label was not removed from the draft.")
        try check(session.save() && labels() == ["Two"], "Saving did not persist labels.")

        // Cancel restores; hiding the column mid-edit keeps saved labels intact.
        session.begin(entry: KeyValueEntry(id: "e", key: "k", value: "v", labels: ["Two"]), column: .key, cheatsheetID: sheetID, applicationID: appID)
        _ = session.addLabel("One")
        session.cancel()
        try check(labels() == ["Two"], "Cancel should discard label edits.")
        session.begin(entry: KeyValueEntry(id: "e", key: "k", value: "v", labels: ["Two"]), column: .key, cheatsheetID: sheetID, applicationID: appID)
        _ = session.addLabel("One")
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, showsLabelColumn: false)
        session.draftKey = "k2"
        try check(session.save() && labels() == ["Two"], "Labels must not change once the column is hidden.")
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
        try check(nav.visibleColumns == [.key, .value], "Hidden label column must not be navigable.")
        _ = nav.handleTab(shift: false, control: false)
        _ = nav.handleTab(shift: false, control: false)
        try check(nav.selectedColumn == .key, "Tab should wrap between two columns.")

        // Shown: Tab / Shift-Tab include the label column in display order.
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, showsLabelColumn: true)
        try check(nav.visibleColumns == [.key, .value, .label], "Shown label column should be navigable.")
        _ = nav.handleTab(shift: false, control: false)
        _ = nav.handleTab(shift: false, control: false)
        try check(nav.selectedColumn == .label, "Tab should reach the label column.")
        _ = nav.handleTab(shift: false, control: false)
        try check(nav.selectedColumn == .key, "Tab should wrap past the label column.")
        _ = nav.handleTab(shift: true, control: false)
        try check(nav.selectedColumn == .label, "Shift-Tab should wrap backwards to the label column.")
        _ = nav.handleLeftArrow()
        try check(nav.selectedColumn == .value, "Left arrow should move to the previous visible column.")
        _ = nav.handleRightArrow()
        try check(nav.selectedColumn == .label, "Right arrow should move to the label column.")

        // Reordered: the label column moves with the order.
        try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, columnOrder: [.label, .key, .value])
        nav.selectedColumn = .label
        _ = nav.handleTab(shift: true, control: false)
        try check(nav.selectedColumn == .value, "Shift-Tab from a first label column should wrap to the last column.")

        // Copy and edit on the label column.
        try store.saveKeyValueEntry(KeyValueEntry(id: "e", key: "k", value: "v", labels: ["One", "Two"]), cheatsheetID: sheetID, applicationID: appID)
        nav.selectedRowIndex = 0
        nav.selectedColumn = .label
        try check(nav.handleCopy() && copied == "One, Two", "Copy on the label column should copy the joined labels.")
        try check(nav.handleEnter() && session.editingEntryID == "e" && session.focusColumn == .label, "Enter on the label column should edit labels.")
        session.cancel()
    }

    private static func check(_ condition: Bool, _ message: String) throws {
        guard condition else { throw Failure(description: message) }
    }
}
