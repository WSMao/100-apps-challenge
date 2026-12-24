import LedgerCore
import SwiftUI

/// 週期收支的清單，從設定頁進入。
struct SchedulesView: View {
    @Environment(AppModel.self) private var model
    @State private var editing: Schedule?

    var body: some View {
        List {
            ForEach(model.ledger.schedules) { schedule in
                Button { editing = schedule } label: { row(schedule) }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("scheduleRow")
                    .listRowBackground(Theme.card)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .overlay {
            if model.ledger.schedules.isEmpty {
                ContentUnavailableView("還沒有週期收支", systemImage: "repeat", description: Text("房租、訂閱設定一次，到期自動入帳"))
            }
        }
        .navigationTitle("週期收支")
        .toolbar {
            Button("新增排程", systemImage: "plus") { editing = newSchedule() }
                .disabled(model.ledger.accounts.isEmpty)
        }
        .sheet(item: $editing) { ScheduleEditor(schedule: $0) }
    }

    private func newSchedule() -> Schedule {
        let record = Record(kind: .expense, amount: 0, date: .now, accountID: model.ledger.accounts.first?.id ?? UUID(),
                            categoryID: model.ledger.categories.first { $0.kind == .expense }?.id)
        return Schedule(record: record, frequency: .monthly, start: Day(.now))
    }

    private func row(_ schedule: Schedule) -> some View {
        let category = model.category(schedule.record.categoryID)
        return HStack(spacing: 12) {
            CategoryIcon(category: category)
            VStack(alignment: .leading, spacing: 4) {
                Text(schedule.record.title(category: category))
                Text("\(schedule.ruleTitle) · \(status(schedule))")
                    .font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            Text(schedule.record.amount.money)
                .font(.system(.body, design: .rounded, weight: .medium))
                .foregroundStyle(Theme.color(for: schedule.record.kind))
        }
        .contentShape(Rectangle())
    }

    private func status(_ schedule: Schedule) -> String {
        if schedule.isEnded(on: Day(.now)) { return "已結束" }
        if schedule.isPaused { return "暫停中" }
        guard let next = schedule.nextDay(after: Day(.now)) else { return "沒有下一期" }
        return "下次 \(next.date().slashTitle)"
    }
}

struct ScheduleEditor: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var draft: Schedule
    @State private var amount: String
    @State private var start: Date
    @State private var hasEnd: Bool
    @State private var end: Date
    @State private var confirmsDelete = false
    @State private var warning: String?

    init(schedule: Schedule) {
        _draft = State(initialValue: schedule)
        _amount = State(initialValue: schedule.record.amount == 0 ? "" : "\(schedule.record.amount)")
        _start = State(initialValue: schedule.start.date())
        _hasEnd = State(initialValue: schedule.end != nil)
        _end = State(initialValue: schedule.end?.date() ?? .now)
    }

    private var isNew: Bool { !model.ledger.schedules.contains { $0.id == draft.id } }
    private var category: LedgerCore.Category? { model.category(draft.record.categoryID) }

    var body: some View {
        NavigationStack {
            Form {
                contentSection
                ruleSection
                if !isNew { actionSection }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(isNew ? "新增排程" : "編輯排程")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("儲存", action: save) }
            }
            .alert(warning ?? "", isPresented: Binding(get: { warning != nil }, set: { if !$0 { warning = nil } })) {
                Button("好", role: .cancel) {}
            }
        }
    }

    private var contentSection: some View {
        Section {
            Picker("種類", selection: $draft.record.kind) {
                ForEach([RecordKind.expense, .income], id: \.self) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)
            .onChange(of: draft.record.kind) { _, kind in
                draft.record.categoryID = model.ledger.categories.first { $0.kind == kind }?.id
                draft.record.subcategory = nil
            }
            TextField("金額", text: $amount)
                .keyboardType(.decimalPad)
                .accessibilityIdentifier("scheduleAmount")
            TextField("名稱", text: $draft.record.name)
                .accessibilityIdentifier("scheduleName")
            Picker("類別", selection: $draft.record.categoryID) {
                ForEach(model.ledger.categories.filter { $0.kind == draft.record.kind }) { Text($0.name).tag(UUID?.some($0.id)) }
            }
            .onChange(of: draft.record.categoryID) { draft.record.subcategory = nil }
            if let subcategories = category?.subcategories, !subcategories.isEmpty {
                Picker("子類別", selection: $draft.record.subcategory) {
                    Text("無").tag(String?.none)
                    ForEach(subcategories, id: \.self) { Text($0).tag(String?.some($0)) }
                }
            }
            Picker("帳戶", selection: $draft.record.accountID) {
                ForEach(model.ledger.accounts) { Text($0.name).tag($0.id) }
            }
            Picker("專案", selection: $draft.record.projectID) {
                Text("無專案").tag(UUID?.none)
                ForEach(model.ledger.projects) { Text($0.name).tag(UUID?.some($0.id)) }
            }
        }
    }

    private var ruleSection: some View {
        Section {
            Picker("頻率", selection: $draft.frequency) {
                ForEach(Schedule.Frequency.allCases, id: \.self) { Text("每\($0.unit)").tag($0) }
            }
            Stepper("每 \(draft.interval) \(draft.frequency.unit)一次", value: $draft.interval, in: 1...99)
            DatePicker("開始日", selection: $start, displayedComponents: .date)
            Toggle("設定結束日", isOn: $hasEnd)
            if hasEnd { DatePicker("結束日", selection: $end, displayedComponents: .date) }
        } footer: {
            Text("開始日是第一期；早於今天時，會補記到今天。月份沒有那一天時，取該月最後一天。修改只影響之後的期別。")
        }
    }

    private var actionSection: some View {
        Section {
            if !draft.isEnded(on: Day(.now)) {
                if draft.isPaused {
                    Button("繼續") { apply { $0.resumeSchedule(draft.id, on: .now) } }
                } else {
                    Button("暫停") { apply { $0.pauseSchedule(draft.id, on: .now) } }
                }
                Button("結束排程") { apply { $0.endSchedule(draft.id, on: .now) } }
            }
            Button("刪除排程", role: .destructive) { confirmsDelete = true }
                .confirmationDialog("刪除排程？已入帳的紀錄會保留。", isPresented: $confirmsDelete, titleVisibility: .visible) {
                    Button("刪除", role: .destructive) { apply { $0.removeSchedule(draft.id) } }
                }
        }
    }

    /// 先把到期的期別照原設定入帳，再套用變更。
    private func apply(_ change: (inout Ledger) -> Void) {
        model.changeSchedules(change)
        dismiss()
    }

    private func save() {
        guard let value = Decimal(string: amount, locale: .current), value > 0 else {
            warning = "請輸入大於 0 的金額"
            return
        }
        var schedule = draft
        schedule.record.amount = value
        schedule.start = Day(start)
        schedule.end = hasEnd ? Day(end) : nil
        if let last = schedule.end, last < schedule.start {
            warning = "結束日不能早於開始日"
            return
        }
        apply { $0.saveSchedule(schedule, on: .now) }
    }
}

extension Schedule.Frequency {
    var unit: String {
        switch self {
        case .daily: "天"
        case .weekly: "週"
        case .monthly: "月"
        case .yearly: "年"
        }
    }
}

extension Schedule {
    var ruleTitle: String { interval == 1 ? "每\(frequency.unit)" : "每 \(interval) \(frequency.unit)" }
}
