import SwiftUI

/// Hierarchical App → Sheet → item results for the menu panel's keyword chips, drawn as nested boxes:
/// App box (header strip) > Sheet box (kind icon, name, kind tag) > Key | Value rows with hairlines.
struct PanelSearchResultsList: View {
    let results: PanelSearchResults
    let cursor: PanelResultCursor
    let listFocused: Bool
    var display = PanelSettings()
    /// Finds an App by id to show its logo; nil shows the `APP` tag.
    var applicationLookup: ((String) -> ShortcutApplication?)?
    /// Mouse click on a row: the row's id and the clicked field (nil = outside the fields).
    var onClick: ((String, Int?) -> Void)?
    /// Jump button of a row; nil hides the button.
    var onJump: ((PanelResultItem) -> Void)?

    @Environment(\.panelTheme) private var theme

    private var palette: PanelPalette { theme.palette }
    private var terms: [String] { display.highlightMatches ? results.terms : [] }
    private var bodyFont: Font { .system(size: display.textSize.bodySize) }
    private var monoFont: Font { .system(size: display.textSize.bodySize - 1, design: .monospaced) }

    private func highlighted(_ text: String) -> AttributedString {
        SearchHighlight.attributed(
            text, terms: terms, hit: (Color(hex: palette.hitBackground), Color(hex: palette.hitText))
        )
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    if results.isEmpty {
                        Text("沒有符合的結果")
                            .foregroundStyle(Color(hex: palette.subtext))
                            .padding(12)
                            .accessibilityIdentifier("panel.results.empty")
                    }
                    ForEach(results.apps) { app in appBox(app) }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
            }
            .onChange(of: cursor.itemID) { id in
                if let id { proxy.scrollTo(id) }
            }
        }
        .accessibilityIdentifier("panel.results")
    }

    private func appBox(_ app: PanelResultApp) -> some View {
        let count = app.sheets.reduce(0) { $0 + $1.items.count }
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                AppLogoOrTag(application: applicationLookup?(app.id))
                Text(highlighted(app.name))
                    .font(.system(size: display.textSize.bodySize + 1, weight: .semibold))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityIdentifier("panel.result-app.\(app.id)")
                Text("\(count)")
                    .font(.system(size: 12, design: .monospaced))
                    .foregroundStyle(Color(hex: palette.subtext))
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 9)
            .background(Color(hex: palette.appHeader))
            .overlay(alignment: .bottom) { Rectangle().fill(Color(hex: palette.appBorder)).frame(height: 1) }
            VStack(alignment: .leading, spacing: 10) {
                ForEach(app.sheets) { sheetBox($0) }
            }
            .padding(10)
        }
        .background(Color(hex: palette.inner))
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color(hex: palette.appBorder), lineWidth: 1))
    }

    private func sheetBox(_ sheet: PanelResultSheet) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: sheet.kind.panelSymbolName)
                    .font(.system(size: 12))
                    .foregroundStyle(Color(hex: palette.blue))
                Text(highlighted(sheet.name))
                    .font(.system(size: display.textSize.bodySize - 1, weight: .semibold))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityIdentifier("panel.result-sheet.\(sheet.id)")
                KindTag(text: sheet.kind.panelKindLabel)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(Color(hex: palette.sheetHeader))
            ForEach(sheet.items) { item in
                row(item).id(item.id)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(hex: palette.border), lineWidth: 1))
    }

    private func fieldBackground(_ active: Bool) -> some View {
        RoundedRectangle(cornerRadius: 4).fill(active ? Color(hex: palette.accent).opacity(0.25) : .clear)
    }

    private func row(_ item: PanelResultItem) -> some View {
        let focused = listFocused && cursor.itemID == item.id
        let expanded = focused && cursor.expanded
        return VStack(alignment: .leading, spacing: 0) {
            KeyValueColumns {
                if let key = item.fields.first {
                    Text(highlighted(key.text))
                        .font(bodyFont.weight(.semibold))
                        .lineLimit(PanelTruncation.lineLimit(base: 1, focused: focused, expanded: expanded))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(fieldBackground(focused && cursor.fieldIndex == 0))
                        .overlay(alignment: .trailing) { Rectangle().fill(Color(hex: palette.rowLine)).frame(width: 1) }
                        .contentShape(Rectangle())
                        .onTapGesture { onClick?(item.id, 0) }
                }
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    valueView(item, focused: focused, expanded: expanded)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(2)
                        .background(fieldBackground(focused && cursor.fieldIndex == 1))
                        .contentShape(Rectangle())
                        .onTapGesture { onClick?(item.id, 1) }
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
                        .foregroundStyle(Color(hex: palette.subtext))
                        .help("在主視窗中顯示 (⌘Enter)")
                        .accessibilityLabel("在主視窗中顯示")
                        .accessibilityIdentifier("panel.result-jump.\(item.itemID)")
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
            }
            if expanded {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(item.fields.enumerated()), id: \.offset) { _, field in
                        Text("\(field.name)：\(field.text)").textSelection(.enabled)
                    }
                    if !item.notes.isEmpty { Text(item.notes).foregroundStyle(Color(hex: palette.subtext)) }
                }
                .padding(8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color(hex: palette.sheetHeader), in: RoundedRectangle(cornerRadius: 6))
                .padding(8)
                .accessibilityIdentifier("panel.result-preview")
            }
        }
        .background(focused ? Color(hex: palette.accent).opacity(0.10) : .clear)
        .overlay(alignment: .top) { Rectangle().fill(Color(hex: palette.rowLine)).frame(height: 1) }
        .contentShape(Rectangle())
        .onTapGesture { onClick?(item.id, nil) }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("panel.result.\(item.itemID)")
    }

    @ViewBuilder
    private func valueView(_ item: PanelResultItem, focused: Bool, expanded: Bool) -> some View {
        if item.kind == .shortcut, !item.keys.isEmpty {
            HStack(spacing: 5) {
                ForEach(Array(item.keys.enumerated()), id: \.offset) { _, key in
                    Keycap(text: key, size: display.textSize.captionSize)
                }
            }
        } else if item.fields.count > 1 {
            Text(highlighted(item.fields[1].text))
                .font(monoFont)
                .foregroundStyle(Color(hex: palette.mono))
                .lineLimit(PanelTruncation.lineLimit(base: 1, focused: focused, expanded: expanded))
        }
    }
}
