import AppKit
import SwiftUI

/// Content of a pinned filter window: read-only and live. Keyword pins list hierarchical results; App / Sheet pins
/// show the Sheet with the Panel's adaptive layout. Both follow the panel's /sort and /view settings.
struct PinnedFilterView: View {
    @ObservedObject var store: ShortcutStore
    @ObservedObject var model: PinnedFilterModel

    var body: some View {
        PinnedFilterContent(store: store, model: model).panelThemed(model.settings)
    }
}

private struct PinnedFilterContent: View {
    @ObservedObject var store: ShortcutStore
    @ObservedObject var model: PinnedFilterModel
    @Environment(\.panelTheme) private var theme
    @State private var toast: String?

    var body: some View {
        Group {
            if model.showsResults {
                PanelSearchResultsList(
                    results: model.results, cursor: model.cursor, listFocused: true,
                    display: model.settings.settings,
                    applicationLookup: { id in store.applications.first { $0.id == id } },
                    onClick: { id, field in model.clickResult(itemID: id, field: field) }
                )
            } else {
                sheetContent
            }
        }
        .frame(minWidth: 320, minHeight: 240)
        .background(Color(hex: theme.palette.panel))
        .accessibilityIdentifier("pinned.filter-window")
        .onChange(of: model.copyFeedback) { message in
            if let message {
                toast = message
                model.clearCopyFeedback()
                DispatchQueue.main.asyncAfter(deadline: .now() + 2) { toast = nil }
            }
        }
        .overlay(alignment: .bottom) {
            if let toast {
                Text(toast)
                    .accessibilityIdentifier("key-value.copy-feedback")
                    .padding(10)
                    .background(.regularMaterial, in: Capsule())
                    .padding()
            }
        }
    }

    @ViewBuilder
    private var sheetContent: some View {
        if let application = model.application, let sheet = model.displayedSheet {
            VStack(spacing: 0) {
                if !model.tabSheets.isEmpty {
                    tabs(selectedID: sheet.id)
                    Rectangle().fill(Color(hex: theme.palette.border)).frame(height: 1)
                }
                PanelSheetContentView(
                    application: application,
                    sheet: sheet,
                    settings: model.settings.settings.viewSettings,
                    display: model.settings.settings,
                    content: model.content,
                    isFocused: true,
                    onClick: { index, field in model.clickContentCell(index: index, field: field) },
                    onColumnWidthsChange: { widths in model.settings.update { $0.setColumnWidths(widths, for: sheet.id) } }
                )
                .id(sheet.id)
            }
        } else {
            Text("找不到內容").foregroundStyle(Color(hex: theme.palette.subtext)).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func tabs(selectedID: String) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(model.tabSheets) { sheet in
                    let isSelected = sheet.id == selectedID
                    Button { model.browseSheet(sheet.id) } label: {
                        Label(sheet.name, systemImage: sheet.kind.panelSymbolName)
                            .font(.callout.weight(isSelected ? .medium : .regular))
                            .lineLimit(1)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .foregroundStyle(Color(hex: isSelected ? theme.palette.text : theme.palette.subtext))
                            .background(isSelected ? Color(hex: theme.palette.sheetHeader) : .clear,
                                        in: RoundedRectangle(cornerRadius: 6))
                            .overlay(RoundedRectangle(cornerRadius: 6).stroke(
                                isSelected ? Color(hex: theme.palette.border) : .clear, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("pinned.sheet-tab.\(sheet.id)")
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
        }
    }
}

/// Titled floating panel; keys and ⌘C go to the model (⌘C arrives via `performKeyEquivalent`).
final class PinnedFilterPanel: NSPanel {
    var model: PinnedFilterModel?

    override var canBecomeKey: Bool { true }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown,
           event.modifierFlags.intersection([.command, .control, .option]).isEmpty,
           MainActor.assumeIsolated({ model?.handle(keyCode: event.keyCode) }) == true {
            return
        }
        super.sendEvent(event)
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.type == .keyDown,
           event.modifierFlags.intersection([.command, .control, .option, .shift]) == .command,
           event.charactersIgnoringModifiers == "c",
           MainActor.assumeIsolated({ model?.copyFocusedField() }) == true {
            return true
        }
        return super.performKeyEquivalent(with: event)
    }
}
