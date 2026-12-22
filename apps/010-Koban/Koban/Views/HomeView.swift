import LedgerCore
import SwiftUI

struct HomeView: View {
    @Environment(AppModel.self) private var model
    @Binding var selectedDay: Date
    @State private var showsFullMonth = true
    private let calendar = Calendar.current

    var body: some View {
        VStack(spacing: 12) {
            header
            SummaryStrip(totals: model.ledger.totals(inMonthOf: selectedDay)).padding(.horizontal)
            calendarGrid.padding(.horizontal)
            dayList
        }
        .background(Theme.background)
    }

    private var header: some View {
        HStack {
            MonthSwitcher(month: $selectedDay)
            Spacer()
            Button("今天") { selectedDay = .now }
            Button { withAnimation { showsFullMonth.toggle() } } label: {
                Image(systemName: showsFullMonth ? "rectangle.compress.vertical" : "calendar")
            }
            .accessibilityLabel(showsFullMonth ? "只顯示本週" : "顯示整月")
        }
        .padding(.horizontal)
        .padding(.top, 8)
    }

    private var calendarGrid: some View {
        let spentByDay = Dictionary(grouping: model.ledger.records(inMonthOf: selectedDay).filter { $0.kind == .expense }) {
            calendar.startOfDay(for: $0.date)
        }.mapValues { Ledger.totals(of: $0).expense }

        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 2), count: 7), spacing: 4) {
            ForEach(Array(weekdaySymbols.enumerated()), id: \.offset) { _, symbol in
                Text(symbol).font(.caption2).foregroundStyle(.secondary)
            }
            ForEach(Array(visibleDays.enumerated()), id: \.offset) { _, day in
                if let day {
                    dayCell(day, spent: spentByDay[day])
                } else {
                    Color.clear.frame(height: 40)
                }
            }
        }
        .padding(8)
        .background(Theme.card, in: .rect(cornerRadius: 16))
    }

    private func dayCell(_ day: Date, spent: Decimal?) -> some View {
        let selected = calendar.isDate(day, inSameDayAs: selectedDay)
        return Button { selectedDay = day } label: {
            VStack(spacing: 1) {
                Text("\(calendar.component(.day, from: day))")
                    .font(.system(.subheadline, design: .rounded, weight: calendar.isDateInToday(day) ? .bold : .regular))
                    .foregroundStyle(selected ? .white : calendar.isDateInToday(day) ? Theme.accent : .primary)
                Text(spent?.money ?? " ")
                    .font(.system(size: 9, design: .rounded))
                    .foregroundStyle(selected ? .white : Theme.expense)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .frame(maxWidth: .infinity, minHeight: 40)
            .background(selected ? Theme.accent : .clear, in: .rect(cornerRadius: 10))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var weekdaySymbols: [String] {
        let symbols = ["日", "一", "二", "三", "四", "五", "六"]
        let first = calendar.firstWeekday - 1
        return Array(symbols[first...] + symbols[..<first])
    }

    private var visibleDays: [Date?] {
        let monthStart = calendar.dateInterval(of: .month, for: selectedDay)!.start
        let count = calendar.range(of: .day, in: .month, for: monthStart)!.count
        let leading = (calendar.component(.weekday, from: monthStart) - calendar.firstWeekday + 7) % 7
        var days: [Date?] = Array(repeating: nil, count: leading)
        days += (0..<count).map { calendar.date(byAdding: .day, value: $0, to: monthStart)! }
        if showsFullMonth { return days }
        let index = leading + calendar.component(.day, from: selectedDay) - 1
        return Array(days[(index / 7 * 7)..<min(index / 7 * 7 + 7, days.count)])
    }

    private var dayList: some View {
        let records = model.ledger.records(onDayOf: selectedDay)
        let totals = Ledger.totals(of: records)
        return List {
            Section {
                ForEach(records) { EditableRecordRow(record: $0) }
                if records.isEmpty {
                    Text("這天還沒有紀錄").foregroundStyle(.secondary).listRowBackground(Theme.card)
                }
            } header: {
                HStack {
                    Text(selectedDay.dayTitle)
                    Spacer()
                    if totals.expense > 0 { Text("支出 \(totals.expense.money)") }
                    if totals.income > 0 { Text("收入 \(totals.income.money)") }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
    }
}
