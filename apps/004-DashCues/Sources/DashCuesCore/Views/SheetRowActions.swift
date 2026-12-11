import SwiftUI

/// The add (and, for Key-Value sheets, 標籤欄 toggle) buttons that sit on the same row as the search box.
struct SheetRowActions: View {
    @ObservedObject var store: ShortcutStore
    let applicationID: String
    let sheet: AppSheet
    let navigation: TableKeyboardNavigation?
    var onError: (String) -> Void = { _ in }

    private var keyValueSheet: KeyValueCheatsheet? {
        guard case .keyValue(let cheatsheet) = sheet else { return nil }
        return store.application(id: applicationID)?.keyValueCheatsheets.first { $0.id == cheatsheet.id } ?? cheatsheet
    }

    private var shortcutSheet: ShortcutSheet? {
        guard case .shortcuts(let shortcuts) = sheet else { return nil }
        guard let app = store.application(id: applicationID) else { return shortcuts }
        for case .shortcuts(let current) in app.sheets where current.id == shortcuts.id {
            return current
        }
        return shortcuts
    }

    var body: some View {
        HStack(spacing: 8) {
            if let cheatsheet = keyValueSheet {
                Button { toggleTagColumn(cheatsheet) } label: {
                    Image(systemName: cheatsheet.showsTagColumn ? "tag.fill" : "tag")
                        .foregroundStyle(cheatsheet.showsTagColumn ? Color.accentColor : Color.secondary)
                }
                .modifier(NotKeyboardFocusable())
                .help(cheatsheet.showsTagColumn ? "隱藏標籤欄" : "顯示標籤欄")
                .accessibilityLabel("標籤欄")
                .accessibilityValue(cheatsheet.showsTagColumn ? "顯示中" : "已隱藏")
                .accessibilityIdentifier("key-value.toggle-tag-column")
                Button { _ = navigation?.onAddRequested?() } label: {
                    Label("新增項目", systemImage: "plus")
                }
                .accessibilityIdentifier("key-value.add-item")
            } else {
                if let shortcutSheet {
                    ShortcutCaseSensitiveToggle(
                        store: store,
                        applicationID: applicationID,
                        sheetID: shortcutSheet.id,
                        isOn: shortcutSheet.caseSensitiveRecording,
                        onError: onError
                    )
                }
                Button { _ = navigation?.onAddRequested?() } label: {
                    Label("新增快捷鍵", systemImage: "plus")
                }
                .testAnchor("shortcuts.add")
            }
        }
    }

    private func toggleTagColumn(_ cheatsheet: KeyValueCheatsheet) {
        let turningOff = cheatsheet.showsTagColumn
        if turningOff, navigation?.selectedColumn == .tag { navigation?.selectedColumn = .key }
        do {
            try store.updateKeyValueLayout(
                cheatsheetID: cheatsheet.id, applicationID: applicationID, showsTagColumn: !turningOff
            )
        } catch {
            onError(error.localizedDescription)
        }
    }
}

/// Per-Sheet checkbox controlling whether keyboard recording in the Editor preserves letter case.
struct ShortcutCaseSensitiveToggle: View {
    @ObservedObject var store: ShortcutStore
    let applicationID: String
    let sheetID: String
    let isOn: Bool
    var onError: (String) -> Void = { _ in }

    var body: some View {
        Toggle("區分大小寫", isOn: Binding(
            get: { isOn },
            set: { enabled in
                do {
                    try store.updateShortcutSheetCaseSensitiveRecording(
                        enabled, sheetID: sheetID, applicationID: applicationID
                    )
                } catch {
                    onError(error.localizedDescription)
                }
            }
        ))
        .toggleStyle(.checkbox)
        .modifier(NotKeyboardFocusable())
        .help("勾選時錄製快捷鍵依實際輸入區分大小寫；未勾選時一律錄製為大寫")
        .testAnchor("shortcuts.case-sensitive")
    }
}
