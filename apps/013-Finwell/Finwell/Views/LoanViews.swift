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
                Text(model.ledger.outstandingLoans().reduce(0) { $0 + $1.receivable - $1.payable }.money)
                    .font(.system(.body, design: .rounded, weight: .semibold))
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
        var id: String { "\(loan.action.rawValue)/\(loan.counterparty)" }
    }

    @Environment(AppModel.self) private var model
    @State private var settling: Settlement?

    var body: some View {
        let balances = model.ledger.outstandingLoans()
        List {
            ForEach(balances) { balance in
                Section(balance.counterparty) {
                    if balance.receivable != 0 {
                        row(balance.receivable > 0 ? "應收" : "多收", abs(balance.receivable),
                            settle: balance.receivable > 0 ? .collect : nil, balance.counterparty)
                    }
                    if balance.payable != 0 {
                        row(balance.payable > 0 ? "應付" : "多還", abs(balance.payable),
                            settle: balance.payable > 0 ? .repay : nil, balance.counterparty)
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
        .fullScreenCover(item: $settling) { EntryView(settling: $0.loan, amount: $0.amount) }
    }

    private func row(_ title: String, _ amount: Decimal, settle action: LoanAction?, _ counterparty: String) -> some View {
        HStack {
            LabeledContent(title, value: amount.money)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("\(title)-\(counterparty)")
            if let action {
                Button(action.title) {
                    settling = Settlement(loan: Loan(action: action, counterparty: counterparty), amount: amount)
                }
                .buttonStyle(.bordered)
            }
        }
    }
}
