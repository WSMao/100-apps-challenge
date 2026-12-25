import LedgerCore
import SwiftUI

struct MacRecordsView: View {
    @Environment(AppModel.self) private var model
    @State private var filter = RecordFilter()
    @State private var sortOrder = [KeyPathComparator(\RecordRow.date, order: .reverse)]
    /// 選取的紀錄，只會包含目前看得到的列。
    @State private var selection = Set<Record.ID>()
    @Environment(\.undoManager) private var undoManager
    /// 上一次批次操作的結果。帳本再有任何改動（包含復原）就不顯示了。
    @State private var outcome: (message: String, ledger: Ledger)?

    var body: some View {
        let rows = model.ledger.rows(matching: filter, sortedBy: sortOrder)
        VStack(spacing: 0) {
            MacRecordFilterBar(filter: $filter)
            Divider()
            batchBar
            table(rows)
                .overlay {
                    if model.ledger.records.isEmpty {
                        ContentUnavailableView("沒有紀錄", systemImage: "tray", description: Text("按 ⌘N 記一筆"))
                    } else if rows.isEmpty {
                        ContentUnavailableView("找不到符合的紀錄", systemImage: "magnifyingglass", description: Text("換個搜尋字詞或篩選條件"))
                    }
                }
        }
        .searchable(text: $filter.searchText, prompt: "名稱、商家、備註")
        // 被篩掉的列同時取消選取，批次操作才不會動到看不見的紀錄。
        .onChange(of: rows.map(\.id)) { _, ids in selection.formIntersection(ids) }
    }

    @ViewBuilder
    private var batchBar: some View {
        let message = outcome.flatMap { $0.ledger == model.ledger ? $0.message : nil }
        if !selection.isEmpty || message != nil {
            HStack {
                if !selection.isEmpty {
                    Text("已選取 \(selection.count) 筆")
                    MacBatchActions(ids: selection, perform: perform)
                }
                Spacer()
                if let message {
                    Text(message).foregroundStyle(.secondary).accessibilityIdentifier("batch-outcome")
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .menuStyle(.button)
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            Divider()
        }
    }

    private func perform(_ edit: RecordBatchEdit, on ids: Set<Record.ID>) {
        let changed = model.apply(edit, to: ids, undoManager: undoManager)
        outcome = (edit.summary(changed: changed, selected: ids.count), model.ledger)
    }

    private func table(_ rows: [RecordRow]) -> some View {
        Table(rows, selection: $selection, sortOrder: $sortOrder) {
            // 欄寬要讓最小視窗也看得到金額欄。
            TableColumn("日期", value: \.date) { Text($0.date.slashTitle) }
                .width(min: 80, ideal: 85)
            TableColumn("名稱", value: \.title) { row in
                Text(row.title).accessibilityIdentifier("recordTitle")
            }
            .width(min: 70, ideal: 100)
            TableColumn("類別", value: \.categoryName) { Text($0.categoryName) }
                .width(min: 40, ideal: 55)
            TableColumn("帳戶", value: \.accountName) { Text($0.accountName) }
                .width(min: 60, ideal: 90)
            TableColumn("專案", value: \.projectName) { Text($0.projectName) }
                .width(min: 50, ideal: 65)
            TableColumn("金額", value: \.amount) { row in
                Text(row.record.amountText)
                    .monospacedDigit()
                    .foregroundStyle(Theme.color(for: row.record))
                    .frame(maxWidth: .infinity, alignment: .trailing)
                    .accessibilityIdentifier("recordAmount")
            }
            .width(min: 60, ideal: 75)
        }
        .contextMenu(forSelectionType: Record.ID.self) { ids in
            if !ids.isEmpty {
                MacBatchActions(ids: ids, perform: perform)
            }
        }
        .onDeleteCommand(perform: selection.isEmpty ? nil : { perform(.delete, on: selection) })
    }
}
