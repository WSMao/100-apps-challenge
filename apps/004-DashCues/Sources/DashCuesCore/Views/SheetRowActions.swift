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
                .accessibilityIdentifier("key-value.add-entry")
            } else {
                Button { _ = navigation?.onAddRequested?() } label: {
                    Label("新增快捷鍵", systemImage: "plus")
                }
                .accessibilityIdentifier("shortcuts.add")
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
