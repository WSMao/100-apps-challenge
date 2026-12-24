import LedgerCore
import SwiftUI

struct MacRecordsView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let records = model.ledger.records.sorted { $0.date > $1.date }
        Table(records) {
            TableColumn("日期") { Text($0.date.slashTitle) }
                .width(min: 80, ideal: 100)
            TableColumn("名稱") { record in
                Text(record.title(category: model.category(record.categoryID)))
                    .accessibilityIdentifier("recordTitle")
            }
            TableColumn("類別") { record in
                Text(record.kind == .transfer ? "轉帳" : model.category(record.categoryID)?.name ?? "未分類")
            }
            TableColumn("帳戶") { record in
                let account = model.account(record.accountID)?.name ?? ""
                Text(record.kind == .transfer ? "\(account) → \(model.account(record.toAccountID)?.name ?? "")" : account)
            }
            TableColumn("專案") { record in
                Text(model.ledger.projects.first { $0.id == record.projectID }?.name ?? "")
            }
            TableColumn("金額") { record in
                Text(record.amount.money)
                    .monospacedDigit()
                    .foregroundStyle(Theme.color(for: record.kind))
                    .frame(maxWidth: .infinity, alignment: .trailing)
                    .accessibilityIdentifier("recordAmount")
            }
            .width(min: 80, ideal: 100)
        }
        .overlay {
            if records.isEmpty {
                ContentUnavailableView("沒有紀錄", systemImage: "tray", description: Text("按 ⌘N 記一筆"))
            }
        }
    }
}
