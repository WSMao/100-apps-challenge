import LedgerCore
import SwiftUI

/// 帳戶頁上的入口，右側是應收減應付。
struct LoansLink: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        NavigationLink {
            LoansView()
        } label: {
            HStack(spacing: 12) {
                IconCircle(symbol: "person.2.fill", color: Theme.accent)
                Text("應收應付")
                Spacer()
                let net = model.ledger.netLoans(quotes: model.quotes)
                VStack(alignment: .trailing) {
                    Text(net.total.money).font(.system(.body, design: .rounded, weight: .semibold))
                    if let warning = net.missingWarning { Text(warning).font(.caption2).foregroundStyle(Theme.expense) }
                }
            }
        }
        .accessibilityIdentifier("loansLink")
        .listRowBackground(Theme.card)
    }
}

/// 依對象列出未結金額。
struct LoansView: View {
    private struct Settlement: Identifiable {
        let loan: Loan
        let amount: Decimal
        let currency: String
        var id: String { "\(loan.action.rawValue)/\(loan.counterparty)/\(currency)" }
    }

    @Environment(AppModel.self) private var model
    @State private var settling: Settlement?

    var body: some View {
        let balances = model.ledger.outstandingLoans()
        List {
            ForEach(balances) { balance in
                Section(balance.currency == Ledger.homeCurrency ? balance.counterparty : "\(balance.counterparty)（\(balance.currency)）") {
                    if balance.receivable != 0 {
                        row(balance.receivable > 0 ? "應收" : "多收", abs(balance.receivable),
                            settle: balance.receivable > 0 ? .collect : nil, balance)
                    }
                    if balance.payable != 0 {
                        row(balance.payable > 0 ? "應付" : "多還", abs(balance.payable),
                            settle: balance.payable > 0 ? .repay : nil, balance)
                    }
                    NavigationLink("往來紀錄") {
                        RecordListView(title: balance.counterparty) { $0.loan?.counterparty == balance.counterparty }
                    }
                }
                .listRowBackground(Theme.card)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .overlay {
            if balances.isEmpty {
                ContentUnavailableView("沒有未結款項", systemImage: "person.2", description: Text("記帳時選「借還」記下代墊或借入"))
            }
        }
        .navigationTitle("應收應付")
        .navigationBarTitleDisplayMode(.inline)
        .fullScreenCover(item: $settling) { EntryView(settling: $0.loan, amount: $0.amount, currency: $0.currency) }
    }

    private func row(_ title: String, _ amount: Decimal, settle action: LoanAction?, _ balance: CounterpartyBalance) -> some View {
        let counterparty = balance.counterparty
        let suffix = balance.currency == Ledger.homeCurrency ? "" : "-\(balance.currency)"
        return HStack {
            LabeledContent(title, value: amount.money(in: balance.currency))
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("\(title)-\(counterparty)\(suffix)")
            if let action {
                Button(action.title) {
                    settling = Settlement(loan: Loan(action: action, counterparty: counterparty), amount: amount,
                                          currency: balance.currency)
                }
                .buttonStyle(.bordered)
            }
        }
    }
}
