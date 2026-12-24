import LedgerCore
import SwiftUI

/// 週期收支與分期的清單，從設定頁進入。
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
                ContentUnavailableView("還沒有週期收支或分期", systemImage: "repeat", description: Text("房租、訂閱、信用卡分期設定一次，到期自動入帳"))
            }
        }
        .navigationTitle("週期與分期")
        .toolbar {
            Button("新增分期", systemImage: "creditcard") { editing = newInstallment() }
                .disabled(!model.ledger.accounts.contains { $0.kind == .creditCard })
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

    private func newInstallment() -> Schedule {
        var schedule = newSchedule()
        schedule.record.accountID = model.ledger.accounts.first { $0.kind == .creditCard }?.id ?? UUID()
        schedule.installment = Installment(periods: 3)
        return schedule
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
            Text(schedule.record.amount.money(in: model.ledger.currency(of: schedule.record.accountID)))
                .font(.system(.body, design: .rounded, weight: .medium))
                .foregroundStyle(Theme.color(for: schedule.record.kind))
        }
        .contentShape(Rectangle())
    }

    private func status(_ schedule: Schedule) -> String {
        let today = Day(.now)
        let next = if schedule.installment?.settlement != nil { "已結清" }
            else if schedule.isEnded(on: today) { "已結束" }
            else if schedule.isPaused { "暫停中" }
            else if let day = schedule.nextDay(after: today) { "下次 \(day.date().slashTitle)" }
            else { "沒有下一期" }
        guard let installment = schedule.installment, installment.settlement == nil else { return next }
        return "已入 \(schedule.billedPeriods(on: today))/\(installment.periods) 期 · \(next)"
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
    @State private var fee: String
    @State private var settling = false
    @State private var settleAmount = ""

    init(schedule: Schedule) {
        _draft = State(initialValue: schedule)
        _amount = State(initialValue: schedule.record.amount == 0 ? "" : "\(schedule.record.amount)")
        _start = State(initialValue: schedule.start.date())
        _hasEnd = State(initialValue: schedule.end != nil)
        _end = State(initialValue: schedule.end?.date() ?? .now)
        _fee = State(initialValue: schedule.installment.map { $0.fee == 0 ? "" : "\($0.fee)" } ?? "")
    }

    private var isNew: Bool { !model.ledger.schedules.contains { $0.id == draft.id } }
    private var category: LedgerCore.Category? { model.category(draft.record.categoryID) }
    private var isInstallment: Bool { draft.installment != nil }
    /// 開始入帳的分期，金額與期數不能再改。
    private var termsAreFixed: Bool {
        guard let saved = model.ledger.schedules.first(where: { $0.id == draft.id }), let installment = saved.installment else { return false }
        return saved.start <= Day(.now) || installment.settlement != nil
    }

    var body: some View {
        NavigationStack {
            Form {
                contentSection
                if isInstallment { installmentSection } else { ruleSection }
                if !isNew { actionSection }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle((isNew ? "新增" : "編輯") + (isInstallment ? "分期" : "排程"))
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
            if !isInstallment {
                Picker("種類", selection: $draft.record.kind) {
                    ForEach([RecordKind.expense, .income], id: \.self) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                .onChange(of: draft.record.kind) { _, kind in
                    draft.record.categoryID = model.ledger.categories.first { $0.kind == kind }?.id
                    draft.record.subcategory = nil
                }
            }
            TextField(isInstallment ? "消費金額" : "金額", text: $amount)
                .keyboardType(.decimalPad)
                .disabled(termsAreFixed)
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
                ForEach(model.ledger.accounts.filter { !isInstallment || $0.kind == .creditCard }) { Text($0.name).tag($0.id) }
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

    private var installmentSection: some View {
        let periods = Binding(get: { draft.installment?.periods ?? 2 }, set: { draft.installment?.periods = $0 })
        return Section {
            Group {
                Stepper("期數：\(periods.wrappedValue) 期", value: periods, in: 2...120)
                TextField("利息或手續費總額（沒有免填）", text: $fee)
                    .keyboardType(.decimalPad)
                    .accessibilityIdentifier("installmentFee")
                DatePicker("首期入帳日", selection: $start, displayedComponents: .date)
            }
            .disabled(termsAreFixed)
            if let plan = try? edited().get(), let first = plan.installmentAmounts.first, let regular = plan.installmentAmounts.last {
                let currency = model.ledger.currency(of: plan.record.accountID)
                Text("首期 \(first.money(in: currency))，之後每期 \(regular.money(in: currency))，合計 \((plan.record.amount + (plan.installment?.fee ?? 0)).money(in: currency))")
                    .accessibilityIdentifier("installmentPreview")
            }
        } footer: {
            Text(termsAreFixed
                 ? "已經開始入帳，金額、期數與日期不能再改。要改條件請先提前結清，或刪除後重新建立。"
                 : "每月入帳一期，除不盡的尾差併入首期。首期入帳日早於今天時，會補記到今天。")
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
                if isInstallment {
                    Button("提前結清") {
                        // 到期的期別先入帳，算出的未入帳金額才正確。
                        model.postDueRecords()
                        settleAmount = "\(unbilled)"
                        settling = true
                    }
                    .alert("提前結清", isPresented: $settling) {
                        TextField("結清金額", text: $settleAmount).keyboardType(.decimalPad)
                        Button("取消", role: .cancel) {}
                        Button("結清", action: settle)
                    } message: {
                        Text("尚未入帳 \(unbilled.money(in: model.ledger.currency(of: draft.record.accountID)))。銀行有減免利息或收違約金時，改成實際金額。")
                    }
                } else {
                    Button("結束排程") { apply { $0.endSchedule(draft.id, on: .now) } }
                }
            }
            Button(isInstallment ? "刪除分期" : "刪除排程", role: .destructive) { confirmsDelete = true }
                .confirmationDialog(isInstallment ? "刪除分期？已入帳的紀錄會保留，剩下的期別不再入帳。" : "刪除排程？已入帳的紀錄會保留。", isPresented: $confirmsDelete, titleVisibility: .visible) {
                    Button("刪除", role: .destructive) { apply { $0.removeSchedule(draft.id) } }
                }
        }
    }

    /// 先把到期的期別照原設定入帳，再套用變更。
    private func apply(_ change: (inout Ledger) -> Void) {
        model.changeSchedules(change)
        dismiss()
    }

    private var unbilled: Decimal {
        model.ledger.schedules.first { $0.id == draft.id }?.unbilledAmount(on: Day(.now)) ?? 0
    }

    private func settle() {
        guard let value = Decimal(string: settleAmount, locale: .current), value > 0 else {
            warning = "請輸入大於 0 的金額"
            return
        }
        apply { $0.settleInstallment(draft.id, amount: value, on: .now) }
    }

    private struct Problem: Error { let message: String }

    /// 表單目前內容組成的排程。
    private func edited() -> Result<Schedule, Problem> {
        guard let value = Decimal(string: amount, locale: .current), value > 0 else {
            return .failure(Problem(message: "請輸入大於 0 的金額"))
        }
        var schedule = draft
        schedule.record.amount = value
        schedule.start = Day(start)
        schedule.end = hasEnd ? Day(end) : nil
        if let last = schedule.end, last < schedule.start {
            return .failure(Problem(message: "結束日不能早於開始日"))
        }
        if let installment = schedule.installment {
            guard let cost = fee.isEmpty ? 0 : Decimal(string: fee, locale: .current), cost >= 0 else {
                return .failure(Problem(message: "利息或手續費請輸入 0 以上的金額"))
            }
            schedule.installment?.fee = cost
            guard value + cost >= Decimal(installment.periods) else {
                return .failure(Problem(message: "金額太小，無法分成這麼多期"))
            }
        }
        return .success(schedule)
    }

    private func save() {
        switch edited() {
        case .success(let schedule): apply { $0.saveSchedule(schedule, on: .now) }
        case .failure(let problem): warning = problem.message
        }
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
