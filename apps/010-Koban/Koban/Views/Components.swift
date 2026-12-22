import LedgerCore
import SwiftUI

struct CategoryIcon: View {
    var category: LedgerCore.Category?
    var size: CGFloat = 40

    var body: some View {
        Circle()
            .fill(category.map { Color(hex: $0.color) } ?? Color.gray)
            .frame(width: size, height: size)
            .overlay {
                Image(systemName: category?.symbol ?? "arrow.left.arrow.right")
                    .font(.system(size: size * 0.42, weight: .semibold))
                    .foregroundStyle(.white)
            }
            .accessibilityHidden(true)
    }
}

struct RecordRow: View {
    @Environment(AppModel.self) private var model
    let record: Record

    var body: some View {
        let category = model.category(record.categoryID)
        HStack(spacing: 12) {
            CategoryIcon(category: record.kind == .transfer ? nil : category)
            VStack(alignment: .leading, spacing: 2) {
                Text(title(category)).font(.body.weight(.medium))
                Text(subtitle).font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Text(record.amount.money)
                .font(.system(.title3, design: .rounded, weight: .semibold))
                .foregroundStyle(Theme.color(for: record.kind))
        }
        .padding(.vertical, 4)
        .contentShape(Rectangle())
    }

    private func title(_ category: LedgerCore.Category?) -> String {
        if !record.name.isEmpty { return record.name }
        if record.kind == .transfer { return "轉帳" }
        return record.subcategory ?? category?.name ?? "未分類"
    }

    private var subtitle: String {
        var parts = [model.account(record.accountID)?.name ?? ""]
        if record.kind == .transfer { parts = [parts[0] + " → " + (model.account(record.toAccountID)?.name ?? "")] }
        if !record.merchant.isEmpty { parts.append(record.merchant) }
        return parts.joined(separator: " · ")
    }
}

/// 可點按編輯、左滑刪除的紀錄列。
struct EditableRecordRow: View {
    @Environment(AppModel.self) private var model
    let record: Record
    @State private var editing = false

    var body: some View {
        Button { editing = true } label: { RecordRow(record: record) }
            .buttonStyle(.plain)
            .swipeActions {
                Button("刪除", role: .destructive) { model.update { $0.removeRecord(record.id) } }
            }
            .listRowBackground(Theme.card)
            .sheet(isPresented: $editing) { EntryView(editing: record) }
    }
}

struct RecordListView: View {
    @Environment(AppModel.self) private var model
    let title: String
    let filter: (Record) -> Bool

    var body: some View {
        let records = model.ledger.records.filter(filter).sorted { $0.date > $1.date }
        List {
            ForEach(records) { EditableRecordRow(record: $0) }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .overlay { if records.isEmpty { ContentUnavailableView("沒有紀錄", systemImage: "tray") } }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct MonthSwitcher: View {
    @Binding var month: Date

    var body: some View {
        HStack(spacing: 16) {
            Button { shift(-1) } label: { Image(systemName: "chevron.left") }
                .accessibilityLabel("上個月")
            Text(month.monthTitle).font(.headline).frame(minWidth: 120)
            Button { shift(1) } label: { Image(systemName: "chevron.right") }
                .accessibilityLabel("下個月")
        }
        .buttonStyle(.plain)
    }

    private func shift(_ value: Int) {
        month = Calendar.current.date(byAdding: .month, value: value, to: month)!
    }
}

struct SummaryStrip: View {
    let totals: Totals

    var body: some View {
        HStack {
            item("支出", totals.expense, Theme.expense)
            item("收入", totals.income, Theme.income)
            item("結餘", totals.net, .primary)
        }
        .padding(.vertical, 12)
        .background(Theme.card, in: .rect(cornerRadius: 16))
    }

    private func item(_ title: String, _ value: Decimal, _ color: Color) -> some View {
        VStack(spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Text(value.money)
                .font(.system(.headline, design: .rounded))
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity)
    }
}
