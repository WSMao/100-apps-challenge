import Charts
import LedgerCore
import SwiftUI

/// 報表：任意期間的收支與比例，以及跨月、跨年比較。
struct MacReportsView: View {
    private enum Page { case analysis, comparison }
    private enum Span { case month, thisYear, all, custom }

    @Environment(AppModel.self) private var model
    @State private var page = Page.analysis
    @State private var kind = RecordKind.expense
    @State private var span = Span.month
    @State private var month = Date.now
    @State private var from = Calendar.current.dateInterval(of: .month, for: .now)!.start
    @State private var to = Date.now
    @State private var dimension = ReportDimension.category
    @State private var unit = ComparisonUnit.month

    private var period: RecordPeriod {
        switch span {
        case .month:
            let interval = Calendar.current.dateInterval(of: .month, for: month)!
            return .custom(from: interval.start, to: interval.end.addingTimeInterval(-1))
        case .thisYear: return .thisYear
        case .all: return .all
        case .custom: return .custom(from: from, to: to)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            controls
            Divider()
            switch page {
            case .analysis: analysis
            case .comparison: comparison
            }
        }
    }

    private var controls: some View {
        VStack(spacing: 8) {
            HStack(spacing: 16) {
                Picker("檢視", selection: $page) {
                    Text("分析").tag(Page.analysis)
                    Text("比較").tag(Page.comparison)
                }
                .accessibilityIdentifier("report-page")
                Picker("類型", selection: $kind) {
                    Text("支出").tag(RecordKind.expense)
                    Text("收入").tag(RecordKind.income)
                }
                .accessibilityIdentifier("report-kind")
                Picker("期間", selection: $span) {
                    Text("單月").tag(Span.month)
                    Text("今年").tag(Span.thisYear)
                    Text("全部").tag(Span.all)
                    Text("自訂").tag(Span.custom)
                }
                .accessibilityIdentifier("report-period")
            }
            .pickerStyle(.segmented)
            .fixedSize()
            switch span {
            case .month:
                MacMonthSwitcher(month: $month)
            case .custom:
                HStack {
                    DatePicker("從", selection: $from, displayedComponents: .date)
                    DatePicker("到", selection: $to, displayedComponents: .date)
                }
                .fixedSize()
            case .thisYear, .all:
                EmptyView()
            }
        }
        .frame(maxWidth: .infinity)
        .padding(10)
    }

    private var analysis: some View {
        let report = model.ledger.report(kind, by: dimension, in: period)
        return List {
            LabeledContent("支出", value: report.totals.expense.money)
                .accessibilityIdentifier("report-expense")
            LabeledContent("收入", value: report.totals.income.money)
                .accessibilityIdentifier("report-income")
            LabeledContent("結餘", value: report.totals.net.money)
            unconvertedWarning(report.totals.unconverted)
            Section {
                ForEach(report.slices, id: \.id) { slice in
                    VStack(spacing: 4) {
                        HStack {
                            Text(name(slice.id)).accessibilityIdentifier("report-slice-name")
                            Text(slice.share.formatted(.percent.precision(.fractionLength(0))))
                                .foregroundStyle(.secondary)
                            Spacer()
                            Text(slice.total.money).monospacedDigit()
                        }
                        ProgressView(value: min(max(slice.share, 0), 1))
                            .tint(color(slice.id))
                            .accessibilityHidden(true)
                    }
                }
                if report.slices.isEmpty {
                    Text("這段期間沒有資料").foregroundStyle(.secondary)
                }
            } header: {
                Picker("分析依據", selection: $dimension) {
                    Text("類別").tag(ReportDimension.category)
                    Text("帳戶").tag(ReportDimension.account)
                    Text("專案").tag(ReportDimension.project)
                }
                .pickerStyle(.segmented)
                .fixedSize()
                .accessibilityIdentifier("report-dimension")
            }
        }
    }

    private var comparison: some View {
        let periods = model.ledger.comparison(by: unit, through: period)
        return List {
            Picker("比較單位", selection: $unit) {
                Text("按月").tag(ComparisonUnit.month)
                Text("按年").tag(ComparisonUnit.year)
            }
            .pickerStyle(.segmented)
            .fixedSize()
            .accessibilityIdentifier("report-unit")

            unconvertedWarning(periods.reduce(0) { $0 + $1.totals.unconverted })

            Chart(periods, id: \.start) { item in
                BarMark(x: .value("期間", title(item.start)), y: .value(kind.title, amount(item.totals)))
                    .foregroundStyle(Theme.color(for: kind))
            }
            .frame(height: 200)

            Grid(alignment: .trailing, horizontalSpacing: 24, verticalSpacing: 6) {
                GridRow {
                    Text("期間").gridColumnAlignment(.leading)
                    Text(kind.title)
                    Text(unit == .month ? "較上月" : "較上年")
                    if unit == .month { Text("較去年同月") }
                    Text("結餘")
                }
                .foregroundStyle(.secondary)
                Divider()
                ForEach(periods.reversed(), id: \.start) { item in
                    GridRow {
                        Text(title(item.start))
                        Text(amount(item.totals).money)
                        Text(change(item.totals, from: item.previous))
                        if let yearAgo = item.yearAgo { Text(change(item.totals, from: yearAgo)) }
                        Text(item.totals.net.money)
                    }
                    .monospacedDigit()
                }
            }
            .frame(maxWidth: .infinity)

            Text(unit == .month ? "按整月計算，截至所選期間結束的那個月。" : "按整年計算，從第一筆紀錄那年起。")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }

    @ViewBuilder private func unconvertedWarning(_ count: Int) -> some View {
        if count > 0 {
            Text("有 \(count) 筆外幣紀錄缺匯率，未計入").foregroundStyle(Theme.expense)
        }
    }

    private func amount(_ totals: Totals) -> Decimal {
        kind == .income ? totals.income : totals.expense
    }

    /// 增減金額；基期不是 0 時附上百分比。
    private func change(_ totals: Totals, from base: Totals) -> String {
        let old = amount(base), difference = amount(totals) - old
        guard difference != 0 else { return "—" }
        let signed = (difference > 0 ? "+" : "") + difference.money
        guard old != 0 else { return signed }
        let ratio = NSDecimalNumber(decimal: difference / old).doubleValue
        return "\(signed) (\(ratio.formatted(.percent.precision(.fractionLength(0)).sign(strategy: .always()))))"
    }

    private func title(_ start: Date) -> String {
        let parts = Calendar.current.dateComponents([.year, .month], from: start)
        return unit == .year ? "\(parts.year!)" : "\(parts.year!)/\(parts.month!)"
    }

    private func name(_ id: UUID?) -> String {
        switch dimension {
        case .category: model.category(id)?.name ?? "未分類"
        case .account: model.account(id)?.name ?? "未知帳戶"
        case .project: model.ledger.projects.first { $0.id == id }?.name ?? "無專案"
        }
    }

    private func color(_ id: UUID?) -> Color {
        guard dimension == .category else { return Theme.accent }
        return model.category(id).map { Color(hex: $0.color) } ?? .gray
    }
}
