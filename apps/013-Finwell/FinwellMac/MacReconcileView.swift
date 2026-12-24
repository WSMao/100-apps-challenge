import LedgerCore
import SwiftUI

/// 對帳：選帳戶與期間、輸入帳單金額、逐筆打勾，看還差多少。
struct MacReconcileView: View {
    @Environment(AppModel.self) private var model
    @State private var chosenAccountID: UUID?
    /// 信用卡帳期：0 是進行中的這一期，預設看剛結帳的上一期。
    @State private var cycleOffset = -1
    @State private var from = Calendar.current.dateInterval(of: .month, for: Calendar.current.date(byAdding: .month, value: -1, to: .now)!)!.start
    @State private var to = Calendar.current.date(byAdding: .day, value: -1, to: Calendar.current.dateInterval(of: .month, for: .now)!.start)!
    /// 每個帳戶每個期間打過的帳單金額，切換時各自保留。
    @State private var amounts: [String: String] = [:]

    /// 預設先看第一張信用卡。
    private var account: Account? {
        model.account(chosenAccountID)
            ?? model.ledger.accounts.first { $0.kind == .creditCard }
            ?? model.ledger.accounts.first
    }

    var body: some View {
        if let account {
            content(account)
        } else {
            ContentUnavailableView("沒有帳戶", systemImage: "creditcard")
        }
    }

    private func content(_ account: Account) -> some View {
        let cycle = account.statementPeriod(cycleOffset, from: .now)
        let period = cycle ?? customPeriod
        let reconciliation = model.ledger.reconciliation(of: account.id, over: period)
        let key = "\(account.id) \(period)"
        let amount = Binding(get: { amounts[key] ?? "" }, set: { amounts[key] = $0 })
        let isCard = account.kind == .creditCard
        return VStack(spacing: 0) {
            Form {
                Picker("帳戶", selection: Binding(get: { account.id }, set: { chosenAccountID = $0; cycleOffset = -1 })) {
                    ForEach(model.ledger.accounts) { Text($0.name).tag($0.id) }
                }
                if cycle != nil {
                    cycleSwitcher(period)
                } else {
                    DatePicker("從", selection: $from, displayedComponents: .date)
                    DatePicker("到", selection: $to, displayedComponents: .date)
                }
                TextField(isCard ? "帳單金額" : "帳單期末餘額", text: amount, prompt: Text("照帳單輸入"))
                    .accessibilityIdentifier("statementAmount")
            }
            .padding(12)
            summary(reconciliation, statement: Reconciliation.statementAmount(typing: amount.wrappedValue), isCard: isCard,
                    currency: account.currency)
            Divider()
            table(reconciliation.entries, on: account)
                .overlay {
                    if reconciliation.entries.isEmpty {
                        ContentUnavailableView("這段期間沒有紀錄", systemImage: "tray")
                    }
                }
        }
    }

    private var customPeriod: ClosedRange<Day> {
        Day(min(from, to))...Day(max(from, to))
    }

    private func cycleSwitcher(_ period: ClosedRange<Day>) -> some View {
        LabeledContent("帳期") {
            HStack(spacing: 12) {
                Button("上一期", systemImage: "chevron.left") { cycleOffset -= 1 }
                Text("\(period.lowerBound.date().slashTitle) – \(period.upperBound.date().slashTitle)")
                    .monospacedDigit()
                    .accessibilityIdentifier("cycle")
                Button("下一期", systemImage: "chevron.right") { cycleOffset += 1 }
                    .disabled(cycleOffset >= 0)
            }
            .labelStyle(.iconOnly)
            .buttonStyle(.borderless)
        }
    }

    private func summary(_ reconciliation: Reconciliation, statement: Decimal?, isCard: Bool, currency: String) -> some View {
        let difference = statement.map(reconciliation.difference(from:))
        return HStack(spacing: 24) {
            if !isCard {
                figure("期初餘額", reconciliation.openingBalance.money(in: currency), id: "openingBalance")
            }
            figure("已勾金額", reconciliation.reconciledTotal.money(in: currency), id: "reconciledTotal")
            figure("未勾", "\(reconciliation.entries.filter { !$0.isReconciled }.count) 筆", id: "unreconciledCount")
            Spacer()
            if difference == 0 {
                Label("已對上", systemImage: "checkmark.circle.fill").foregroundStyle(Theme.accent)
            }
            figure("差額", difference?.money(in: currency) ?? "—", id: "difference")
                .font(.title3.weight(.semibold))
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 10)
    }

    private func figure(_ label: String, _ value: String, id: String) -> some View {
        HStack(spacing: 6) {
            Text(label).foregroundStyle(.secondary)
            Text(value).monospacedDigit().accessibilityIdentifier(id)
        }
    }

    private func table(_ entries: [StatementEntry], on account: Account) -> some View {
        Table(entries) {
            TableColumn("核對") { entry in
                Toggle("核對 \(entry.title)", isOn: Binding(get: { entry.isReconciled }, set: { isOn in
                    model.update { $0.setReconciled(isOn, entry: entry.id, account: account.id) }
                }))
                .toggleStyle(.checkbox)
                .labelsHidden()
                .accessibilityIdentifier("reconcile")
            }
            .width(40)
            TableColumn("日期") { Text($0.date.slashTitle) }
                .width(min: 80, ideal: 90)
            TableColumn("名稱") { Text($0.title) }
            TableColumn("金額") { entry in
                Text(entry.amount.money(in: account.currency))
                    .monospacedDigit()
                    .frame(maxWidth: .infinity, alignment: .trailing)
            }
            .width(min: 80, ideal: 100)
        }
    }
}
