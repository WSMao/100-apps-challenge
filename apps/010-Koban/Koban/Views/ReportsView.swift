import Charts
import LedgerCore
import SwiftUI

struct ReportsView: View {
    @Environment(AppModel.self) private var model
    @State private var month = Date.now
    @State private var kind = RecordKind.expense

    var body: some View {
        NavigationStack {
            let slices = model.ledger.breakdown(kind, inMonthOf: month)
            let totals = model.ledger.totals(inMonthOf: month)
            List {
                Section {
                    MonthSwitcher(month: $month).frame(maxWidth: .infinity)
                    Picker("類型", selection: $kind) {
                        Text("支出").tag(RecordKind.expense)
                        Text("收入").tag(RecordKind.income)
                    }
                    .pickerStyle(.segmented)
                }
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)

                if slices.isEmpty {
                    ContentUnavailableView("這個月沒有資料", systemImage: "chart.pie").listRowBackground(Color.clear)
                } else {
                    Chart(slices, id: \.categoryID) { slice in
                        SectorMark(angle: .value("金額", slice.share), innerRadius: .ratio(0.66), angularInset: 2)
                            .cornerRadius(4)
                            .foregroundStyle(color(slice.categoryID))
                    }
                    .frame(height: 220)
                    .overlay {
                        VStack {
                            Text(kind.title).font(.caption).foregroundStyle(.secondary)
                            Text((kind == .expense ? totals.expense : totals.income).money)
                                .font(.system(.title, design: .rounded, weight: .bold))
                        }
                    }
                    .listRowBackground(Theme.card)

                    ForEach(slices, id: \.categoryID) { slice in
                        NavigationLink {
                            RecordListView(title: model.category(slice.categoryID)?.name ?? "未分類") {
                                $0.categoryID == slice.categoryID && $0.kind == kind
                                    && Calendar.current.isDate($0.date, equalTo: month, toGranularity: .month)
                            }
                        } label: {
                            HStack(spacing: 12) {
                                CategoryIcon(category: model.category(slice.categoryID), size: 34)
                                Text(model.category(slice.categoryID)?.name ?? "未分類")
                                Text(slice.share.formatted(.percent.precision(.fractionLength(0))))
                                    .font(.caption).foregroundStyle(.secondary)
                                Spacer()
                                Text(slice.total.money).font(.system(.body, design: .rounded, weight: .semibold))
                            }
                        }
                        .listRowBackground(Theme.card)
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("報表")
        }
    }

    private func color(_ id: UUID?) -> Color {
        model.category(id).map { Color(hex: $0.color) } ?? .gray
    }
}
