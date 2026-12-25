import LedgerCore
import SwiftUI

struct HomeView: View {
    @Environment(AppModel.self) private var model
    @Binding var selectedDay: Date
    @State private var collapsed = false
    @State private var showsFullCalendar = false
    @State private var showsSearch = false

    var body: some View {
        VStack(spacing: 6) {
            header
            MonthGrid(selectedDay: $selectedDay, collapsed: collapsed)
            handle
            records
        }
        .background(Theme.background)
        .sheet(isPresented: $showsFullCalendar) { FullCalendarView(selectedDay: $selectedDay) }
        .sheet(isPresented: $showsSearch) { SearchView() }
        #if DEBUG
        .onAppear { if DebugOptions.screen == "calendar" { showsFullCalendar = true } }
        #endif
    }

    private var header: some View {
        ZStack {
            Text(selectedDay.slashTitle).font(.headline)
            HStack(spacing: 4) {
                Button("今天") { selectedDay = .now }.font(.subheadline)
                Spacer()
                icon("arrow.up.left.and.arrow.down.right", "全螢幕月曆") { showsFullCalendar = true }
                icon("magnifyingglass", "搜尋") { showsSearch = true }
            }
        }
        .padding(.horizontal)
    }

    private func icon(_ symbol: String, _ label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).fontWeight(.light).frame(width: 36, height: 40)
        }
        .foregroundStyle(.primary)
        .accessibilityLabel(label)
    }

    private var handle: some View {
        Capsule()
            .fill(Theme.line)
            .frame(width: 44, height: 5)
            .frame(maxWidth: .infinity, minHeight: 18)
            .contentShape(Rectangle())
            .onTapGesture { withAnimation { collapsed.toggle() } }
            .gesture(DragGesture(minimumDistance: 10).onEnded { value in
                withAnimation { collapsed = value.translation.height < 0 }
            })
            .accessibilityLabel(collapsed ? "顯示整月" : "只顯示本週")
            .accessibilityAddTraits(.isButton)
    }

    private var records: some View {
        let records = model.ledger.records(onDayOf: selectedDay)
        return List {
            ForEach(model.ledger.projects.filter { $0.monthlyBudget != nil }) { budgetCard($0) }
            ForEach(records) { EditableRecordRow(record: $0) }
            if records.isEmpty {
                Text("這天還沒有紀錄")
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
            }
        }
        .listStyle(.insetGrouped)
        .listRowSpacing(8)
        .contentMargins(.top, 4)
        .scrollContentBackground(.hidden)
    }

    private func budgetCard(_ project: Project) -> some View {
        let left = model.ledger.allowance(for: project, on: selectedDay) ?? 0
        return HStack(spacing: 12) {
            IconCircle(symbol: "folder.fill", color: Theme.accent)
            VStack(alignment: .leading, spacing: 2) {
                Text(project.name)
                HStack(spacing: 6) {
                    Text(Calendar.current.isDateInToday(selectedDay) ? "今日剩餘預算" : "當日剩餘預算").foregroundStyle(.secondary)
                    Text(left.money).foregroundStyle(left < 0 ? Theme.expense : Theme.income)
                }
                .font(.caption)
            }
        }
        .listRowBackground(Theme.card)
    }
}

/// 首頁月曆：不加框，前後月份以淡色補滿整週；左右滑動換月。
struct MonthGrid: View {
    @Binding var selectedDay: Date
    var collapsed = false
    private let calendar = Calendar.current

    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 2) {
            ForEach(0..<7, id: \.self) { column in
                Text("週" + weekday(column).name).font(.caption2).foregroundStyle(.secondary)
            }
            ForEach(visibleDays, id: \.self) { day in cell(day) }
        }
        .padding(.horizontal, 6)
        .contentShape(Rectangle())
        .gesture(DragGesture(minimumDistance: 30).onEnded { value in
            guard abs(value.translation.width) > abs(value.translation.height) else { return }
            let step = value.translation.width < 0 ? 1 : -1
            withAnimation {
                selectedDay = calendar.date(byAdding: collapsed ? .weekOfYear : .month, value: step, to: selectedDay)!
            }
        })
    }

    private func weekday(_ column: Int) -> (name: String, index: Int) {
        let index = (calendar.firstWeekday - 1 + column) % 7
        return (["日", "一", "二", "三", "四", "五", "六"][index], index)
    }

    private func cell(_ day: Date) -> some View {
        let number = calendar.component(.day, from: day)
        let weekdayIndex = calendar.component(.weekday, from: day)
        let inMonth = calendar.isDate(day, equalTo: selectedDay, toGranularity: .month)
        let selected = calendar.isDate(day, inSameDayAs: selectedDay)
        let color: Color = weekdayIndex == 1 ? Theme.expense : weekdayIndex == 7 ? Theme.income : .primary
        return Button { selectedDay = day } label: {
            Text(number == 1 ? "\(calendar.component(.month, from: day))月" : String(format: "%02d", number))
                .font(.system(.subheadline, design: .rounded))
                .foregroundStyle(color)
                .opacity(inMonth ? 1 : 0.25)
                .frame(width: 36, height: 36)
                .background(calendar.isDateInToday(day) ? Theme.line : .clear, in: .circle)
                .overlay { if selected { Circle().stroke(Theme.accent, lineWidth: 2) } }
                .frame(maxWidth: .infinity)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var visibleDays: [Date] {
        let monthStart = calendar.dateInterval(of: .month, for: selectedDay)!.start
        let count = calendar.range(of: .day, in: .month, for: monthStart)!.count
        let leading = (calendar.component(.weekday, from: monthStart) - calendar.firstWeekday + 7) % 7
        let total = (leading + count + 6) / 7 * 7
        let days = (0..<total).map { calendar.date(byAdding: .day, value: $0 - leading, to: monthStart)! }
        guard collapsed else { return days }
        let index = leading + calendar.component(.day, from: selectedDay) - 1
        return Array(days[(index / 7 * 7)..<(index / 7 * 7 + 7)])
    }
}

/// 全螢幕月曆：每日收支金額，底色隨支出加深。
struct FullCalendarView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Binding var selectedDay: Date
    @State private var month = Date.now
    private let calendar = Calendar.current

    var body: some View {
        let records = model.ledger.records(inMonthOf: month)
        let byDay = Dictionary(grouping: records) { calendar.component(.day, from: $0.date) }.mapValues(Ledger.totals)
        let peak = byDay.values.map(\.expense).max() ?? 0
        let start = calendar.dateInterval(of: .month, for: month)!.start
        let count = calendar.range(of: .day, in: .month, for: start)!.count
        let leading = (calendar.component(.weekday, from: start) - calendar.firstWeekday + 7) % 7

        return VStack(spacing: 16) {
            HStack {
                Button("關閉", systemImage: "xmark") { dismiss() }.labelStyle(.iconOnly).frame(width: 44, height: 44)
                Spacer()
                MonthSwitcher(month: $month)
                Spacer()
                Color.clear.frame(width: 44, height: 44)
            }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 7), spacing: 4) {
                // 空白格用負數當 ID，避免和日期的 ID 重複而吃掉 1 號
                ForEach(Array(-leading..<0), id: \.self) { _ in Color.clear.frame(height: 68) }
                ForEach(Array(1...count), id: \.self) { day in
                    let totals = byDay[day] ?? Totals()
                    let heat = peak > 0 ? NSDecimalNumber(decimal: totals.expense / peak).doubleValue : 0
                    Button {
                        selectedDay = calendar.date(byAdding: .day, value: day - 1, to: start)!
                        dismiss()
                    } label: {
                        VStack(spacing: 2) {
                            Text("\(day)").font(.system(.subheadline, design: .rounded))
                            Text(totals.income > 0 ? totals.income.money : " ").foregroundStyle(Theme.income)
                            Text(totals.expense > 0 ? totals.expense.money : " ").foregroundStyle(Theme.expense)
                        }
                        .font(.system(size: 10, design: .rounded))
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                        .frame(maxWidth: .infinity, minHeight: 68)
                        .background(totals.expense > 0 ? Theme.expense.opacity(0.08 + heat * 0.25) : Theme.card,
                                    in: .rect(cornerRadius: 8))
                    }
                    .buttonStyle(.plain)
                }
            }
            SummaryStrip(totals: model.ledger.totals(inMonthOf: month))
            Spacer()
        }
        .padding(.horizontal, 10)
        .background(Theme.background)
        .onAppear { month = selectedDay }
    }
}

struct SearchView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        NavigationStack {
            let results = model.ledger.records.filter { record in
                guard !query.isEmpty else { return false }
                let text = [record.name, record.merchant, record.note, record.subcategory ?? "",
                            model.category(record.categoryID)?.name ?? "", record.loan?.counterparty ?? ""].joined(separator: " ")
                return text.localizedCaseInsensitiveContains(query)
            }.sorted { $0.date > $1.date }
            List {
                ForEach(results) { EditableRecordRow(record: $0) }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "名稱、商家、類別、備註")
            .navigationTitle("搜尋")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("關閉", systemImage: "xmark") { dismiss() } }
            }
        }
    }
}
