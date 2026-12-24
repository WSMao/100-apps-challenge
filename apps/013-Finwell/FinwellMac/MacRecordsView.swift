import LedgerCore
import SwiftUI

struct MacRecordsView: View {
    @Environment(AppModel.self) private var model
    @State private var filter = RecordFilter()
    @State private var sortOrder = [KeyPathComparator(\RecordRow.date, order: .reverse)]
    /// 選取的紀錄，只會包含目前看得到的列。
    @State private var selection = Set<Record.ID>()

    var body: some View {
        let rows = model.ledger.rows(matching: filter, sortedBy: sortOrder)
        VStack(spacing: 0) {
            MacRecordFilterBar(filter: $filter)
            Divider()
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
                Text(row.amount.money)
                    .monospacedDigit()
                    .foregroundStyle(Theme.color(for: row.record.kind))
                    .frame(maxWidth: .infinity, alignment: .trailing)
                    .accessibilityIdentifier("recordAmount")
            }
            .width(min: 60, ideal: 75)
        }
    }
}
