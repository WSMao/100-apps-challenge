import SwiftUI

/// Hierarchical App → Sheet → item results for the menu panel's keyword chips.
struct PanelSearchResultsList: View {
    let results: PanelSearchResults
    let cursor: PanelResultCursor
    let listFocused: Bool
    var display = PanelSettings()
    /// Mouse click on a row: the row's id and the clicked field (nil = outside the fields).
    var onClick: ((String, Int?) -> Void)?
    /// Jump button of a row; nil hides the button.
    var onJump: ((PanelResultItem) -> Void)?

    private var terms: [String] { display.highlightMatches ? results.terms : [] }
    private var bodyFont: Font { .system(size: display.textSize.bodySize) }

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
                        Text(SearchHighlight.attributed(app.name, terms: terms))
                            .font(.system(size: display.textSize.bodySize + 3, weight: .semibold))
                            .padding(.top, 8)
                            .accessibilityIdentifier("panel.result-app.\(app.id)")
                        ForEach(app.sheets) { sheet in
                            Label {
                                Text(SearchHighlight.attributed(sheet.name, terms: terms))
                            } icon: {
                                Image(systemName: sheet.kind == .shortcuts ? "keyboard" : "list.bullet.rectangle")
                            }
                            .font(.system(size: display.textSize.bodySize - 1, weight: .semibold))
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
                    Text(SearchHighlight.attributed(field.text, terms: terms))
                        .font(index == 0 ? bodyFont.weight(.medium) : bodyFont)
                        .lineLimit(PanelTruncation.lineLimit(base: 1, focused: focused, expanded: expanded))
                        .padding(.horizontal, 4)
                        .background(isFocusedField ? Color.accentColor.opacity(0.25) : .clear, in: RoundedRectangle(cornerRadius: 4))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                        .onTapGesture { onClick?(item.id, index) }
                }
                if display.showTagColumn ? !item.tags.isEmpty : !item.matchedTags.isEmpty {
                    HStack(spacing: 4) {
                        ForEach(item.tags, id: \.self) { tag in
                            TagChip(
                                name: tag, onRemove: nil,
                                isSearchMatch: display.highlightMatches && item.matchedTags.contains(tag)
                            )
                        }
                    }
                    .accessibilityIdentifier("panel.result-tags")
                }
                if let onJump {
                    Button { onJump(item) } label: {
                        Image(systemName: "arrow.up.forward.square")
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(.secondary)
                    .help("在主視窗中顯示 (⌘Enter)")
                    .accessibilityLabel("在主視窗中顯示")
                    .accessibilityIdentifier("panel.result-jump.\(item.itemID)")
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
        .contentShape(Rectangle())
        .onTapGesture { onClick?(item.id, nil) }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("panel.result.\(item.itemID)")
    }
}
