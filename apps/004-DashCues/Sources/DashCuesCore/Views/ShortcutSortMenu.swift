import SwiftUI

/// Sort menu (無 / 標籤) for one shortcut sheet. Stored in the sheet, so every window shows the same value.
struct ShortcutSortMenu: View {
    @ObservedObject var store: ShortcutStore
    let applicationID: String
    let sheetID: String
    var onError: (String) -> Void = { _ in }

    private var sort: KeyValueSort {
        guard let app = store.application(id: applicationID) else { return .none }
        for case .shortcuts(let sheet) in app.sheets where sheet.id == sheetID { return sheet.sort }
        return .none
    }

    var body: some View {
        Picker("排序", selection: Binding(
            get: { sort },
            set: { newSort in
                do {
                    try store.updateShortcutSheetSort(newSort, sheetID: sheetID, applicationID: applicationID)
                } catch {
                    onError(error.localizedDescription)
                }
            }
        )) {
            ForEach(KeyValueSort.allCases, id: \.self) { option in
                Text("排序：\(option.title)").tag(option)
            }
        }
        .labelsHidden()
        .pickerStyle(.menu)
        .fixedSize()
        .help("排序方式")
        .accessibilityLabel("排序")
        .accessibilityValue(sort.title)
        .accessibilityIdentifier("shortcuts.sort")
    }
}
