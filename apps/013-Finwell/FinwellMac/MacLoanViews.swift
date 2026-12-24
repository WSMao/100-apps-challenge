import LedgerCore
import SwiftUI

/// Mac 記帳表單裡代墊借還的欄位。
struct MacLoanFields: View {
    @Environment(AppModel.self) private var model
    @Binding var draft: Record

    var body: some View {
        let action = Binding(get: { draft.loan?.action ?? .advance }, set: {
            draft.loan?.action = $0
            draft.kind = $0.kind
        })
        let counterparty = Binding(get: { draft.loan?.counterparty ?? "" }, set: { draft.loan?.counterparty = $0 })
        ChoiceField(label: "動作", selection: action, options: LoanAction.allCases.map { ($0, $0.title) })
        TextField("對象", text: counterparty)
            .accessibilityIdentifier("counterparty")
        if !model.ledger.counterparties.isEmpty {
            ChoiceField(label: "用過的對象", selection: counterparty, options: model.ledger.counterparties.map { ($0, $0) })
        }
        if action.wrappedValue.settles != nil {
            let currency = model.ledger.currency(of: draft.accountID)
            LabeledContent("未結", value: model.ledger.outstanding(action.wrappedValue, with: counterparty.wrappedValue, currency: currency).money(in: currency))
        }
    }
}

/// 帳戶頁上依對象列出的未結金額。
struct MacLoansSection: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let balances = model.ledger.outstandingLoans()
        if !balances.isEmpty {
            Section("應收應付") {
                ForEach(balances) { balance in
                    LabeledContent(balance.counterparty) {
                        VStack(alignment: .trailing) {
                            if balance.receivable != 0 {
                                Text("\(balance.receivable > 0 ? "應收" : "多收") \(abs(balance.receivable).money(in: balance.currency))")
                            }
                            if balance.payable != 0 {
                                Text("\(balance.payable > 0 ? "應付" : "多還") \(abs(balance.payable).money(in: balance.currency))")
                            }
                        }
                        .monospacedDigit()
                    }
                }
            }
        }
    }
}
