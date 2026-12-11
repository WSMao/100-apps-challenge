import SwiftUI

/// Search-first Panel: search field with filter chips, then the App list, or (with an App chip)
/// the App's Sheet tabs and content.
struct MenuPanelView: View {
    @ObservedObject var store: ShortcutStore
    @ObservedObject var model: MenuPanelModel

    var body: some View {
        MenuPanelContent(store: store, model: model).panelThemed(model.settings)
    }
}

private struct MenuPanelContent: View {
    @ObservedObject var store: ShortcutStore
    @ObservedObject var model: MenuPanelModel
    @Environment(\.panelTheme) private var theme
    @FocusState private var searchFieldFocused: Bool
    @State private var errorMessage: String?
    @State private var successMessage: String?

    var body: some View {
        let p = theme.palette
        return VStack(spacing: 0) {
            searchBar
            if let hint = model.pinHint {
                Text(hint)
                    .font(.callout)
                    .foregroundStyle(.orange)
                    .padding(8)
                    .frame(maxWidth: .infinity)
                    .background(Color.orange.opacity(0.12))
                    .accessibilityIdentifier("panel.pin-hint")
            }
            Group {
                if model.isCommandMode {
                    SlashCommandListView(model: model)
                } else if model.isAppsPickerActive {
                    AppsPickerView(model: model)
                } else if model.isSearching {
                    PanelSearchResultsList(
                        results: model.searchResults, cursor: model.resultCursor,
                        listFocused: model.filter.focus == .list,
                        display: model.settings.settings,
                        applicationLookup: { id in store.applications.first { $0.id == id } },
                        onClick: { id, field in model.clickResult(itemID: id, field: field) },
                        onJump: { model.jump(to: $0) }
                    )
                } else if let application = model.chipApplication {
                    applicationContent(application)
                } else {
                    applicationList
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .overlay { PanelSettingsOverlayView(overlay: model.overlay, settingsStore: model.settings) }
        }
        .background(Color(hex: p.panel))
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color(hex: p.border), lineWidth: 1))
        .accessibilityIdentifier("dashcues.Panel")
        .onChange(of: model.pinHint) { hint in
            guard let hint else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                if model.pinHint == hint { model.clearPinHint() }
            }
        }
        .onChange(of: model.copyFeedback) { message in
            if let message {
                successMessage = message
                model.clearCopyFeedback()
            }
        }
        .alert("無法完成操作", isPresented: Binding(
            get: { errorMessage != nil },
            set: { if !$0 { errorMessage = nil } }
        )) {
            Button("好", role: .cancel) { errorMessage = nil }
        } message: {
            Text(errorMessage ?? "")
        }
        .overlay(alignment: .bottom) {
            if let successMessage {
                Text(successMessage)
                    .accessibilityIdentifier("key-value.copy-feedback")
                    .padding(10)
                    .background(.regularMaterial, in: Capsule())
                    .padding()
                    .onAppear {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.successMessage = nil }
                    }
            }
        }
    }

    // MARK: Search bar

    private var searchBar: some View {
        let p = theme.palette
        return HStack(spacing: 10) {
            Text("›")
                .font(.system(size: 18, design: .monospaced))
                .foregroundStyle(Color(hex: p.accent))
            ForEach(Array(model.filter.chips.enumerated()), id: \.offset) { _, chip in
                Text(model.chipTitle(chip))
                    .font(.system(size: 13, design: .monospaced))
                    .lineLimit(1)
                    .foregroundStyle(Color(hex: p.accent))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(Color(hex: p.accentBackground), in: RoundedRectangle(cornerRadius: 6))
                    .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color(hex: p.accentBorder), lineWidth: 1))
                    .accessibilityIdentifier("panel.chip")
            }
            TextField(
                model.filter.chips.isEmpty ? "搜尋 App" : "篩選",
                text: Binding(get: { model.filter.pendingText }, set: { model.setPendingText($0) })
            )
            .textFieldStyle(.plain)
            .font(.system(size: 17, design: .monospaced))
            .foregroundStyle(Color(hex: p.text))
            .focused($searchFieldFocused)
            .accessibilityIdentifier("panel.search-field")
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .background(Color(hex: p.bar))
        .overlay(alignment: .bottom) { Rectangle().fill(Color(hex: p.border)).frame(height: 1) }
        .onChange(of: searchFieldFocused) { focused in
            if focused { model.focusSearchField() }
        }
        .onChange(of: model.filter.focus) { focus in
            searchFieldFocused = (focus == .searchField)
        }
        .onAppear { DispatchQueue.main.async { searchFieldFocused = true } }
    }

    // MARK: App list

    private var applicationList: some View {
        let apps = model.visibleApplications
        return ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 4) {
                    let pinned = apps.filter(\.isPinned)
                    if !pinned.isEmpty {
                        sectionTitle("釘選的應用程式")
                        ForEach(pinned) { applicationRow($0).id($0.id) }
                    }
                    let others = apps.filter { !$0.isPinned }
                    if !others.isEmpty {
                        if !pinned.isEmpty { Rectangle().fill(Color(hex: theme.palette.border)).frame(height: 1).padding(.vertical, 4) }
                        sectionTitle("其他應用程式")
                        ForEach(others) { applicationRow($0).id($0.id) }
                    }
                    if apps.isEmpty {
                        Text("沒有符合的 App")
                            .foregroundStyle(Color(hex: theme.palette.subtext))
                            .padding(12)
                    }
                }
                .padding(12)
            }
            .onChange(of: model.highlightedAppID) { id in
                if let id { proxy.scrollTo(id) }
            }
        }
    }

    private func sectionTitle(_ title: String) -> some View {
        Text(title)
            .font(.caption.weight(.semibold))
            .foregroundStyle(Color(hex: theme.palette.subtext))
            .padding(.horizontal, 10)
            .padding(.top, 5)
            .padding(.bottom, 2)
    }

    private func applicationRow(_ application: ShortcutApplication) -> some View {
        let highlighted = model.filter.focus == .list && model.highlightedAppID == application.id
        return Button {
            model.selectApp(application.id)
        } label: {
            HStack(spacing: 8) {
                ApplicationIconView(application: application, size: 20)
                Text(application.name).lineLimit(1).foregroundStyle(Color(hex: theme.palette.text))
                Spacer(minLength: 0)
                Text("\(application.shortcuts.count)")
                    .font(.system(size: 12, design: .monospaced))
                    .foregroundStyle(Color(hex: theme.palette.subtext))
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .background(highlighted ? Color(hex: theme.palette.appHeader) : .clear, in: RoundedRectangle(cornerRadius: 6))
            .overlay(RoundedRectangle(cornerRadius: 6).stroke(highlighted ? Color(hex: theme.palette.appBorder) : .clear, lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("panel.application.\(application.id)")
    }

    // MARK: App content

    private func applicationContent(_ application: ShortcutApplication) -> some View {
        VStack(spacing: 0) {
            sheetTabs(for: application)
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
            Rectangle().fill(Color(hex: theme.palette.border)).frame(height: 1)
            sheetContent(application)
        }
    }

    private func sheetTabs(for application: ShortcutApplication) -> some View {
        let selectedID = model.displayedSheet?.id
        let tabsFocused = model.filter.focus == .list && model.filter.sheetID == nil && !model.contentEntered
        let sheets = model.filter.sheetID == nil
            ? application.sheets
            : application.sheets.filter { $0.id == selectedID }
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(sheets) { sheet in
                    let isSelected = sheet.id == selectedID
                    Button {
                        if model.filter.sheetID == nil { model.confirmSheet(sheet.id) }
                    } label: {
                        Label(sheet.name, systemImage: sheet.kind.panelSymbolName)
                            .font(.callout.weight(isSelected ? .medium : .regular))
                            .lineLimit(1)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .foregroundStyle(Color(hex: isSelected ? theme.palette.text : theme.palette.subtext))
                            .background(
                                isSelected ? Color(hex: tabsFocused ? theme.palette.accentBackground : theme.palette.sheetHeader) : .clear,
                                in: RoundedRectangle(cornerRadius: 6)
                            )
                            .overlay(RoundedRectangle(cornerRadius: 6).stroke(
                                isSelected ? Color(hex: tabsFocused ? theme.palette.accentBorder : theme.palette.border) : .clear, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("panel.sheet-tab.\(sheet.id)")
                    .accessibilityValue(isSelected ? "已選取" : "未選取")
                }
            }
        }
    }

    @ViewBuilder
    private func sheetContent(_ application: ShortcutApplication) -> some View {
        if let sheet = model.displayedSheet {
            PanelSheetContentView(
                application: application,
                sheet: sheet,
                settings: model.settings.settings.viewSettings,
                display: model.settings.settings,
                content: model.content,
                isFocused: model.isContentFocused,
                onClick: { index, field in model.clickContentCell(index: index, field: field) },
                onColumnWidthsChange: { widths in model.settings.update { $0.setColumnWidths(widths, for: sheet.id) } }
            )
            .id(sheet.id)
        }
    }
}
