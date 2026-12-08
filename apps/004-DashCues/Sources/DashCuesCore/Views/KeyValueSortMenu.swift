import SwiftUI

/// Sort menu (無 / 標籤) for one Key-Value sheet. The choice lives in the store, so the main
/// window, popover and pinned window always show the same value.
struct KeyValueSortMenu: View {
    @ObservedObject var store: ShortcutStore
    let applicationID: String
    let cheatsheetID: String
    var onError: (String) -> Void = { _ in }

    private var sort: KeyValueSort {
        store.application(id: applicationID)?
            .keyValueCheatsheets.first { $0.id == cheatsheetID }?.sort ?? .none
    }

    var body: some View {
        Picker("排序", selection: Binding(
            get: { sort },
            set: { newSort in
                do {
                    try store.updateKeyValueLayout(cheatsheetID: cheatsheetID, applicationID: applicationID, sort: newSort)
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
        .accessibilityIdentifier("key-value.sort")
    }
}
