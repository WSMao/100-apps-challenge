import SwiftUI

/// Read-only, width-adaptive content of one Sheet inside the menu panel: Shortcut Sheets as columns
/// (filled top to bottom), Key-Value Sheets as Key | Value or Keys only. Layout decisions come from
/// `PanelLayoutDecision`; selection lives in `PanelContentNavigation`.
struct PanelSheetContentView: View {
    let application: ShortcutApplication
    let sheet: AppSheet
    let settings: PanelViewSettings
    /// The panel's own display settings (sort, tag column, text size); Sheet-stored sort is ignored.
    var display = PanelSettings()
    @ObservedObject var content: PanelContentNavigation
    @Environment(\.panelTheme) private var theme
    /// Show the selection highlight (keyboard focus is in the content area).
    let isFocused: Bool

    /// Mouse click on cell `index`; `field` is the clicked field (0 = Key / 標題, 1 = Value / 按鍵) or nil for the cell background.
    var onClick: ((Int, Int?) -> Void)?

    private var items: [PanelContentItem] {
        PanelContentItems.items(application: application, sheet: sheet, display: display)
    }

    var body: some View {
        GeometryReader { geometry in
            let layout = PanelLayoutDecision.decide(width: geometry.size.width, kind: sheet.kind, settings: settings)
            let items = items
            ScrollViewReader { proxy in
                ScrollView {
                    Group {
                        if items.isEmpty {
                            Text("這個 Sheet 還沒有內容").foregroundStyle(Color(hex: theme.palette.subtext)).padding(12)
                        } else if sheet.kind == .shortcuts {
                            shortcutColumns(items, layout: layout)
                        } else {
                            keyValueRows(items, layout: layout)
                        }
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                }
                .onChange(of: content.selectedIndex) { index in
                    if let index, items.indices.contains(index) { proxy.scrollTo(items[index].id) }
                }
            }
            .onAppear { configure(items: items, layout: layout) }
            .onChange(of: layout) { configure(items: items, layout: $0) }
            .onChange(of: items.map(\.id)) { _ in configure(items: items, layout: layout) }
        }
        .accessibilityIdentifier("panel.sheet-content")
    }

    private var bodyFont: Font { .system(size: display.textSize.bodySize) }

    private func tagChips(_ tags: [String]) -> some View {
        HStack(spacing: 4) {
            ForEach(tags, id: \.self) { TagChip(name: $0, onRemove: nil) }
        }
        .accessibilityIdentifier("panel.tag-column")
    }

    private func configure(items: [PanelContentItem], layout: PanelContentLayout) {
        content.configure(sheetID: sheet.id, itemCount: items.count, layout: layout)
    }

    private func isSelected(_ index: Int) -> Bool { isFocused && content.selectedIndex == index }

    private func background(_ selected: Bool) -> some View {
        RoundedRectangle(cornerRadius: 6).fill(selected ? Color(hex: theme.palette.accent).opacity(0.14) : .clear)
    }

    // MARK: Shortcut Sheets

    private func shortcutColumns(_ items: [PanelContentItem], layout: PanelContentLayout) -> some View {
        let grid = PanelGrid(itemCount: items.count, columns: layout.columns)
        return HStack(alignment: .top, spacing: 12) {
            ForEach(0..<grid.usedColumns, id: \.self) { column in
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(grid.items(inColumn: column), id: \.self) { index in
                        shortcutCell(items[index], index: index, selected: isSelected(index))
                            .id(items[index].id)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .topLeading)
            }
            // Keep column widths stable when the last columns are unused.
            ForEach(0..<max(layout.columns - grid.usedColumns, 0), id: \.self) { _ in
                Color.clear.frame(maxWidth: .infinity)
            }
        }
        .accessibilityIdentifier("panel.shortcut-columns")
    }

    private func fieldBackground(_ index: Int, cellSelected: Bool, field: Int) -> some View {
        RoundedRectangle(cornerRadius: 4)
            .fill(cellSelected && content.fieldIndex == field ? Color(hex: theme.palette.accent).opacity(0.25) : .clear)
    }

    private func shortcutCell(_ item: PanelContentItem, index: Int, selected: Bool) -> some View {
        let expanded = content.expandedIndex == index
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) {
                Text(item.title).font(bodyFont).lineLimit(PanelTruncation.lineLimit(base: 1, focused: selected, expanded: expanded))
                    .padding(.horizontal, 2)
                    .background(fieldBackground(index, cellSelected: selected, field: 0))
                    .contentShape(Rectangle())
                    .onTapGesture { onClick?(index, 0) }
                Spacer(minLength: 4)
                if display.showTagColumn, !item.tags.isEmpty { tagChips(item.tags) }
                HStack(spacing: 3) {
                    ForEach(Array(item.keys.enumerated()), id: \.offset) { _, key in
                        Keycap(text: key, size: display.textSize.captionSize)
                    }
                }
                .padding(2)
                .background(fieldBackground(index, cellSelected: selected, field: 1))
                .contentShape(Rectangle())
                .onTapGesture { onClick?(index, 1) }
            }
            if expanded {
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(item.title)　\(item.keys.joined(separator: " "))").font(bodyFont.weight(.medium))
                    if !item.notes.isEmpty { Text(item.notes).foregroundStyle(Color(hex: theme.palette.subtext)) }
                    if !item.tags.isEmpty { tagChips(item.tags) }
                }
                .textSelection(.enabled)
                .padding(8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color(hex: theme.palette.sheetHeader), in: RoundedRectangle(cornerRadius: 6))
                .accessibilityIdentifier("panel.shortcut-preview")
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 5)
        .background(background(selected))
        .contentShape(Rectangle())
        .onTapGesture { onClick?(index, nil) }
        .accessibilityIdentifier("panel.shortcut.\(item.id)")
    }

    // MARK: Key-Value Sheets

    private func keyValueRows(_ items: [PanelContentItem], layout: PanelContentLayout) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                let expanded = content.expandedIndex == index
                let selected = isSelected(index)
                VStack(alignment: .leading, spacing: 4) {
                    if layout.showValueColumn {
                        HStack(alignment: .top, spacing: 16) {
                            Text(item.title).font(bodyFont.weight(.medium)).lineLimit(PanelTruncation.lineLimit(base: 2, focused: selected, expanded: expanded))
                                .padding(.horizontal, 2)
                                .background(fieldBackground(index, cellSelected: selected, field: 0))
                                .frame(width: 200, alignment: .leading)
                                .contentShape(Rectangle())
                                .onTapGesture { onClick?(index, 0) }
                            Text(item.value).font(.system(size: display.textSize.bodySize - 1, design: .monospaced)).foregroundStyle(Color(hex: theme.palette.mono))
                                .lineLimit(PanelTruncation.lineLimit(base: 2, focused: selected, expanded: expanded))
                                .padding(.horizontal, 2)
                                .background(fieldBackground(index, cellSelected: selected, field: 1))
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .contentShape(Rectangle())
                                .onTapGesture { onClick?(index, 1) }
                            if display.showTagColumn { tagChips(item.tags) }
                        }
                    } else {
                        HStack(spacing: 8) {
                            Text(item.title).font(bodyFont.weight(.medium)).lineLimit(PanelTruncation.lineLimit(base: 1, focused: selected, expanded: expanded))
                                .padding(.horizontal, 2)
                                .background(fieldBackground(index, cellSelected: selected, field: 0))
                                .contentShape(Rectangle())
                                .onTapGesture { onClick?(index, 0) }
                            Spacer(minLength: 4)
                            if display.showTagColumn { tagChips(item.tags) }
                        }
                        if expanded {
                            Text(item.value).font(.system(size: display.textSize.bodySize - 1, design: .monospaced)).foregroundStyle(Color(hex: theme.palette.mono))
                                .textSelection(.enabled)
                                .padding(.horizontal, 2)
                                .background(fieldBackground(index, cellSelected: selected, field: 1))
                                .contentShape(Rectangle())
                                .onTapGesture { onClick?(index, 1) }
                                .accessibilityIdentifier("panel.value-preview")
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .background(background(selected))
                .overlay(alignment: .top) {
                    if index > 0 { Rectangle().fill(Color(hex: theme.palette.rowLine)).frame(height: 1) }
                }
                .contentShape(Rectangle())
                .onTapGesture { onClick?(index, nil) }
                .id(item.id)
                .accessibilityIdentifier("panel.key-value.\(item.id)")
            }
        }
    }
}
