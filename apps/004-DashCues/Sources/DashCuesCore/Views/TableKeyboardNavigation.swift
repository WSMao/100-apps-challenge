import AppKit
import Foundation
import SwiftUI

/// Layout helper calculating visible tabs and overflow menu tabs.
struct TabOverflowLayout {
    let visibleSheets: [AppSheet]
    let overflowSheets: [AppSheet]

    init(
        sheets: [AppSheet],
        availableWidth: CGFloat? = nil,
        maxVisible: Int = 4,
        selectedID: String?,
        isCompact: Bool = false
    ) {
        guard !sheets.isEmpty, maxVisible > 0 else {
            self.visibleSheets = sheets
            self.overflowSheets = []
            return
        }

        if let availableWidth, availableWidth > 0 {
            let spacing: CGFloat = 6
            let overflowButtonWidth: CGFloat = isCompact ? 36 : 46
            let allTabsWidth = sheets.reduce(CGFloat(0)) { $0 + Self.estimatedTabWidth(for: $1, isCompact: isCompact) }
                + CGFloat(max(0, sheets.count - 1)) * spacing

            if sheets.count <= maxVisible && allTabsWidth <= availableWidth {
                self.visibleSheets = sheets
                self.overflowSheets = []
                return
            }

            let budget = max(0, availableWidth - overflowButtonWidth - spacing)
            let selectedIndex = sheets.firstIndex(where: { $0.id == selectedID }) ?? 0
            let maxSlots = min(maxVisible, max(1, sheets.count - 1))

            var prefixCount = 0
            var usedWidth: CGFloat = 0
            for index in 0..<maxSlots {
                let width = Self.estimatedTabWidth(for: sheets[index], isCompact: isCompact)
                let nextWidth = prefixCount == 0 ? width : usedWidth + spacing + width
                if nextWidth <= budget {
                    usedWidth = nextWidth
                    prefixCount += 1
                } else {
                    break
                }
            }
            prefixCount = max(1, prefixCount)

            if selectedIndex < prefixCount {
                let visible = Array(sheets.prefix(prefixCount))
                self.visibleSheets = visible
                self.overflowSheets = sheets.filter { sheet in
                    !visible.contains { $0.id == sheet.id }
                }
            } else {
                let selectedSheet = sheets[selectedIndex]
                let selectedWidth = Self.estimatedTabWidth(for: selectedSheet, isCompact: isCompact)
                var visible: [AppSheet] = []
                var leadingWidth: CGFloat = 0
                let maxLeading = max(0, min(selectedIndex, maxSlots - 1))
                for index in 0..<maxLeading {
                    let width = Self.estimatedTabWidth(for: sheets[index], isCompact: isCompact)
                    let candidateLeading = visible.isEmpty ? width : leadingWidth + spacing + width
                    if candidateLeading + spacing + selectedWidth <= budget {
                        leadingWidth = candidateLeading
                        visible.append(sheets[index])
                    } else {
                        break
                    }
                }
                visible.append(selectedSheet)
                self.visibleSheets = visible
                self.overflowSheets = sheets.filter { sheet in
                    !visible.contains { $0.id == sheet.id }
                }
            }
            return
        }

        guard sheets.count > maxVisible else {
            self.visibleSheets = sheets
            self.overflowSheets = []
            return
        }

        let selectedIndex = sheets.firstIndex(where: { $0.id == selectedID }) ?? 0
        if selectedIndex < maxVisible {
            self.visibleSheets = Array(sheets.prefix(maxVisible))
            self.overflowSheets = Array(sheets.dropFirst(maxVisible))
        } else {
            // Selected sheet is outside initial prefix: make it visible in place of the last visible slot
            let prefixCount = maxVisible - 1
            var visible = Array(sheets.prefix(prefixCount))
            visible.append(sheets[selectedIndex])
            self.visibleSheets = visible
            self.overflowSheets = sheets.filter { sheet in
                !visible.contains { $0.id == sheet.id }
            }
        }
    }

    static func estimatedTabWidth(for sheet: AppSheet, isCompact: Bool = false) -> CGFloat {
        let fontSize = isCompact ? NSFont.smallSystemFontSize : NSFont.systemFontSize
        let font = NSFont.systemFont(ofSize: fontSize, weight: .regular)
        let textWidth = ceil((sheet.name as NSString).size(withAttributes: [.font: font]).width)
        let extra: CGFloat = isCompact ? 40 : 56
        return textWidth + extra
    }
}

/// Navigation mode focus and key events controller for sheet tabs and Key-Value table.
@MainActor
final class TableKeyboardNavigation: ObservableObject {
    enum FocusArea: Equatable {
        case sidebar
        case tabs
        case table
    }

    @Published var focusArea: FocusArea = .sidebar {
        didSet {
            updateAutoExpansion()
        }
    }
    @Published var selectedSheetID: String?
    @Published var selectedRowIndex: Int = 0 {
        didSet {
            updateAutoExpansion()
        }
    }
    @Published var selectedColumn: KeyValueColumn = .key
    @Published var isTextEditing: Bool = false
    @Published var expandedRowIDs = Set<String>()
    @Published var selectedEntryIDs = Set<String>()
    @Published var anchorRowIndex: Int?
    var onDeleteRequested: (() -> Void)?
    /// Cmd-N: returns true when a new row was started.
    var onAddRequested: (() -> Bool)?
    /// Identifies the view that installed `onAddRequested`, so a view that is being replaced
    /// (e.g. switching between two Key-Value sheets) cannot clear its successor's callback.
    var addRequestOwner: UUID?
    var onMoveFocusToShortcuts: (() -> Bool)?
    var onLeaveShortcuts: (() -> Void)?
    var onFocusSearch: (() -> Void)?
    var onMoveFocusToSearch: (() -> Bool)?
    var measuredTruncatableRowIDs: Set<String>?
    var isPinnedWindow = false

    private weak var store: ShortcutStore?
    let applicationID: String
    private weak var editSession: KeyValueEditSession?
    let clipboardWriter: (String) -> Bool
    var onCopyResult: ((Bool, String) -> Void)?

    init(
        store: ShortcutStore,
        applicationID: String,
        editSession: KeyValueEditSession?,
        clipboardWriter: @escaping (String) -> Bool
    ) {
        self.store = store
        self.applicationID = applicationID
        self.editSession = editSession
        self.clipboardWriter = clipboardWriter
        self.selectedSheetID = store.application(id: applicationID)?.sheets.first?.id
    }

    var application: ShortcutApplication? {
        store?.application(id: applicationID)
    }

    var sheets: [AppSheet] {
        application?.sheets ?? []
    }

    var currentSheet: AppSheet? {
        sheets.first { $0.id == selectedSheetID } ?? sheets.first
    }

    var currentKeyValueCheatsheet: KeyValueCheatsheet? {
        if case .keyValue(let sheet) = currentSheet { return sheet }
        return nil
    }

    var currentShortcutSheet: ShortcutSheet? {
        if case .shortcuts(let sheet) = currentSheet { return sheet }
        return nil
    }

    /// The current sheet's entries in the order they are shown (grouped when Sort is 標籤).
    var entries: [KeyValueEntry] {
        currentKeyValueCheatsheet?.displayEntries(library: application?.tags ?? []) ?? []
    }

    /// The columns currently shown in the table, in display order.
    var visibleColumns: [KeyValueColumn] {
        currentKeyValueCheatsheet?.layout.visibleColumns ?? KeyValueTableLayout.defaultOrder
    }

    /// Moves the selected column along the visible columns, wrapping around at either end.
    private func stepColumn(by offset: Int, wrapping: Bool) {
        let order = visibleColumns
        guard !order.isEmpty else { return }
        guard let index = order.firstIndex(of: selectedColumn) else {
            selectedColumn = order[0]
            return
        }
        let next = index + offset
        if wrapping {
            selectedColumn = order[(next + order.count) % order.count]
        } else if order.indices.contains(next) {
            selectedColumn = order[next]
        }
    }

    var selectedTabIndex: Int {
        sheets.firstIndex(where: { $0.id == selectedSheetID }) ?? 0
    }

    func selectSheet(id: String, entryID: String? = nil, rowIndex: Int? = nil) {
        guard sheets.contains(where: { $0.id == id }) else { return }
        selectedSheetID = id
        selectedRowIndex = rowIndex ?? 0
        selectedColumn = visibleColumns.first ?? .key
        if let entryID {
            selectedEntryIDs = [entryID]
            anchorRowIndex = rowIndex ?? 0
            focusArea = .table
        } else {
            selectedEntryIDs = []
            anchorRowIndex = nil
            if focusArea == .table {
                if let current = currentSheet {
                    if current.kind == .keyValue && entries.isEmpty {
                        focusArea = .tabs
                    } else if current.kind == .shortcuts && (currentShortcutSheet?.shortcuts.isEmpty ?? true) {
                        focusArea = .tabs
                    }
                }
            }
        }
    }

    func selectSheet(at index: Int) {
        guard index >= 0 && index < sheets.count else { return }
        selectSheet(id: sheets[index].id)
    }

    // 1–9 digit handling
    func handleNumberKey(_ digit: Int) -> Bool {
        guard !isFieldEditorFocused, !isTextInputActive(), digit >= 1 && digit <= 9 else { return false }
        let index = digit - 1
        guard index < sheets.count else { return false }
        selectSheet(at: index)
        return true
    }

    func isRowTruncatable(_ entry: KeyValueEntry) -> Bool {
        if entry.key.contains(where: \.isNewline) || entry.value.contains(where: \.isNewline) {
            return true
        }
        if let measured = measuredTruncatableRowIDs {
            return measured.contains(entry.id)
        }
        return entry.key.count > 24 || entry.value.count > 24
    }

    func updateAutoExpansion() {
        guard focusArea == .table, selectedRowIndex < entries.count else {
            if !expandedRowIDs.isEmpty {
                expandedRowIDs.removeAll()
            }
            return
        }
        let current = entries[selectedRowIndex]
        if isRowTruncatable(current) {
            if expandedRowIDs != [current.id] {
                expandedRowIDs = [current.id]
            }
        } else {
            if !expandedRowIDs.isEmpty {
                expandedRowIDs.removeAll()
            }
        }
    }

    // Right Arrow
    func handleRightArrow() -> Bool {
        guard !isTextEditing else { return false }
        switch focusArea {
        case .sidebar:
            focusArea = .tabs
            return true
        case .tabs:
            if selectedTabIndex + 1 < sheets.count {
                selectSheet(at: selectedTabIndex + 1)
            }
            return true
        case .table:
            if currentSheet?.kind == .shortcuts {
                return true
            }
            stepColumn(by: 1, wrapping: false)
            return true
        }
    }

    // Left Arrow
    func handleLeftArrow() -> Bool {
        guard !isTextEditing else { return false }
        switch focusArea {
        case .sidebar:
            return false
        case .tabs:
            if selectedTabIndex > 0 {
                selectSheet(at: selectedTabIndex - 1)
            } else if !isPinnedWindow {
                focusArea = .sidebar
            }
            return true
        case .table:
            if currentSheet?.kind == .shortcuts {
                return true
            }
            stepColumn(by: -1, wrapping: false)
            return true
        }
    }

    // Esc
    func handleEscape() -> Bool {
        guard !isFieldEditorFocused else { return false }
        switch focusArea {
        case .table:
            focusArea = .tabs
            selectedEntryIDs = []
            anchorRowIndex = nil
            onLeaveShortcuts?()
            return true
        case .tabs:
            if !isPinnedWindow {
                focusArea = .sidebar
            }
            return true
        case .sidebar:
            return false
        }
    }

    // Down Arrow
    func handleDownArrow(extend: Bool = false) -> Bool {
        guard !isTextEditing else { return false }
        switch focusArea {
        case .sidebar:
            return false
        case .tabs:
            if let onMoveFocusToSearch, onMoveFocusToSearch() {
                return true
            }
            if currentSheet?.kind == .shortcuts {
                if let onMoveFocusToShortcuts {
                    if onMoveFocusToShortcuts() {
                        focusArea = .table
                        return true
                    }
                    return false
                }
                guard let sheet = currentShortcutSheet, !sheet.shortcuts.isEmpty else {
                    return false
                }
                focusArea = .table
                return true
            }
            if entries.isEmpty {
                return false
            }
            focusArea = .table
            selectedRowIndex = 0
            anchorRowIndex = 0
            selectedColumn = visibleColumns.first ?? .key
            selectedEntryIDs = entries.first.map { [$0.id] } ?? []
            return true
        case .table:
            guard selectedRowIndex + 1 < entries.count else { return true }
            selectedRowIndex += 1
            if extend {
                let anchor = anchorRowIndex ?? (selectedRowIndex - 1)
                anchorRowIndex = anchor
                let low = min(anchor, selectedRowIndex)
                let high = max(anchor, selectedRowIndex)
                selectedEntryIDs = Set(entries[low...high].map(\.id))
            } else {
                anchorRowIndex = selectedRowIndex
                selectedEntryIDs = [entries[selectedRowIndex].id]
            }
            return true
        }
    }

    // Up Arrow
    func handleUpArrow(extend: Bool = false) -> Bool {
        guard !isTextEditing else { return false }
        switch focusArea {
        case .sidebar:
            return false
        case .tabs:
            return false
        case .table:
            if currentSheet?.kind == .shortcuts {
                focusArea = .tabs
                return true
            }
            if selectedRowIndex > 0 {
                selectedRowIndex -= 1
                if extend {
                    let anchor = anchorRowIndex ?? (selectedRowIndex + 1)
                    anchorRowIndex = anchor
                    let low = min(anchor, selectedRowIndex)
                    let high = max(anchor, selectedRowIndex)
                    selectedEntryIDs = Set(entries[low...high].map(\.id))
                } else {
                    anchorRowIndex = selectedRowIndex
                    selectedEntryIDs = [entries[selectedRowIndex].id]
                }
                return true
            } else {
                if !extend {
                    focusArea = .tabs
                    selectedEntryIDs = []
                    anchorRowIndex = nil
                }
                return true
            }
        }
    }

    // Tab / Shift-Tab / Ctrl-Tab
    func handleTab(shift: Bool, control: Bool) -> Bool {
        guard !isTextEditing, focusArea == .table else { return false }
        if control {
            focusArea = .tabs
            return true
        }
        guard visibleColumns.count >= 2 else { return false }
        stepColumn(by: shift ? -1 : 1, wrapping: true)
        return true
    }

    // Cmd-C
    func handleCopy() -> Bool {
        guard !isTextEditing, editSession?.isEditing != true, focusArea == .table, selectedRowIndex < entries.count else { return false }
        let entry = entries[selectedRowIndex]
        let text: String
        switch selectedColumn {
        case .key: text = entry.key
        case .value: text = entry.value
        case .tag: text = entry.tags.joined(separator: ", ")
        }
        let fieldName = selectedColumn.title
        let success = clipboardWriter(text)
        onCopyResult?(success, fieldName)
        return success
    }

    // Enter
    func handleEnter() -> Bool {
        guard !isFieldEditorFocused, focusArea == .table, selectedRowIndex < entries.count else { return false }
        if editSession == nil {
            let entryID = entries[selectedRowIndex].id
            if expandedRowIDs.contains(entryID) {
                expandedRowIDs.remove(entryID)
            } else {
                expandedRowIDs.insert(entryID)
            }
            return true
        }
        guard let sheet = currentKeyValueCheatsheet, let editSession else { return false }
        let entry = entries[selectedRowIndex]
        let editCol = KeyValueEditSession.Column(selectedColumn)
        editSession.begin(entry: entry, column: editCol, cheatsheetID: sheet.id, applicationID: applicationID)
        return true
    }

    var isFieldEditorFocused: Bool {
        if isTextEditing { return true }
        if editSession?.isEditing == true { return true }
        if isTextInputActive() { return true }
        if let responder = NSApplication.shared.keyWindow?.firstResponder, responder is NSTextView {
            return true
        }
        return false
    }

    // Unified key handler for NSEvent
    func consumes(keyDown event: NSEvent) -> Bool {
        if isFieldEditorFocused || isTextInputActive(in: event.window) { return false }
        let window = event.window ?? NSApplication.shared.keyWindow
        if let window {
            if window.attachedSheet != nil || window.sheetParent != nil {
                return false
            }
            if window.firstResponder is NSTextView || window.firstResponder is NSTextField {
                return false
            }
        }

        let flags = event.modifierFlags.intersection([.command, .option, .control, .shift])

        // Cmd-F (Focus Sheet Search)
        if flags == .command && event.charactersIgnoringModifiers?.lowercased() == "f" {
            if let onFocusSearch {
                onFocusSearch()
                return true
            }
        }

        // Cmd-N (main window only; an existing but empty sheet responds, "no sheet" and pinned windows do not)
        if flags == .command && event.charactersIgnoringModifiers?.lowercased() == "n" {
            guard !isPinnedWindow, currentKeyValueCheatsheet != nil,
                  !(window is NSPanel), editSession?.isEditing != true else { return false }
            return onAddRequested?() ?? false
        }

        // Cmd-C
        if flags == .command && event.charactersIgnoringModifiers?.lowercased() == "c" {
            return handleCopy()
        }

        // Cmd-A (Select All rows in table)
        if flags == .command && event.charactersIgnoringModifiers?.lowercased() == "a" {
            if focusArea == .table && !entries.isEmpty && editSession?.isEditing != true {
                selectedEntryIDs = Set(entries.map(\.id))
                return true
            }
        }

        // Ctrl-Tab / Ctrl-Shift-Tab
        if (flags == .control || flags == [.control, .shift]) && event.keyCode == 48 {
            return handleTab(shift: flags.contains(.shift), control: true)
        }

        // Tab / Shift-Tab
        if (flags == [] || flags == .shift) && event.keyCode == 48 {
            return handleTab(shift: flags.contains(.shift), control: false)
        }

        // Down / Up Arrow (support Shift for multi-select range)
        if (flags == [] || flags == .shift) && (event.keyCode == 125 || event.keyCode == 126) {
            let extend = flags.contains(.shift)
            return event.keyCode == 125 ? handleDownArrow(extend: extend) : handleUpArrow(extend: extend)
        }

        // Delete / Backspace (keyCode 51, 117)
        if flags == [] && (event.keyCode == 51 || event.keyCode == 117) {
            if focusArea == .table && !selectedEntryIDs.isEmpty && editSession?.isEditing != true {
                onDeleteRequested?()
                return true
            }
            return false
        }

        // Unmodified keys:
        guard flags == [] else { return false }

        // Digits 1-9
        if let chars = event.characters, chars.count == 1,
           let digit = Int(chars), digit >= 1 && digit <= 9 {
            return handleNumberKey(digit)
        }

        switch event.keyCode {
        case 53:  // Esc
            return handleEscape()
        case 123: // Left Arrow
            return handleLeftArrow()
        case 124: // Right Arrow
            return handleRightArrow()
        case 36:  // Enter
            return handleEnter()
        default:
            return false
        }
    }
}
