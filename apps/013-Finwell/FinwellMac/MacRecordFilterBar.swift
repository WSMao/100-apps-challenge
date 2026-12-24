import LedgerCore
import SwiftUI

/// 紀錄表格上方的篩選列。
struct MacRecordFilterBar: View {
    @Environment(AppModel.self) private var model
    @Binding var filter: RecordFilter
    /// 切到「自訂」時的起訖：本月 1 號到今天。
    @State private var initialCustom = RecordPeriod.custom(
        from: Calendar.current.dateInterval(of: .month, for: .now)!.start, to: .now)

    private var isFiltering: Bool {
        filter.period != .all || filter.accountID != nil || filter.categoryID != nil || filter.projectID != nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Picker("期間", selection: $filter.period) {
                    Text("全部").tag(RecordPeriod.all)
                    Text("本月").tag(RecordPeriod.thisMonth)
                    Text("上個月").tag(RecordPeriod.lastMonth)
                    Text("今年").tag(RecordPeriod.thisYear)
                    Text("自訂").tag(customTag)
                }
                .accessibilityIdentifier("filter-period")
                Picker("帳戶", selection: $filter.accountID) {
                    Text("全部").tag(UUID?.none)
                    ForEach(model.ledger.accounts) { Text($0.name).tag(UUID?.some($0.id)) }
                }
                .accessibilityIdentifier("filter-account")
                Picker("類別", selection: $filter.categoryID) {
                    Text("全部").tag(UUID?.none)
                    categories(.expense)
                    categories(.income)
                }
                .accessibilityIdentifier("filter-category")
                Picker("專案", selection: $filter.projectID) {
                    Text("全部").tag(UUID?.none)
                    ForEach(model.ledger.projects) { Text($0.name).tag(UUID?.some($0.id)) }
                }
                .accessibilityIdentifier("filter-project")
                if isFiltering {
                    Button("清除篩選") { filter = RecordFilter(searchText: filter.searchText) }
                }
            }
            if case .custom(let from, let to) = filter.period {
                HStack {
                    DatePicker("從", selection: Binding(get: { from }, set: { filter.period = .custom(from: $0, to: to) }),
                               displayedComponents: .date)
                    DatePicker("到", selection: Binding(get: { to }, set: { filter.period = .custom(from: from, to: $0) }),
                               displayedComponents: .date)
                }
                .fixedSize()
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }

    /// 改過起訖日期後，「自訂」仍要是選取中的項目。
    private var customTag: RecordPeriod {
        if case .custom = filter.period { filter.period } else { initialCustom }
    }

    /// 支出與收入有同名類別（例如「其他」），分段顯示。
    private func categories(_ kind: RecordKind) -> some View {
        Section(kind.title) {
            ForEach(model.ledger.categories.filter { $0.kind == kind }) { Text($0.name).tag(UUID?.some($0.id)) }
        }
    }
}
