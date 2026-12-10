import SwiftUI

/// Read-only, width-adaptive content of one Sheet inside the menu panel: Shortcut Sheets as columns
/// (filled top to bottom), Key-Value Sheets as Key | Value or Keys only. Layout decisions come from
/// `PanelLayoutDecision`; selection lives in `PanelContentNavigation`.
struct PanelSheetContentView: View {
    let application: ShortcutApplication
    let sheet: AppSheet
    let settings: PanelViewSettings
    @ObservedObject var content: PanelContentNavigation
    /// Show the selection highlight (keyboard focus is in the content area).
    let isFocused: Bool

    private struct Item: Identifiable {
        let id: String
        let title: String
        let keys: [String]
        let value: String
    }

    private var items: [Item] {
        switch sheet {
        case .shortcuts:
            return application.displayShortcuts(sheetID: sheet.id).map {
                Item(id: $0.id, title: $0.title, keys: $0.keys, value: "")
            }
        case .keyValue(let cheatsheet):
            return cheatsheet.displayEntries(library: application.tags).map {
                Item(id: $0.id, title: $0.key, keys: [], value: $0.value)
            }
        }
    }

    var body: some View {
        GeometryReader { geometry in
            let layout = PanelLayoutDecision.decide(width: geometry.size.width, kind: sheet.kind, settings: settings)
            let items = items
            ScrollViewReader { proxy in
                ScrollView {
                    Group {
                        if items.isEmpty {
                            Text("這個 Sheet 還沒有內容").foregroundStyle(.secondary).padding(12)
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

    private func configure(items: [Item], layout: PanelContentLayout) {
        content.configure(sheetID: sheet.id, itemCount: items.count, layout: layout)
    }

    private func isSelected(_ index: Int) -> Bool { isFocused && content.selectedIndex == index }

    private func background(_ selected: Bool) -> some View {
        RoundedRectangle(cornerRadius: 6).fill(selected ? Color.accentColor.opacity(0.2) : .clear)
    }

    // MARK: Shortcut Sheets

    private func shortcutColumns(_ items: [Item], layout: PanelContentLayout) -> some View {
        let grid = PanelGrid(itemCount: items.count, columns: layout.columns)
        return HStack(alignment: .top, spacing: 12) {
            ForEach(0..<grid.usedColumns, id: \.self) { column in
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(grid.items(inColumn: column), id: \.self) { index in
                        shortcutCell(items[index], selected: isSelected(index))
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

    private func shortcutCell(_ item: Item, selected: Bool) -> some View {
        HStack(spacing: 8) {
            Text(item.title).font(.callout).lineLimit(1)
            Spacer(minLength: 4)
            HStack(spacing: 3) {
                ForEach(Array(item.keys.enumerated()), id: \.offset) { _, key in
                    Text(key)
                        .font(.system(.caption, design: .rounded).weight(.medium))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 3)
                        .background(.quaternary, in: RoundedRectangle(cornerRadius: 5))
                }
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 5)
        .background(background(selected))
        .accessibilityIdentifier("panel.shortcut.\(item.id)")
    }

    // MARK: Key-Value Sheets

    private func keyValueRows(_ items: [Item], layout: PanelContentLayout) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                let expanded = content.expandedIndex == index
                VStack(alignment: .leading, spacing: 4) {
                    if layout.showValueColumn {
                        HStack(alignment: .top, spacing: 16) {
                            Text(item.title).font(.callout.weight(.medium)).lineLimit(2)
                                .frame(width: 200, alignment: .leading)
                            Text(item.value).font(.callout).foregroundStyle(.secondary)
                                .lineLimit(2)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    } else {
                        Text(item.title).font(.callout.weight(.medium)).lineLimit(1)
                        if expanded {
                            Text(item.value).font(.callout).foregroundStyle(.secondary)
                                .textSelection(.enabled)
                                .accessibilityIdentifier("panel.value-preview")
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .background(background(isSelected(index)))
                .id(item.id)
                .accessibilityIdentifier("panel.key-value.\(item.id)")
            }
        }
    }
}
