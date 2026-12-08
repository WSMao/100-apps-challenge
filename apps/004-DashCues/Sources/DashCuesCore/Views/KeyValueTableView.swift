import AppKit
import Combine
import SwiftUI
import UniformTypeIdentifiers

enum DropInsertionEdge: Equatable, Sendable {
    case top
    case bottom
}

struct DropInsertionTarget: Equatable {
    let entryID: String
    let edge: DropInsertionEdge
}

/// Key-Value table (Key, Value and an optional 標籤 column) with single-click expansion, per-cell copy,
/// column reordering, resizing, and inline editing.
struct KeyValueTableView: View {
    let cheatsheetID: String
    let applicationID: String
    /// Entries in display order (grouped order when `groups` is set).
    let entries: [KeyValueEntry]
    /// The 標籤 groups to draw when Sort is 標籤; nil shows one flat list.
    var groups: [KeyValueGroup]? = nil
    var layout: KeyValueTableLayout = KeyValueTableLayout()
    @ObservedObject var session: KeyValueEditSession
    @Binding var expandedEntryIDs: Set<String>
    let onCopy: (String, String) -> Bool
    var onDelete: ((KeyValueEntry) -> Void)? = nil
    var onDeleteEntries: ((Set<String>) -> Void)? = nil
    let onMove: (String, String, DropInsertionEdge) -> Void
    var onUpdateLayout: (KeyValueTableLayout) -> Void = { _ in }
    var navigation: TableKeyboardNavigation? = nil
    var isReadOnly: Bool = false
    var jumpHighlightID: String? = nil
    var scrollToEntryID: String? = nil

    @State private var selection = Set<String>()
    @State private var anchorIndex: Int?
    @State private var requestsDeleteConfirmation = false
    @State private var dropTarget: DropInsertionTarget?
    @State private var draggedEntryID: String?
    @State private var copiedCell: CopiedCell?
    @State private var dragWidths: [KeyValueColumn: Double]?
    @State private var initialDragWidths: [KeyValueColumn: Double]?
    @State private var navigationChangeToken = 0
    @State private var revealKeyCellEntryID: String?
    @State private var revealViews = RevealViewRegistry()

    private typealias Widths = [KeyValueColumn: Double]

    private struct CopiedCell: Equatable {
        let entryID: String
        let column: KeyValueEditSession.Column
    }

    private var showsNewRow: Bool {
        session.isNewEntry && session.editingEntryID != nil
    }

    private var columns: [KeyValueColumn] {
        layout.visibleColumns
    }

    private var navigationPublisher: AnyPublisher<Void, Never> {
        if let navigation {
            return navigation.objectWillChange.map { _ in () }.eraseToAnyPublisher()
        }
        return Empty<Void, Never>().eraseToAnyPublisher()
    }

    /// The stored layout with the given widths applied to its columns.
    private func layout(applying widths: Widths) -> KeyValueTableLayout {
        var result = layout
        for (column, width) in widths {
            switch column {
            case .key: result.keyWidth = width
            case .value: result.valueWidth = width
            case .tag: result.tagWidth = width
            }
        }
        return result
    }

    var body: some View {
        let _ = navigationChangeToken
        GeometryReader { geometry in
            let minW = KeyValueTableLayout.minColumnWidth
            let availableWidth = max(geometry.size.width - 2, minW * Double(columns.count))
            let widths = layout(applying: dragWidths ?? [:]).resolvedColumnWidths(containerWidth: availableWidth)
            let truncatableIDs = computeTruncatableEntryIDs(widths: widths)
            let _ = syncTruncatableIDs(truncatableIDs)
            let totalTableWidth = widths.values.reduce(0, +) + 1
            let scrollAxes: Axis.Set = [.horizontal, .vertical]

            VStack(spacing: 0) {
                ScrollViewReader { proxy in
                    ScrollView(scrollAxes) {
                        VStack(alignment: .leading, spacing: 0) {
                            header(widths: widths)
                            Divider()
                            VStack(alignment: .leading, spacing: 0) {
                                if let groups = displayGroups(groups) {
                                    ForEach(groups) { group in
                                        groupBox(group, widths: widths)
                                    }
                                } else {
                                    entryRows(entries, widths: widths)
                                    if showsUnanchoredNewRow, let id = session.editingEntryID {
                                        editingRow(id: id, widths: widths)
                                        Divider()
                                    }
                                }
                            }
                        }
                        .frame(width: max(totalTableWidth, geometry.size.width), alignment: .leading)
                        .coordinateSpace(name: "key-value-table")
                    }
                    .onChange(of: revealKeyCellEntryID) { id in
                        guard let id else { return }
                        DispatchQueue.main.async {
                            revealCell("key-cell-\(id)")
                            revealKeyCellEntryID = nil
                        }
                    }
                    .onChange(of: scrollToEntryID) { id in
                        if let id {
                            DispatchQueue.main.async {
                                withAnimation {
                                    proxy.scrollTo(id, anchor: .center)
                                }
                            }
                        }
                    }
                    .onChange(of: navigation?.selectedRowIndex) { _ in
                        revealFocusedCell()
                    }
                    .onChange(of: navigation?.selectedColumn) { _ in
                        revealFocusedCell()
                    }
                    .onAppear {
                        if let id = scrollToEntryID {
                            DispatchQueue.main.async {
                                withAnimation {
                                    proxy.scrollTo(id, anchor: .center)
                                }
                            }
                        }
                    }
                }

                if layout.sort == .tag && !isReadOnly {
                    Divider()
                    Text(KeyValueSort.reorderDisabledHint)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .accessibilityIdentifier("key-value.reorder-disabled-hint")
                }

                if !selection.isEmpty && !isReadOnly {
                    Divider()
                    HStack {
                        Spacer()
                        Button {
                            requestsDeleteConfirmation = true
                        } label: {
                            Image(systemName: "trash")
                                .foregroundStyle(.red)
                        }
                        .buttonStyle(.borderless)
                        .help("刪除選取的項目")
                        .accessibilityLabel("刪除選取的項目")
                        .accessibilityIdentifier("key-value.delete-selected")
                    }
                    .padding(8)
                }
            }
            .accessibilityIdentifier("key-value.entries")
            .onAppear {
                if let nav = navigation {
                    nav.onDeleteRequested = {
                        if !selection.isEmpty {
                            requestsDeleteConfirmation = true
                        }
                    }
                    if !nav.selectedEntryIDs.isEmpty {
                        selection = nav.selectedEntryIDs
                    }
                }
            }
            .onReceive(navigationPublisher) { _ in
                navigationChangeToken &+= 1
                if let expanded = navigation?.expandedRowIDs, expanded != expandedEntryIDs {
                    expandedEntryIDs = expanded
                }
                if let nav = navigation, nav.selectedEntryIDs != selection {
                    selection = nav.selectedEntryIDs
                }
            }
            .onChange(of: navigation?.expandedRowIDs) { expanded in
                if let expanded, expanded != expandedEntryIDs {
                    expandedEntryIDs = expanded
                }
            }
            .onChange(of: navigation?.selectedEntryIDs) { newSelection in
                if let newSelection, newSelection != selection {
                    selection = newSelection
                }
            }
            .alert(
                selection.count > 1 ? "刪除 \(selection.count) 個項目？" : "刪除這個項目？",
                isPresented: $requestsDeleteConfirmation
            ) {
                Button("刪除", role: .destructive) {
                    confirmDelete()
                }
                Button("取消", role: .cancel) {}
            } message: {
                Text("此操作無法復原。")
            }
        }
        .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(nsColor: .separatorColor)))
        .accessibilityIdentifier("key-value.table")
    }

    /// The new-row editor goes at the end when it has no anchor row to follow.
    private var showsUnanchoredNewRow: Bool {
        showsNewRow && !entries.contains(where: { $0.id == session.insertionAnchorID })
    }

    /// The groups to draw; an unanchored new entry needs a 未分類 group at the end to sit in.
    private func displayGroups(_ groups: [KeyValueGroup]?) -> [KeyValueGroup]? {
        guard var groups else { return nil }
        if showsUnanchoredNewRow, groups.last?.tag != nil || groups.isEmpty {
            groups.append(KeyValueGroup(tag: nil, entries: []))
        }
        return groups
    }

    @ViewBuilder
    private func entryRows(_ list: [KeyValueEntry], widths: Widths) -> some View {
        ForEach(list) { entry in
            row(entry, widths: widths, index: entries.firstIndex(where: { $0.id == entry.id }) ?? 0)
            Divider()
            if showsNewRow, session.insertionAnchorID == entry.id, let id = session.editingEntryID {
                editingRow(id: id, widths: widths)
                Divider()
            }
        }
    }

    private func groupBox(_ group: KeyValueGroup, widths: Widths) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(group.title)
                .font(.subheadline.weight(.semibold))
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("key-value.group-title.\(group.title)")
            Divider()
            entryRows(group.entries, widths: widths)
            if group.tag == nil, showsUnanchoredNewRow, let id = session.editingEntryID {
                editingRow(id: id, widths: widths)
                Divider()
            }
        }
        .overlay(Rectangle().stroke(Color(nsColor: .separatorColor), lineWidth: 1))
        .padding(.vertical, 6)
        .accessibilityIdentifier("key-value.group.\(group.title)")
    }

    private func header(widths: Widths) -> some View {
        HStack(spacing: 0) {
            ForEach(Array(columns.enumerated()), id: \.element) { index, column in
                if index > 0 {
                    separatorView(leftIndex: index - 1, widths: widths)
                }
                headerCell(for: column, width: widths[column] ?? KeyValueTableLayout.minColumnWidth)
            }
        }
        .font(.caption.weight(.semibold))
        .foregroundStyle(.secondary)
        .frame(height: 32)
    }

    private func headerCell(for column: KeyValueColumn, width: Double) -> some View {
        Text(column.title)
            .padding(10)
            .frame(width: width, alignment: .leading)
            .accessibilityIdentifier("key-value.header-\(column.rawValue)")
            .draggable(column.rawValue)
            .dropDestination(for: String.self) { draggedColumns, _ in
                guard let draggedRaw = draggedColumns.first,
                      let draggedCol = KeyValueColumn(rawValue: draggedRaw),
                      draggedCol != column,
                      columns.contains(draggedCol) else { return false }
                var updated = layout
                updated.columnOrder = layout.reorderedColumns(moving: draggedCol, onto: column)
                onUpdateLayout(updated)
                return true
            }
    }

    private func separatorView(leftIndex: Int, widths: Widths) -> some View {
        Divider()
            .frame(width: 1)
            .overlay {
                Color.clear
                    .frame(width: 9)
                    .contentShape(Rectangle())
                    .gesture(
                        DragGesture(minimumDistance: 1, coordinateSpace: .named("key-value-table"))
                            .onChanged { value in
                                handleSeparatorDrag(leftIndex: leftIndex, translation: value.translation.width, widths: widths)
                            }
                            .onEnded { _ in
                                commitSeparatorDrag()
                            }
                    )
                    .onHover { inside in
                        if inside {
                            NSCursor.resizeLeftRight.push()
                        } else {
                            NSCursor.pop()
                        }
                    }
                    .accessibilityIdentifier("key-value.column-separator")
            }
    }

    /// Resizes the two columns around a separator, keeping their combined width.
    private func handleSeparatorDrag(leftIndex: Int, translation: Double, widths: Widths) {
        let base = initialDragWidths ?? widths
        if initialDragWidths == nil {
            initialDragWidths = base
        }
        let minW = KeyValueTableLayout.minColumnWidth
        guard columns.indices.contains(leftIndex + 1) else { return }
        let left = columns[leftIndex]
        let right = columns[leftIndex + 1]
        let total = (base[left] ?? minW) + (base[right] ?? minW)
        let newLeft = min(max((base[left] ?? minW) + translation, minW), max(minW, total - minW))
        var updated = base
        updated[left] = newLeft
        updated[right] = max(minW, total - newLeft)
        dragWidths = updated
    }

    private func commitSeparatorDrag() {
        if let dragWidths {
            onUpdateLayout(layout(applying: dragWidths))
        }
        dragWidths = nil
        initialDragWidths = nil
    }

    @ViewBuilder
    private func row(_ entry: KeyValueEntry, widths: Widths, index: Int) -> some View {
        let isRowFocused = navigation?.focusArea == .table && navigation?.selectedRowIndex == index
        let isRowSelected = selection.contains(entry.id)
        let isJumpHighlighted = jumpHighlightID == entry.id
        if session.editingEntryID == entry.id {
            editingRow(id: entry.id, widths: widths)
        } else {
            let isExpanded = expandedEntryIDs.contains(entry.id) || (isRowFocused && (navigation?.isRowTruncatable(entry) ?? false))

            HStack(alignment: .top, spacing: 0) {
                ForEach(Array(columns.enumerated()), id: \.element) { position, column in
                    if position > 0 { Divider() }
                    cell(
                        entry,
                        column: column,
                        isExpanded: isExpanded,
                        width: widths[column] ?? KeyValueTableLayout.minColumnWidth,
                        index: index,
                        isRowFocused: isRowFocused
                    )
                }
            }
            .background(
                isJumpHighlighted
                    ? Color.accentColor.opacity(0.20)
                    : (isRowSelected
                        ? Color.accentColor.opacity(0.14)
                        : (isRowFocused ? Color.accentColor.opacity(0.08) : Color.clear))
            )
            .accessibilityValue(isJumpHighlighted ? "已選取 高亮" : (isRowSelected || isRowFocused ? "已選取" : ""))
            .overlay {
                if isJumpHighlighted {
                    RoundedRectangle(cornerRadius: 4)
                        .stroke(Color.accentColor, lineWidth: 2)
                        .shadow(color: Color.accentColor.opacity(0.4), radius: 3)
                        .accessibilityElement()
                        .accessibilityIdentifier("key-value.jump-highlighted")
                        .accessibilityValue("已選取 高亮")
                        .background(
                            ViewAnchor {
                                $0.setAccessibilityElement(false)
                                $0.setAccessibilityIdentifier("key-value.jump-highlighted")
                            }
                            .accessibilityHidden(true)
                        )
                }
            }
            .overlay(alignment: .top) {
                if dropTarget?.entryID == entry.id && dropTarget?.edge == .top {
                    Rectangle()
                        .fill(Color.accentColor)
                        .frame(height: 2)
                        .shadow(color: Color.accentColor.opacity(0.4), radius: 2)
                        .accessibilityIdentifier("key-value.drop-indicator-top")
                }
            }
            .overlay(alignment: .bottom) {
                if dropTarget?.entryID == entry.id && dropTarget?.edge == .bottom {
                    Rectangle()
                        .fill(Color.accentColor)
                        .frame(height: 2)
                        .shadow(color: Color.accentColor.opacity(0.4), radius: 2)
                        .accessibilityIdentifier("key-value.drop-indicator-bottom")
                }
            }
            .modifier(RowReorderModifier(
                isEnabled: layout.sort.allowsReordering,
                onDrag: {
                    self.draggedEntryID = entry.id
                    return NSItemProvider(object: entry.id as NSString)
                },
                delegate: KeyValueRowDropDelegate(
                    targetEntry: entry,
                    entries: entries,
                    draggedEntryID: $draggedEntryID,
                    dropTarget: $dropTarget,
                    onMove: onMove
                )
            ))
            .id(entry.id)
        }
    }

    private func cellText(_ entry: KeyValueEntry, column: KeyValueColumn) -> String {
        switch column {
        case .key: entry.key
        case .value: entry.value
        case .tag: entry.tags.joined(separator: ", ")
        }
    }

    /// Keyboard navigation: scroll the minimum distance (both axes) so the focused key, value or tag cell
    /// is fully visible, like a mouse click does. Runs again shortly after, once a focused multi-line row
    /// has expanded and the cell reached its final size.
    /// Keyboard navigation: scroll the minimum distance (both axes) so the focused key, value or tag cell
    /// is fully visible, like a mouse click does. Runs again shortly after, once a focused multi-line row
    /// has expanded and the cell reached its final size.
    private func revealFocusedCell() {
        guard let navigation, navigation.focusArea == .table,
              entries.indices.contains(navigation.selectedRowIndex) else { return }
        let entryID = entries[navigation.selectedRowIndex].id
        let name: String
        switch navigation.selectedColumn {
        case .key: name = "key"
        case .value: name = "value"
        case .tag: name = "tag"
        }
        for delay in [0.0, 0.12] {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                revealCell("\(name)-cell-\(entryID)")
            }
        }
    }

    /// Scrolls the table's NSScrollView by the least distance that shows the whole cell. Using the clip view
    /// (not SwiftUI's scrollTo) accounts for always-visible scrollers, which cover part of the scroll view.
    private func revealCell(_ id: String) {
        guard let view = revealViews.views[id]?.view,
              let scroll = view.enclosingScrollView, let document = scroll.documentView else { return }
        scroll.contentView.scrollToVisible(view.convert(view.bounds, to: document))
        scroll.reflectScrolledClipView(scroll.contentView)
    }

    private func cell(
        _ entry: KeyValueEntry,
        column tableColumn: KeyValueColumn,
        isExpanded: Bool,
        width: Double,
        index: Int,
        isRowFocused: Bool
    ) -> some View {
        let column = KeyValueEditSession.Column(tableColumn)
        let text = cellText(entry, column: tableColumn)
        let name = tableColumn.title
        let idName = tableColumn.rawValue
        let isCopied = copiedCell == CopiedCell(entryID: entry.id, column: column)
        let isFieldFocused = isRowFocused && navigation?.selectedColumn == tableColumn
        return HStack(alignment: .top, spacing: 6) {
            VStack(alignment: .leading, spacing: 0) {
                Group {
                    if tableColumn == .tag {
                        if entry.tags.isEmpty {
                            Text("（無標籤）").foregroundStyle(.secondary)
                        } else {
                            TagChips(tags: entry.tags)
                                .frame(maxHeight: isExpanded ? nil : 22, alignment: .topLeading)
                                .clipped()
                        }
                    } else if text.isEmpty {
                        Text("（空白）").foregroundStyle(.secondary)
                    } else {
                        Text(isExpanded ? text : KeyValuePreview.singleLine(text))
                            .lineLimit(isExpanded ? nil : 1)
                            .truncationMode(.tail)
                            .fixedSize(horizontal: false, vertical: isExpanded)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement()
                .accessibilityLabel(text)
                .accessibilityIdentifier("key-value.\(idName)-cell.\(entry.id)")
            }
            .padding(.vertical, 10)
            .padding(.leading, 10)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .contentShape(Rectangle())
            .onTapGesture(count: 2) {
                NSApp.keyWindow?.makeFirstResponder(nil)
                navigation?.focusArea = .table
                navigation?.selectedRowIndex = index
                navigation?.selectedColumn = tableColumn
                session.begin(entry: entry, column: column, cheatsheetID: cheatsheetID, applicationID: applicationID)
            }
            .onTapGesture {
                let flags = NSEvent.modifierFlags
                if session.isEditing, session.editingEntryID != entry.id {
                    if session.hasUnsavedChanges {
                        session.requestLeave {
                            handleRowClick(entry: entry, index: index, column: column, flags: flags)
                        }
                    } else {
                        session.cancel()
                        handleRowClick(entry: entry, index: index, column: column, flags: flags)
                    }
                } else {
                    handleRowClick(entry: entry, index: index, column: column, flags: flags)
                }
            }

            Button {
                if onCopy(text, name) { flashCopied(entry.id, column) }
            } label: {
                LucideIcon(isCopied ? .check : .copy)
                    .frame(width: 14, height: 14)
                    .foregroundStyle(isCopied ? Color.green : Color.secondary)
            }
            .buttonStyle(.borderless)
            .disabled(text.isEmpty)
            .help("複製 \(name)")
            .accessibilityLabel(isCopied ? "已複製 \(name)" : "複製 \(name)")
            .accessibilityIdentifier("key-value.copy-\(idName).\(entry.id)")
            .padding(.vertical, 10)
            .padding(.trailing, 10)
        }
        .frame(width: width, alignment: .topLeading)
        .id("\(idName)-cell-\(entry.id)")
        .background(ViewAnchor { [revealViews] view in revealViews.views["\(idName)-cell-\(entry.id)"] = WeakView(view) })
        .overlay {
            if isFieldFocused {
                RoundedRectangle(cornerRadius: 4)
                    .stroke(Color.accentColor, lineWidth: 2)
                    .shadow(color: Color.accentColor.opacity(0.35), radius: 3, x: 0, y: 0)
                    .padding(2)
                    .accessibilityElement()
                    .accessibilityLabel(name)
                    .accessibilityValue(text)
                    .accessibilityIdentifier("key-value.cell-focused")
                    .background(
                        ViewAnchor {
                            $0.setAccessibilityElement(false)
                            $0.setAccessibilityIdentifier("key-value.cell-focused")
                        }
                        .accessibilityHidden(true)
                    )
            }
        }
    }

    private func computeTruncatableEntryIDs(widths: Widths) -> Set<String> {
        let font = NSFont.systemFont(ofSize: NSFont.systemFontSize)
        var result = Set<String>()
        for entry in entries {
            for column in columns {
                let text = cellText(entry, column: column)
                let available = max(20, (widths[column] ?? KeyValueTableLayout.minColumnWidth) - 44)
                if text.contains(where: \.isNewline)
                    || ceil((text as NSString).size(withAttributes: [.font: font]).width) > available {
                    result.insert(entry.id)
                    break
                }
            }
        }
        return result
    }

    private func syncTruncatableIDs(_ ids: Set<String>) {
        if navigation?.measuredTruncatableRowIDs != ids {
            navigation?.measuredTruncatableRowIDs = ids
        }
    }

    private func handleRowClick(
        entry: KeyValueEntry,
        index: Int,
        column: KeyValueEditSession.Column,
        flags: NSEvent.ModifierFlags
    ) {
        NSApp.keyWindow?.makeFirstResponder(nil)
        navigation?.focusArea = .table
        navigation?.selectedColumn = column.tableColumn
        if column == .key { revealKeyCellEntryID = entry.id }

        if flags.contains(.shift) {
            let anchor = navigation?.anchorRowIndex ?? anchorIndex ?? navigation?.selectedRowIndex ?? index
            anchorIndex = anchor
            navigation?.anchorRowIndex = anchor
            navigation?.selectedRowIndex = index
            let low = min(anchor, index)
            let high = max(anchor, index)
            let newSelection = Set(entries[low...high].map(\.id))
            selection = newSelection
            navigation?.selectedEntryIDs = newSelection
        } else if flags.contains(.command) {
            if selection.contains(entry.id) {
                selection.remove(entry.id)
            } else {
                selection.insert(entry.id)
            }
            anchorIndex = index
            navigation?.anchorRowIndex = index
            navigation?.selectedRowIndex = index
            navigation?.selectedEntryIDs = selection
        } else {
            selection = [entry.id]
            anchorIndex = index
            navigation?.anchorRowIndex = index
            navigation?.selectedRowIndex = index
            navigation?.selectedEntryIDs = [entry.id]
            toggleExpansion(for: entry, column: column, index: index)
        }
    }

    private func confirmDelete() {
        let toDelete = selection
        selection.removeAll()
        navigation?.selectedEntryIDs.removeAll()
        if let editingID = session.editingEntryID, toDelete.contains(editingID) {
            session.cancel()
        }
        if let onDeleteEntries {
            onDeleteEntries(toDelete)
        } else if let onDelete {
            for entry in entries where toDelete.contains(entry.id) {
                onDelete(entry)
            }
        }
    }

    private func toggleExpansion(for entry: KeyValueEntry, column: KeyValueEditSession.Column, index: Int) {
        NSApp.keyWindow?.makeFirstResponder(nil)
        navigation?.focusArea = .table
        navigation?.selectedRowIndex = index
        navigation?.selectedColumn = column.tableColumn
        if expandedEntryIDs.contains(entry.id) {
            expandedEntryIDs.remove(entry.id)
            navigation?.expandedRowIDs.remove(entry.id)
        } else if navigation?.isRowTruncatable(entry) ?? true {
            expandedEntryIDs.insert(entry.id)
            navigation?.expandedRowIDs.insert(entry.id)
        }
    }

    private func editingRow(id: String, widths: Widths) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .top, spacing: 0) {
                ForEach(Array(columns.enumerated()), id: \.element) { position, column in
                    if position > 0 { Divider() }
                    inlineEditor(
                        for: column,
                        entryID: id,
                        width: widths[column] ?? KeyValueTableLayout.minColumnWidth,
                        widths: widths
                    )
                }
            }
            if let message = session.validationMessage {
                Text(message)
                    .font(.caption)
                    .foregroundStyle(.red)
                    .padding(.horizontal, 10)
                    .accessibilityIdentifier("key-value.validation-message")
            }
            if session.hasDuplicateKeyWarning {
                Text("此清單已有相同 Key；仍可儲存。")
                    .font(.caption)
                    .foregroundStyle(.orange)
                    .padding(.horizontal, 10)
                    .accessibilityIdentifier("key-value.duplicate-key-warning")
            }
            Text("Enter 儲存 · Shift-Enter 換行 · Esc 取消")
                .font(.caption2)
                .foregroundStyle(.secondary)
                .padding(.horizontal, 10)
                .padding(.bottom, 6)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.accentColor.opacity(0.06))
        .onAppear {
            if session.draftKey.contains("\n") || !session.draftKey.isEmpty {
                adjustWidthForMultiline(text: session.draftKey, column: .key, widths: widths)
            }
            if session.draftValue.contains("\n") || !session.draftValue.isEmpty {
                adjustWidthForMultiline(text: session.draftValue, column: .value, widths: widths)
            }
        }
        .id(id)
    }

    private func adjustWidthForMultiline(text: String, column: KeyValueColumn, widths: Widths) {
        let font = NSFont.systemFont(ofSize: NSFont.systemFontSize)
        let lines = text.components(separatedBy: "\n")
        let maxLineWidth = lines.reduce(0.0) { maxWidth, line in
            let lineW = ceil((line as NSString).size(withAttributes: [.font: font]).width)
            return max(maxWidth, lineW)
        }
        let neededWidth = max(KeyValueTableLayout.minColumnWidth, maxLineWidth + 48)
        let current = dragWidths ?? widths
        guard neededWidth > (current[column] ?? 0) else { return }
        var updated = current
        updated[column] = neededWidth
        dragWidths = updated
        onUpdateLayout(layout(applying: updated))
    }

    /// Tab / Shift-Tab while editing moves through the visible columns, wrapping around.
    private func moveEditFocus(from column: KeyValueColumn, backwards: Bool) {
        let order = columns
        guard let index = order.firstIndex(of: column), order.count > 1 else { return }
        let next = order[(index + (backwards ? -1 : 1) + order.count) % order.count]
        session.focus(KeyValueEditSession.Column(next))
        navigation?.selectedColumn = next
    }

    @ViewBuilder
    private func inlineEditor(for column: KeyValueColumn, entryID: String, width: Double, widths: Widths) -> some View {
        switch column {
        case .key, .value:
            let isKey = column == .key
            InlineTextEditor(
                text: isKey ? $session.draftKey : $session.draftValue,
                identifier: isKey ? "key-value.entry-key" : "key-value.entry-value",
                wantsFocus: session.focusColumn == KeyValueEditSession.Column(column),
                focusRequestToken: session.focusRequestToken,
                isEditingThisEntry: { session.editingEntryID == entryID },
                onFocusAcquired: {
                    session.syncFocusColumnFromUserInteraction(KeyValueEditSession.Column(column))
                    navigation?.selectedColumn = column
                },
                onTab: { backwards in
                    moveEditFocus(from: column, backwards: backwards)
                },
                onSubmit: {
                    if session.save() {
                        NSApp.keyWindow?.makeFirstResponder(nil)
                    }
                },
                onCancel: {
                    session.cancel()
                    NSApp.keyWindow?.makeFirstResponder(nil)
                },
                onShiftEnter: { newText in
                    adjustWidthForMultiline(text: newText, column: column, widths: widths)
                }
            )
            .padding(10)
            .frame(width: width, alignment: .leading)
        case .tag:
            TagEditorCell(
                session: session,
                onFocusAcquired: { navigation?.selectedColumn = .tag },
                onTab: { backwards in moveEditFocus(from: .tag, backwards: backwards) },
                onSubmit: {
                    if session.save() {
                        NSApp.keyWindow?.makeFirstResponder(nil)
                    }
                },
                onCancel: {
                    session.cancel()
                    NSApp.keyWindow?.makeFirstResponder(nil)
                }
            )
            .padding(10)
            .frame(width: width, alignment: .topLeading)
        }
    }

    private func flashCopied(_ entryID: String, _ column: KeyValueEditSession.Column) {
        let cell = CopiedCell(entryID: entryID, column: column)
        copiedCell = cell
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
            if copiedCell == cell { copiedCell = nil }
        }
    }
}

/// Read-only tag capsules.
struct TagChips: View {
    let tags: [String]

    var body: some View {
        FlowLayout {
            ForEach(tags, id: \.self) { tag in
                Text(tag)
                    .font(.caption)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(Color.accentColor.opacity(0.14), in: Capsule())
            }
        }
    }
}

/// Edits the draft tags of the row being edited: chips with remove buttons plus a picker over the app's tag library.
private struct TagEditorCell: View {
    @ObservedObject var session: KeyValueEditSession
    let onFocusAcquired: () -> Void
    let onTab: (Bool) -> Void
    let onSubmit: () -> Void
    let onCancel: () -> Void

    @State private var showsPicker = false
    @State private var newTagText = ""

    var body: some View {
        FlowLayout(spacing: 6) {
            ForEach(session.draftTags, id: \.self) { tag in
                HStack(spacing: 3) {
                    Text(tag).font(.caption)
                    Button {
                        session.removeTag(tag)
                        session.syncFocusColumnFromUserInteraction(.tag)
                    } label: {
                        Image(systemName: "xmark").font(.system(size: 8, weight: .bold))
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("移除標籤 \(tag)")
                    .accessibilityIdentifier("key-value.remove-tag.\(tag)")
                }
                .padding(.horizontal, 7)
                .padding(.vertical, 2)
                .background(Color.accentColor.opacity(0.14), in: Capsule())
            }
            Button {
                session.syncFocusColumnFromUserInteraction(.tag)
                showsPicker = true
            } label: {
                Image(systemName: "plus")
            }
            .buttonStyle(.borderless)
            .help("新增標籤")
            .accessibilityLabel("新增標籤")
            .accessibilityIdentifier("key-value.add-tag")
            .popover(isPresented: $showsPicker, arrowEdge: .bottom) {
                picker
            }
        }
        .frame(maxWidth: .infinity, minHeight: 24, alignment: .topLeading)
        .padding(4)
        .background(
            TagKeyCatcher(
                wantsFocus: session.focusColumn == .tag,
                focusRequestToken: session.focusRequestToken,
                onFocusAcquired: onFocusAcquired,
                onTab: onTab,
                onSubmit: onSubmit,
                onCancel: onCancel,
                onOpenPicker: { showsPicker = true },
                onDeleteLast: {
                    if let last = session.draftTags.last { session.removeTag(last) }
                }
            )
        )
        .overlay {
            RoundedRectangle(cornerRadius: 5)
                .stroke(session.focusColumn == .tag ? Color.accentColor : Color(nsColor: .separatorColor),
                        lineWidth: session.focusColumn == .tag ? 2 : 1)
                .allowsHitTesting(false)
        }
        .accessibilityIdentifier("key-value.entry-tags")
    }

    private var matchingTags: [String] {
        let query = newTagText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !query.isEmpty else { return session.availableTags }
        return session.availableTags.filter { $0.lowercased().contains(query) }
    }

    private func commitTypedTag() {
        if session.addOrCreateTag(newTagText) {
            newTagText = ""
            showsPicker = false
            session.focus(.tag)
        }
    }

    private var picker: some View {
        VStack(alignment: .leading, spacing: 2) {
            TextField("輸入新標籤，按 Enter 新增", text: $newTagText)
                .textFieldStyle(.roundedBorder)
                .onSubmit(commitTypedTag)
                .accessibilityIdentifier("key-value.new-tag-field")
                .padding(.bottom, 4)
            if matchingTags.isEmpty {
                Text(newTagText.isEmpty ? "App 標籤庫目前沒有其他可用的標籤。" : "按 Enter 建立「\(newTagText.trimmingCharacters(in: .whitespacesAndNewlines))」")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 4)
            } else {
                ForEach(matchingTags, id: \.self) { tag in
                    Button(tag) {
                        session.addTag(tag)
                        newTagText = ""
                        if session.availableTags.isEmpty { showsPicker = false }
                    }
                    .buttonStyle(.borderless)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .accessibilityIdentifier("key-value.pick-tag.\(tag)")
                }
            }
        }
        .padding(8)
        .frame(minWidth: 200, alignment: .leading)
    }
}

/// Invisible first responder that lets the tag cell take Tab, Enter, Esc and Delete like the text fields do.
private struct TagKeyCatcher: NSViewRepresentable {
    let wantsFocus: Bool
    let focusRequestToken: Int
    let onFocusAcquired: () -> Void
    let onTab: (Bool) -> Void
    let onSubmit: () -> Void
    let onCancel: () -> Void
    let onOpenPicker: () -> Void
    let onDeleteLast: () -> Void

    final class CatcherView: NSView {
        var parent: TagKeyCatcher?
        var lastToken = -1

        override var acceptsFirstResponder: Bool { true }

        override func becomeFirstResponder() -> Bool {
            parent?.onFocusAcquired()
            return true
        }

        override func keyDown(with event: NSEvent) {
            guard let parent else { return super.keyDown(with: event) }
            switch event.keyCode {
            case 48: parent.onTab(event.modifierFlags.contains(.shift))
            case 36, 76: parent.onSubmit()
            case 53: parent.onCancel()
            case 51, 117: parent.onDeleteLast()
            case 49, 125: parent.onOpenPicker()
            default: super.keyDown(with: event)
            }
        }
    }

    func makeNSView(context: Context) -> CatcherView {
        let view = CatcherView()
        view.parent = self
        view.lastToken = focusRequestToken
        if wantsFocus { focus(view) }
        return view
    }

    func updateNSView(_ view: CatcherView, context: Context) {
        view.parent = self
        if wantsFocus, view.lastToken != focusRequestToken { focus(view) }
        view.lastToken = focusRequestToken
    }

    private func focus(_ view: CatcherView) {
        DispatchQueue.main.async { [weak view] in
            guard let view, let window = view.window, window.firstResponder !== view else { return }
            window.makeFirstResponder(view)
        }
    }
}

/// Lucide "copy" and "check" icons drawn on their native 24-unit grid.
enum LucideGlyph {
    case copy
    case check
}

struct LucideIcon: View {
    let glyph: LucideGlyph

    init(_ glyph: LucideGlyph) {
        self.glyph = glyph
    }

    var body: some View {
        GeometryReader { geometry in
            let scale = min(geometry.size.width, geometry.size.height) / 24.0
            Path { path in
                switch glyph {
                case .copy:
                    path.addRoundedRect(
                        in: CGRect(x: 9, y: 9, width: 13, height: 13),
                        cornerSize: CGSize(width: 2, height: 2)
                    )
                    path.move(to: CGPoint(x: 5, y: 15))
                    path.addLine(to: CGPoint(x: 3, y: 15))
                    path.addArc(
                        center: CGPoint(x: 4, y: 14),
                        radius: 2,
                        startAngle: .degrees(90),
                        endAngle: .degrees(180),
                        clockwise: false
                    )
                    path.addLine(to: CGPoint(x: 2, y: 4))
                    path.addArc(
                        center: CGPoint(x: 4, y: 4),
                        radius: 2,
                        startAngle: .degrees(180),
                        endAngle: .degrees(270),
                        clockwise: false
                    )
                    path.addLine(to: CGPoint(x: 14, y: 2))
                    path.addArc(
                        center: CGPoint(x: 14, y: 4),
                        radius: 2,
                        startAngle: .degrees(270),
                        endAngle: .degrees(0),
                        clockwise: false
                    )
                    path.addLine(to: CGPoint(x: 15, y: 5))
                case .check:
                    path.move(to: CGPoint(x: 4, y: 12))
                    path.addLine(to: CGPoint(x: 9, y: 17))
                    path.addLine(to: CGPoint(x: 20, y: 6))
                }
            }
            .applying(CGAffineTransform(scaleX: scale, y: scale))
            .stroke(
                style: StrokeStyle(
                    lineWidth: 2 * scale,
                    lineCap: .round,
                    lineJoin: .round
                )
            )
        }
        .aspectRatio(1, contentMode: .fit)
    }
}

private final class MultilineInlineTextFieldCell: NSTextFieldCell {
    override func drawingRect(forBounds theRect: NSRect) -> NSRect {
        return NSRect(
            x: theRect.origin.x + 6,
            y: theRect.origin.y + 4,
            width: max(theRect.width - 12, 0),
            height: max(theRect.height - 8, 0)
        )
    }

    override func titleRect(forBounds theRect: NSRect) -> NSRect {
        return drawingRect(forBounds: theRect)
    }

    override func edit(withFrame rect: NSRect, in controlView: NSView, editor textObj: NSText, delegate: Any?, event: NSEvent?) {
        super.edit(withFrame: titleRect(forBounds: rect), in: controlView, editor: textObj, delegate: delegate, event: event)
    }

    override func select(withFrame rect: NSRect, in controlView: NSView, editor textObj: NSText, delegate: Any?, start selStart: Int, length selLength: Int) {
        super.select(withFrame: titleRect(forBounds: rect), in: controlView, editor: textObj, delegate: delegate, start: selStart, length: selLength)
    }
}

private final class InlineEditTextField: NSTextField {
    var shouldFocusOnMoveToWindow = false
    var onFocusAcquired: (() -> Void)?

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        commonInit()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        commonInit()
    }

    private func commonInit() {
        self.cell = MultilineInlineTextFieldCell(textCell: "")
        self.isEditable = true
        self.isSelectable = true
        self.isBezeled = false
        self.isBordered = false
        self.drawsBackground = false
        self.usesSingleLineMode = false
        self.cell?.wraps = true
        self.cell?.isScrollable = false
        self.lineBreakMode = .byWordWrapping
    }

    override var intrinsicContentSize: NSSize {
        let text = (currentEditor() as? NSTextView)?.string ?? stringValue
        let font = self.font ?? NSFont.systemFont(ofSize: NSFont.systemFontSize)
        let w = bounds.width > 20 ? bounds.width : 200
        let h = InlineTextEditor.calculateContentHeight(text: text, font: font, width: w)
        return NSSize(width: NSView.noIntrinsicMetric, height: h)
    }

    override func draw(_ dirtyRect: NSRect) {
        let path = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 5, yRadius: 5)
        NSColor.textBackgroundColor.setFill()
        path.fill()

        let isFocused = (window?.firstResponder == currentEditor() || window?.firstResponder == self)
        let strokeColor = isFocused ? NSColor.keyboardFocusIndicatorColor : NSColor.separatorColor
        strokeColor.setStroke()
        path.lineWidth = isFocused ? 2 : 1
        path.stroke()

        super.draw(dirtyRect)
    }

    override func layout() {
        super.layout()
        if let editor = currentEditor() as? NSTextView {
            let insetRect = NSRect(
                x: bounds.origin.x + 6,
                y: bounds.origin.y + 4,
                width: max(bounds.width - 12, 10),
                height: max(bounds.height - 8, 16)
            )
            editor.frame = insetRect
            editor.isHorizontallyResizable = false
            editor.drawsBackground = false
            editor.backgroundColor = .clear
            editor.textContainerInset = .zero
            editor.textContainer?.lineFragmentPadding = 0
            editor.textContainer?.containerSize = NSSize(width: insetRect.width, height: CGFloat.greatestFiniteMagnitude)
            editor.textContainer?.widthTracksTextView = true
        }
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if shouldFocusOnMoveToWindow, let window {
            shouldFocusOnMoveToWindow = false
            DispatchQueue.main.async { [weak self, weak window] in
                guard let self, let window, self.window === window else { return }
                if self.currentEditor() == nil {
                    window.makeFirstResponder(self)
                }
            }
        }
    }

    override func becomeFirstResponder() -> Bool {
        let became = super.becomeFirstResponder()
        if became {
            onFocusAcquired?()
        }
        return became
    }
}

private struct InlineTextEditor: NSViewRepresentable {
    @Binding var text: String
    let identifier: String
    let wantsFocus: Bool
    let focusRequestToken: Int
    let isEditingThisEntry: () -> Bool
    let onFocusAcquired: () -> Void
    let onTab: (Bool) -> Void
    let onSubmit: () -> Void
    let onCancel: () -> Void
    var onShiftEnter: ((String) -> Void)? = nil

    static func calculateContentHeight(text: String, font: NSFont, width: CGFloat) -> CGFloat {
        let measuredText = text.hasSuffix("\n") ? text + " " : (text.isEmpty ? " " : text)
        let contentWidth = max(width - 12, 20)
        let textStorage = NSTextStorage(string: measuredText, attributes: [.font: font])
        let textContainer = NSTextContainer(containerSize: NSSize(width: contentWidth, height: CGFloat.greatestFiniteMagnitude))
        textContainer.lineFragmentPadding = 0
        let layoutManager = NSLayoutManager()
        layoutManager.addTextContainer(textContainer)
        textStorage.addLayoutManager(layoutManager)
        layoutManager.glyphRange(for: textContainer)
        let usedRect = layoutManager.usedRect(for: textContainer)
        let textHeight = ceil(usedRect.height)
        return max(textHeight + 8, 24)
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> InlineEditTextField {
        let field = InlineEditTextField(frame: .zero)
        field.stringValue = text
        field.font = NSFont.systemFont(ofSize: NSFont.systemFontSize)
        field.delegate = context.coordinator
        field.isAutomaticTextCompletionEnabled = false
        field.setAccessibilityIdentifier(identifier)
        field.onFocusAcquired = { [weak coordinator = context.coordinator] in
            guard let coordinator else { return }
            coordinator.lastFocusRequestToken = coordinator.parent.focusRequestToken
            coordinator.parent.onFocusAcquired()
        }
        context.coordinator.lastFocusRequestToken = focusRequestToken
        if wantsFocus {
            field.shouldFocusOnMoveToWindow = true
            DispatchQueue.main.async { [weak field] in
                guard let field, let window = field.window else { return }
                field.shouldFocusOnMoveToWindow = false
                if field.currentEditor() == nil {
                    window.makeFirstResponder(field)
                }
            }
        }
        return field
    }

    func updateNSView(_ field: InlineEditTextField, context: Context) {
        context.coordinator.parent = self
        field.onFocusAcquired = { [weak coordinator = context.coordinator] in
            guard let coordinator else { return }
            coordinator.lastFocusRequestToken = coordinator.parent.focusRequestToken
            coordinator.parent.onFocusAcquired()
        }
        if field.stringValue != text, field.currentEditor() == nil {
            field.stringValue = text
            field.invalidateIntrinsicContentSize()
        }
        if let editor = field.currentEditor() as? NSTextView {
            let insetRect = NSRect(
                x: field.bounds.origin.x + 6,
                y: field.bounds.origin.y + 4,
                width: max(field.bounds.width - 12, 10),
                height: max(field.bounds.height - 8, 16)
            )
            editor.frame = insetRect
            editor.isHorizontallyResizable = false
            editor.drawsBackground = false
            editor.backgroundColor = .clear
            editor.textContainerInset = .zero
            editor.textContainer?.lineFragmentPadding = 0
            editor.textContainer?.containerSize = NSSize(width: insetRect.width, height: .greatestFiniteMagnitude)
            editor.textContainer?.widthTracksTextView = true
            editor.scrollRangeToVisible(editor.selectedRange())
        }
        field.needsDisplay = true
        let tokenChanged = context.coordinator.lastFocusRequestToken != focusRequestToken
        context.coordinator.lastFocusRequestToken = focusRequestToken
        if wantsFocus && tokenChanged {
            if let window = field.window {
                if field.currentEditor() == nil {
                    DispatchQueue.main.async { [weak field, weak window] in
                        guard let field, let window, field.window === window else { return }
                        if field.currentEditor() == nil {
                            window.makeFirstResponder(field)
                        }
                    }
                }
            } else {
                field.shouldFocusOnMoveToWindow = true
            }
        }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, nsView field: InlineEditTextField, context: Context) -> CGSize? {
        let width = max(proposal.width ?? 200, 40)
        let liveText = (field.currentEditor() as? NSTextView)?.string ?? text
        let font = field.font ?? NSFont.systemFont(ofSize: NSFont.systemFontSize)
        let h = Self.calculateContentHeight(text: liveText, font: font, width: width)
        return CGSize(width: width, height: h)
    }

    final class Coordinator: NSObject, NSTextFieldDelegate {
        var parent: InlineTextEditor
        var lastFocusRequestToken: Int = -1

        init(_ parent: InlineTextEditor) { self.parent = parent }

        func controlTextDidBeginEditing(_ notification: Notification) {
            lastFocusRequestToken = parent.focusRequestToken
            parent.onFocusAcquired()
        }

        func controlTextDidChange(_ notification: Notification) {
            guard let field = notification.object as? NSTextField else { return }
            let currentText = (field.currentEditor() as? NSTextView)?.string ?? field.stringValue
            if parent.text != currentText {
                parent.text = currentText
            }
            parent.onShiftEnter?(currentText)
            field.invalidateIntrinsicContentSize()
            field.needsLayout = true
            field.layoutSubtreeIfNeeded()
        }

        func controlTextDidEndEditing(_ notification: Notification) {
            guard parent.isEditingThisEntry(),
                  let field = notification.object as? NSTextField else { return }
            let currentText = (field.currentEditor() as? NSTextView)?.string ?? field.stringValue
            if parent.text != currentText {
                parent.text = currentText
            }
        }

        func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
            if textView.hasMarkedText() {
                return false
            }
            if selector == #selector(NSResponder.insertNewline(_:)) ||
               selector == #selector(NSResponder.insertNewlineIgnoringFieldEditor(_:)) ||
               selector == #selector(NSResponder.insertLineBreak(_:)) {
                let isShift = NSEvent.modifierFlags.contains(.shift)
                    || (NSApp.currentEvent?.modifierFlags.contains(.shift) == true)
                    || selector == #selector(NSResponder.insertNewlineIgnoringFieldEditor(_:))
                    || selector == #selector(NSResponder.insertLineBreak(_:))
                if isShift {
                    textView.insertText("\n", replacementRange: textView.selectedRange())
                    textView.scrollRangeToVisible(textView.selectedRange())
                    parent.text = textView.string
                    control.invalidateIntrinsicContentSize()
                    control.needsLayout = true
                    control.layoutSubtreeIfNeeded()
                    parent.onShiftEnter?(parent.text)
                } else {
                    parent.text = textView.string
                    parent.onSubmit()
                }
                return true
            } else if selector == #selector(NSResponder.cancelOperation(_:)) {
                parent.onCancel()
                return true
            } else if selector == #selector(NSResponder.insertTab(_:)) ||
                      selector == #selector(NSResponder.insertBacktab(_:)) {
                parent.text = textView.string
                parent.onTab(selector == #selector(NSResponder.insertBacktab(_:)))
                return true
            }
            return false
        }
    }
}

/// Row drag-reordering; switched off while Sort groups the rows by 標籤.
private struct RowReorderModifier: ViewModifier {
    let isEnabled: Bool
    let onDrag: () -> NSItemProvider
    let delegate: KeyValueRowDropDelegate

    @ViewBuilder
    func body(content: Content) -> some View {
        if isEnabled {
            content
                .onDrag(onDrag)
                .onDrop(of: [.plainText, .utf8PlainText, .text], delegate: delegate)
        } else {
            content.help(KeyValueSort.reorderDisabledHint)
        }
    }
}

private struct KeyValueRowDropDelegate: DropDelegate {
    let targetEntry: KeyValueEntry
    let entries: [KeyValueEntry]
    @Binding var draggedEntryID: String?
    @Binding var dropTarget: DropInsertionTarget?
    let onMove: (String, String, DropInsertionEdge) -> Void

    func dropEntered(info: DropInfo) {}

    func dropUpdated(info: DropInfo) -> DropProposal? {
        if let dragged = draggedEntryID, dragged == targetEntry.id {
            return DropProposal(operation: .cancel)
        }
        let edge: DropInsertionEdge = info.location.y < 20 ? .top : .bottom
        dropTarget = DropInsertionTarget(entryID: targetEntry.id, edge: edge)
        return DropProposal(operation: .move)
    }

    func dropExited(info: DropInfo) {
        if dropTarget?.entryID == targetEntry.id {
            dropTarget = nil
        }
    }

    func performDrop(info: DropInfo) -> Bool {
        let edge = dropTarget?.edge ?? .bottom
        dropTarget = nil
        if let dragged = draggedEntryID {
            draggedEntryID = nil
            if dragged != targetEntry.id && entries.contains(where: { $0.id == dragged }) {
                onMove(dragged, targetEntry.id, edge)
                return true
            }
            return false
        }
        guard let provider = info.itemProviders(for: [.plainText, .utf8PlainText, .text]).first else {
            return false
        }
        provider.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { item, _ in
            let id: String?
            if let data = item as? Data {
                id = String(data: data, encoding: .utf8)
            } else if let str = item as? String {
                id = str
            } else {
                id = nil
            }
            if let id = id?.trimmingCharacters(in: .whitespacesAndNewlines),
               !id.isEmpty,
               id != targetEntry.id,
               entries.contains(where: { $0.id == id }) {
                DispatchQueue.main.async {
                    onMove(id, targetEntry.id, edge)
                }
            }
        }
        return true
    }
}

/// Weak references to the NSViews behind table cells, keyed by cell id, so scrolling can use real geometry.
final class RevealViewRegistry {
    var views: [String: WeakView] = [:]
}

struct WeakView {
    weak var view: NSView?
    init(_ view: NSView) { self.view = view }
}
