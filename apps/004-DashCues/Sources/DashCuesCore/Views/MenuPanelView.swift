import SwiftUI

/// Search-first menu panel: search field with filter chips, then the App list, or (with an App chip)
/// the App's Sheet tabs and content.
struct MenuPanelView: View {
    @ObservedObject var store: ShortcutStore
    @ObservedObject var model: MenuPanelModel
    @FocusState private var searchFieldFocused: Bool
    @State private var errorMessage: String?
    @State private var successMessage: String?

    var body: some View {
        VStack(spacing: 0) {
            searchBar
                .padding(12)
            Divider()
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
        .background(Color(nsColor: .windowBackgroundColor))
        .accessibilityIdentifier("dashcues.menu-panel")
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
        HStack(spacing: 6) {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            ForEach(Array(model.filter.chips.enumerated()), id: \.offset) { _, chip in
                Text(model.chipTitle(chip))
                    .font(.callout.weight(.medium))
                    .lineLimit(1)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Color.accentColor.opacity(0.18), in: Capsule())
                    .accessibilityIdentifier("panel.chip")
            }
            TextField(
                model.filter.chips.isEmpty ? "搜尋 App" : "篩選",
                text: Binding(get: { model.filter.pendingText }, set: { model.setPendingText($0) })
            )
            .textFieldStyle(.plain)
            .font(.title3)
            .focused($searchFieldFocused)
            .accessibilityIdentifier("panel.search-field")
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(Color(nsColor: .textBackgroundColor), in: RoundedRectangle(cornerRadius: 8))
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .stroke(searchFieldFocused ? Color.orange : Color(nsColor: .separatorColor), lineWidth: searchFieldFocused ? 2 : 1)
        )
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
                        if !pinned.isEmpty { Divider().padding(.vertical, 4) }
                        sectionTitle("其他應用程式")
                        ForEach(others) { applicationRow($0).id($0.id) }
                    }
                    if apps.isEmpty {
                        Text("沒有符合的 App")
                            .foregroundStyle(.secondary)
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
            .foregroundStyle(.secondary)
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
                Text(application.name).lineLimit(1)
                Spacer(minLength: 0)
                Text("\(application.shortcuts.count)")
                    .font(.caption2)
                    .foregroundStyle(.tertiary)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .background(highlighted ? Color.accentColor.opacity(0.18) : .clear, in: RoundedRectangle(cornerRadius: 6))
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
            Divider()
            sheetContent(application)
        }
    }

    private func sheetTabs(for application: ShortcutApplication) -> some View {
        let selectedID = model.displayedSheet?.id
        let tabsFocused = model.filter.focus == .list && model.filter.sheetID == nil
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
                        Label(sheet.name, systemImage: sheet.kind == .shortcuts ? "keyboard" : "list.bullet.rectangle")
                            .font(.callout.weight(isSelected ? .medium : .regular))
                            .lineLimit(1)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .foregroundStyle(isSelected ? Color.primary : Color.secondary)
                            .background(
                                isSelected
                                    ? (tabsFocused ? Color.accentColor.opacity(0.25) : Color(nsColor: .unemphasizedSelectedContentBackgroundColor))
                                    : .clear,
                                in: RoundedRectangle(cornerRadius: 6)
                            )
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
                isFocused: model.filter.focus == .list && model.filter.sheetID != nil,
                onClick: { index, field in model.clickContentCell(index: index, field: field) }
            )
            .id(sheet.id)
        }
    }
}
