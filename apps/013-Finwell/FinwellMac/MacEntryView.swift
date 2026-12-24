import LedgerCore
import SwiftUI

/// Mac 的記帳表單：打開時游標在金額，Tab 換欄位，Return 儲存，Esc 取消。
struct MacEntryView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var draft = Record(kind: .expense, amount: 0, date: .now, accountID: UUID())
    @State private var amount = ""
    @State private var warning: String?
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
                if draft.loan != nil {
                    MacLoanFields(draft: $draft)
                    ChoiceField(label: "帳戶", selection: $draft.accountID, options: accounts)
                } else if draft.kind == .transfer {
                    ChoiceField(label: "轉出帳戶", selection: $draft.accountID, options: accounts)
                    ChoiceField(label: "轉入帳戶", selection: $draft.toAccountID,
                                options: model.ledger.accounts.map { (UUID?.some($0.id), $0.name) })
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
    }

    private var accounts: [(value: UUID, title: String)] { model.ledger.accounts.map { ($0.id, $0.name) } }

    private func save() {
        do {
            let record = try model.ledger.validated(draft, amount: AmountKeypad(typing: amount)?.value)
            model.update { $0.save(record) }
            dismiss()
        } catch {
            warning = error.localizedDescription
            amountFocused = true
        }
    }
}
