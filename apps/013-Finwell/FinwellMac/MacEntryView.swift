import LedgerCore
import SwiftUI

/// Mac 的記帳表單：打開時游標在金額，Tab 換欄位，Return 儲存，Esc 取消。
struct MacEntryView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var draft = Record(kind: .expense, amount: 0, date: .now, accountID: UUID())
    @State private var amount = ""
    @State private var warning: String?
    @State private var exchange = ExchangeInput()
    @FocusState private var amountFocused: Bool

    private var category: LedgerCore.Category? { model.category(draft.categoryID) }

    /// 類型欄：三種紀錄之外加上代墊借還（nil）。
    private var type: Binding<RecordKind?> {
        Binding(get: { draft.loan == nil ? draft.kind : nil }, set: {
            if let kind = $0 {
                draft.loan = nil
                draft.kind = kind
            } else if draft.loan == nil {
                draft.loan = Loan(action: .advance, counterparty: "")
                draft.kind = .expense
            }
        })
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("新增記錄").font(.headline)
            Form {
                ChoiceField(label: "類型", selection: type,
                            options: RecordKind.allCases.map { (RecordKind?.some($0), $0.title) } + [(nil, "借還")])
                TextField("金額", text: $amount, prompt: Text("可輸入算式，例如 120+35"))
                    .focused($amountFocused)
                    .accessibilityIdentifier("amount")
                exchangeFields
                if draft.loan != nil {
                    MacLoanFields(draft: $draft)
                    ChoiceField(label: "帳戶", selection: $draft.accountID, options: accounts)
                } else if draft.kind == .transfer {
                    ChoiceField(label: "轉出帳戶", selection: $draft.accountID, options: accounts)
                    ChoiceField(label: "轉入帳戶", selection: $draft.toAccountID,
                                options: accounts.map { (UUID?.some($0.value), $0.title) })
                } else {
                    ChoiceField(label: "類別", selection: $draft.categoryID,
                                options: model.ledger.categories.filter { $0.kind == draft.kind }.map { (UUID?.some($0.id), $0.name) })
                    if let subcategories = category?.subcategories, !subcategories.isEmpty {
                        ChoiceField(label: "子類別", selection: $draft.subcategory,
                                    options: [(String?.none, "不指定")] + subcategories.map { (String?.some($0), $0) })
                    }
                    ChoiceField(label: "帳戶", selection: $draft.accountID, options: accounts)
                }
                ChoiceField(label: "專案", selection: $draft.projectID,
                            options: [(UUID?.none, "無專案")] + model.ledger.projects.map { (UUID?.some($0.id), $0.name) })
                TextField("名稱", text: $draft.name)
                TextField("商家", text: $draft.merchant)
                TextField("備註", text: $draft.note)
                DatePicker("日期", selection: $draft.date)
            }
            HStack {
                if let warning {
                    Text(warning).foregroundStyle(Theme.expense).accessibilityIdentifier("warning")
                }
                Spacer()
                Button("取消", role: .cancel) { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Button("儲存", action: save)
                    .keyboardShortcut(.defaultAction)
            }
        }
        .padding(20)
        .frame(width: 420)
        .defaultFocus($amountFocused, true)
        .onAppear { draft = model.ledger.withDefaults(draft) }
        // 只靠 defaultFocus 時，游標會停在第一個選項欄。
        .task { amountFocused = true }
        .onChange(of: draft.kind) { draft = model.ledger.withDefaults(draft) }
        .onChange(of: draft.loan == nil) { draft = model.ledger.withDefaults(draft) }
        .onChange(of: draft.categoryID) { draft.subcategory = nil }
        // 換了帳戶，手填的匯率與轉入金額可能不是同一個幣別。
        .onChange(of: [draft.accountID, draft.toAccountID]) { exchange = ExchangeInput() }
    }

    private var accounts: [(value: UUID, title: String)] {
        model.ledger.accounts.map { account in
            (account.id, account.currencyCode.map { "\(account.name)（\($0)）" } ?? account.name)
        }
    }

    private var typedAmount: Decimal? { AmountKeypad(typing: amount)?.value }

    @ViewBuilder private var exchangeFields: some View {
        let fields = ExchangeInput.fields(for: draft, in: model.ledger)
        if fields.needsReceived {
            TextField("轉入金額（\(fields.target)）", text: Binding(
                get: { exchange.receivedText(for: draft, amount: typedAmount, in: model.ledger, quotes: model.quotes) },
                set: { exchange.typedReceived = $0 }))
                .accessibilityIdentifier("receivedAmount")
        }
        if fields.needsRate {
            TextField("匯率（1 \(fields.source) 的台幣）", text: Binding(
                get: { exchange.rateText(for: draft, in: model.ledger, quotes: model.quotes) },
                set: { exchange.typedRate = $0 }))
                .accessibilityIdentifier("rate")
            if exchange.typedRate == nil, let suggestion = exchange.suggestion(for: draft, in: model.ledger, quotes: model.quotes) {
                Text("帶入 \(suggestion.title)").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func save() {
        do {
            let filled = exchange.applied(to: draft, amount: typedAmount, in: model.ledger, quotes: model.quotes)
            let record = try model.ledger.validated(filled, amount: typedAmount)
            model.update { $0.save(record) }
            dismiss()
        } catch {
            warning = error.localizedDescription
            amountFocused = true
        }
    }
}
