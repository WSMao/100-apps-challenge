import LedgerCore
import SwiftUI

/// 點一下編輯、左滑刪除的股利或分割列。
struct StockActionRow: View {
    @Environment(AppModel.self) private var model
    let action: StockAction
    @State private var editing = false
    @State private var failure: String?

    var body: some View {
        Button { editing = true } label: {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text(title)
                    Text(subtitle).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                if action.accountID != nil {
                    Text(action.cashFlow.signedMoney).font(.system(.body, design: .rounded, weight: .medium))
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("stockActionRow")
        .swipeActions {
            Button("刪除", role: .destructive) {
                model.update {
                    do { try $0.removeStockAction(action.id) } catch { failure = "刪除後會有賣出超過持股，請先修改或刪除那筆賣出。" }
                }
            }
        }
        .sheet(isPresented: $editing) { StockActionForm(editing: action) }
        .alert(failure ?? "", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("好", role: .cancel) {}
        }
    }

    private var title: String {
        switch action.detail {
        case .cashDividend: "現金股利 \(action.symbol)"
        case .stockDividend(let shares): "股票股利 \(action.symbol) +\(shares.money) 股"
        case .split(let from, let to): "分割 \(action.symbol) \(from.money) 股變 \(to.money) 股"
        }
    }

    private var subtitle: String {
        var parts = [action.date.slashTitle]
        if let account = model.account(action.accountID) { parts.append(account.name) }
        if case .cashDividend(_, let tax?, _) = action.detail, tax > 0 { parts.append("預扣稅 \(tax.money)") }
        return parts.joined(separator: " · ")
    }
}

struct StockActionForm: View {
    private enum Kind: CaseIterable {
        case cashDividend, stockDividend, split

        var title: String {
            switch self {
            case .cashDividend: "現金股利"
            case .stockDividend: "股票股利"
            case .split: "分割"
            }
        }
    }

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    private let editing: StockAction?
    private let market: Market
    private let symbol: String
    @State private var kind = Kind.cashDividend
    @State private var amount = ""
    @State private var tax = ""
    @State private var shares = ""
    @State private var from = "1"
    @State private var to = ""
    @State private var date = Date.now
    @State private var accountID: UUID?
    @State private var failure: String?

    init(market: Market, symbol: String) {
        editing = nil
        self.market = market
        self.symbol = symbol
    }

    init(editing: StockAction) {
        self.editing = editing
        market = editing.market
        symbol = editing.symbol
        _date = State(initialValue: editing.date)
        _accountID = State(initialValue: editing.accountID)
        switch editing.detail {
        case .cashDividend(let amount, let tax, _):
            _amount = State(initialValue: "\(amount)")
            _tax = State(initialValue: tax.map { "\($0)" } ?? "")
        case .stockDividend(let shares):
            _kind = State(initialValue: .stockDividend)
            _shares = State(initialValue: "\(shares)")
        case .split(let from, let to):
            _kind = State(initialValue: .split)
            _from = State(initialValue: "\(from)")
            _to = State(initialValue: "\(to)")
        }
    }

    /// 股利不會入到信用卡，也只能入台幣帳戶。
    private var accounts: [Account] { model.ledger.accounts.filter { $0.kind != .creditCard && $0.currency == market.currencyCode } }
    private var selectedAccountID: UUID? { accountID ?? (accounts.first { $0.kind == .bank } ?? accounts.first)?.id }

    var body: some View {
        NavigationStack {
            Form {
                Picker("種類", selection: $kind) {
                    ForEach(Kind.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                Section {
                    switch kind {
                    case .cashDividend:
                        field("股利總額", $amount, "actionAmount", prompt: "0")
                        field("預扣稅", $tax, "actionTax", prompt: "選填")
                    case .stockDividend:
                        field("配到股數", $shares, "actionShares", prompt: "0")
                    case .split:
                        field("原本每幾股", $from, "actionSplitFrom", prompt: "1")
                        field("變成幾股", $to, "actionSplitTo", prompt: "0")
                    }
                }
                Section {
                    if kind == .cashDividend {
                        Picker("入帳帳戶", selection: Binding(get: { selectedAccountID }, set: { accountID = $0 })) {
                            ForEach(accounts) { Text($0.name).tag(Optional($0.id)) }
                        }
                    }
                    DatePicker(kind == .cashDividend ? "入帳日" : "生效日", selection: $date, displayedComponents: .date)
                } footer: {
                    switch kind {
                    case .cashDividend:
                        if let action { Text("帳戶收入 \(action.cashFlow.money)") }
                    case .stockDividend:
                        Text("持股成本不變，平均成本下降。生效日填除權日。")
                    case .split:
                        Text("持股成本不變，不足一股的部分捨去。併股時填較小的股數。")
                    }
                }
            }
            .navigationTitle(editing == nil ? "新增股利或分割" : "編輯股利或分割")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("儲存", action: save) }
            }
            .alert(failure ?? "", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
                Button("好", role: .cancel) {}
            }
        }
    }

    private func field(_ title: String, _ text: Binding<String>, _ identifier: String, prompt: String) -> some View {
        LabeledContent(title) {
            TextField(prompt, text: text)
                .keyboardType(.decimalPad)
                .multilineTextAlignment(.trailing)
                .accessibilityIdentifier(identifier)
        }
    }

    /// 欄位都讀得懂時的內容。
    private var action: StockAction? {
        let detail: StockActionDetail
        switch kind {
        case .cashDividend:
            guard let accountID = selectedAccountID, let amount = AmountKeypad(typing: amount)?.value,
                  let withheld = AmountKeypad(typing: tax)?.value else { return nil }
            detail = .cashDividend(amount: amount,
                                   withholdingTax: tax.trimmingCharacters(in: .whitespaces).isEmpty ? nil : withheld,
                                   accountID: accountID)
        case .stockDividend:
            guard let shares = AmountKeypad(typing: shares)?.value else { return nil }
            detail = .stockDividend(shares: shares)
        case .split:
            guard let from = AmountKeypad(typing: from)?.value, let to = AmountKeypad(typing: to)?.value else { return nil }
            detail = .split(from: from, to: to)
        }
        // 只記日期：同一天的買賣一律算在生效之後。
        var action = StockAction(market: market, symbol: symbol, date: Calendar.current.startOfDay(for: date), detail: detail)
        if let editing { action.id = editing.id }
        return action
    }

    private func save() {
        guard let action else {
            failure = TradeError.invalidAction.localizedDescription
            return
        }
        // 先在副本上試，拒絕時帳本和存檔都不動。
        var draft = model.ledger
        do {
            try draft.saveStockAction(action)
        } catch {
            failure = error.localizedDescription
            return
        }
        model.update { $0 = draft }
        dismiss()
    }
}
