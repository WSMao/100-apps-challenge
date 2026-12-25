import LedgerCore
import SwiftUI

struct MacAccountsView: View {
    @Environment(AppModel.self) private var model
    @State private var updatingRate: String?
    @State private var newRate = ""

    var body: some View {
        List {
            let net = model.netWorth
            LabeledContent("淨資產", value: net.total.money)
                .font(.title2.weight(.semibold))
            // 有外幣帳戶或款項的幣別都可以手動更新匯率。
            ForEach(net.rates.map(\.currency) + net.missing, id: \.self) { currency in
                let latest = net.rates.first { $0.currency == currency }
                LabeledContent("匯率") {
                    if let latest { Text(latest.title) }
                    if latest != nil, model.staleCurrencies.contains(currency) {
                        Text("更新失敗").foregroundStyle(.secondary)
                    }
                    Button(latest == nil ? "輸入 \(currency) 匯率" : "更新") {
                        newRate = latest.map { "\($0.rate)" } ?? ""
                        updatingRate = currency
                    }
                    .accessibilityIdentifier("rate-\(currency)")
                }
            }
            if let warning = net.missingWarning {
                Label(warning, systemImage: "exclamationmark.triangle").foregroundStyle(Theme.expense)
            }
            let holdings = model.ledger.holdings()
            if holdings.contains(where: { $0.shares > 0 }) {
                LabeledContent("股票持股（以成本計）", value: model.ledger.holdingsCost.money)
            }
            MacLoansSection()
            ForEach(AccountKind.allCases, id: \.self) { kind in
                let accounts = model.ledger.accounts.filter { $0.kind == kind }
                if !accounts.isEmpty {
                    Section(kind.title) {
                        ForEach(accounts) { account in
                            LabeledContent {
                                Text(model.ledger.balance(of: account.id).money(in: account.currency)).monospacedDigit()
                            } label: {
                                Text(account.name)
                                if let cycle = account.billingCycle(containing: .now) {
                                    let spent = model.ledger.spending(on: account.id, in: cycle)
                                    Text("本期 \(spent.money(in: account.currency)) · \(cycle.statementDate.slashTitle) 結帳 · \(cycle.dueDate.slashTitle) 繳款")
                                }
                            }
                        }
                    }
                }
            }
        }
        .alert("更新 \(updatingRate ?? "") 匯率", isPresented: Binding(get: { updatingRate != nil }, set: { if !$0 { updatingRate = nil } }),
               presenting: updatingRate) { currency in
            TextField("1 \(currency) 等於多少台幣", text: $newRate)
            Button("取消", role: .cancel) {}
            Button("更新") {
                if let rate = AmountKeypad(typing: newRate)?.value, rate > 0 { model.updateRate(currency, to: rate) }
            }
        }
    }
}

struct MacProjectsView: View {
    @Environment(AppModel.self) private var model
    @State private var month = Date.now

    var body: some View {
        List {
            MacMonthSwitcher(month: $month)
            ForEach(model.ledger.projects) { project in
                let spent = model.ledger.spending(inProject: project.id, monthOf: month)
                LabeledContent {
                    Text(spent.money).monospacedDigit()
                } label: {
                    Text(project.name)
                    if let limit = project.monthlyBudget, limit > 0 {
                        Text(spent > limit ? "超支 \((spent - limit).money)" : "剩餘 \((limit - spent).money) / 預算 \(limit.money)")
                    }
                }
            }
        }
    }
}

struct MacMonthSwitcher: View {
    @Binding var month: Date

    var body: some View {
        HStack(spacing: 16) {
            Button("上個月", systemImage: "chevron.left") { shift(-1) }
            Text(month.monthTitle).font(.headline).frame(minWidth: 120)
            Button("下個月", systemImage: "chevron.right") { shift(1) }
        }
        .labelStyle(.iconOnly)
        .buttonStyle(.borderless)
        .frame(maxWidth: .infinity)
    }

    private func shift(_ value: Int) {
        month = Calendar.current.date(byAdding: .month, value: value, to: month)!
    }
}
