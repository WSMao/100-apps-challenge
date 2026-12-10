import SwiftUI

/// Hierarchical App → Sheet → item results for the menu panel's keyword chips.
struct PanelSearchResultsList: View {
    let results: PanelSearchResults
    let cursor: PanelResultCursor
    let listFocused: Bool

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 4) {
                    if results.isEmpty {
                        Text("沒有符合的結果")
                            .foregroundStyle(.secondary)
                            .padding(12)
                            .accessibilityIdentifier("panel.results.empty")
                    }
                    ForEach(results.apps) { app in
                        Text(SearchHighlight.attributed(app.name, terms: results.terms))
                            .font(.headline)
                            .padding(.top, 8)
                            .accessibilityIdentifier("panel.result-app.\(app.id)")
                        ForEach(app.sheets) { sheet in
                            Label {
                                Text(SearchHighlight.attributed(sheet.name, terms: results.terms))
                            } icon: {
                                Image(systemName: sheet.kind == .shortcuts ? "keyboard" : "list.bullet.rectangle")
                            }
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .padding(.leading, 8)
                            .accessibilityIdentifier("panel.result-sheet.\(sheet.id)")
                            ForEach(sheet.items) { item in
                                row(item).id(item.id)
                            }
                        }
                    }
                }
                .padding(12)
            }
            .onChange(of: cursor.itemID) { id in
                if let id { proxy.scrollTo(id) }
            }
        }
        .accessibilityIdentifier("panel.results")
    }

    private func row(_ item: PanelResultItem) -> some View {
        let focused = listFocused && cursor.itemID == item.id
        let expanded = focused && cursor.expanded
        return VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                ForEach(Array(item.fields.enumerated()), id: \.offset) { index, field in
                    let isFocusedField = focused && cursor.fieldIndex == index
                    Text(SearchHighlight.attributed(field.text, terms: results.terms))
                        .font(index == 0 ? .body.weight(.medium) : .body)
                        .lineLimit(expanded ? nil : 1)
                        .padding(.horizontal, 4)
                        .background(isFocusedField ? Color.accentColor.opacity(0.25) : .clear, in: RoundedRectangle(cornerRadius: 4))
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                if !item.matchedTags.isEmpty {
                    HStack(spacing: 4) {
                        ForEach(item.tags, id: \.self) { tag in
                            TagChip(name: tag, onRemove: nil, isSearchMatch: item.matchedTags.contains(tag))
                        }
                    }
                    .accessibilityIdentifier("panel.result-tags")
                }
            }
            if expanded {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(item.fields.enumerated()), id: \.offset) { _, field in
                        Text("\(field.name)：\(field.text)").textSelection(.enabled)
                    }
                    if !item.notes.isEmpty { Text(item.notes).foregroundStyle(.secondary) }
                }
                .padding(8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 6))
                .accessibilityIdentifier("panel.result-preview")
            }
        }
        .padding(.vertical, 5)
        .padding(.horizontal, 8)
        .padding(.leading, 12)
        .background(focused ? Color.accentColor.opacity(0.12) : .clear, in: RoundedRectangle(cornerRadius: 6))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("panel.result.\(item.itemID)")
    }
}
