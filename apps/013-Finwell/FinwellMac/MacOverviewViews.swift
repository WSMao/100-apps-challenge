import LedgerCore
import SwiftUI

struct MacAccountsView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        List {
            let net = model.netWorth
            LabeledContent("淨資產", value: net.total.money)
                .font(.title2.weight(.semibold))
            ForEach(net.rates, id: \.currency) { LabeledContent("匯率", value: $0.title) }
            if let warning = net.missingWarning {
                Label(warning, systemImage: "exclamationmark.triangle").foregroundStyle(Theme.expense)
            }
            let holdings = model.ledger.holdings()
            if holdings.contains(where: { $0.shares > 0 }) {
                LabeledContent("股票持股（以成本計）", value: holdings.reduce(0) { $0 + $1.cost }.money)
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

struct MacReportsView: View {
    @Environment(AppModel.self) private var model
    @State private var month = Date.now
    @State private var kind = RecordKind.expense

    var body: some View {
        let slices = model.ledger.breakdown(kind, inMonthOf: month)
        let totals = model.ledger.totals(inMonthOf: month)
        List {
            MacMonthSwitcher(month: $month)
            LabeledContent("支出", value: totals.expense.money)
            LabeledContent("收入", value: totals.income.money)
            LabeledContent("結餘", value: totals.net.money)
            if totals.unconverted > 0 {
                Text("有 \(totals.unconverted) 筆外幣紀錄缺匯率，未計入").foregroundStyle(Theme.expense)
            }
            Section {
                ForEach(slices, id: \.categoryID) { slice in
                    LabeledContent {
                        Text(slice.total.money).monospacedDigit()
                    } label: {
                        Text(model.category(slice.categoryID)?.name ?? "未分類")
                        Text(slice.share.formatted(.percent.precision(.fractionLength(0))))
                    }
                }
                if slices.isEmpty {
                    Text("這個月沒有資料").foregroundStyle(.secondary)
                }
            } header: {
                Picker("類型", selection: $kind) {
                    Text("支出").tag(RecordKind.expense)
                    Text("收入").tag(RecordKind.income)
                }
                .pickerStyle(.segmented)
                .fixedSize()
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
