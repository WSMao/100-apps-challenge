import LedgerCore
import SwiftUI

/// 持股清單：手上的股票在前，全部賣出過的另列一段。
struct HoldingsView: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false

    var body: some View {
        let holdings = model.ledger.holdings()
        let held = holdings.filter { $0.shares > 0 }
        let closed = holdings.filter { $0.shares == 0 }
        List {
            if !holdings.isEmpty {
                Section {
                    LabeledContent("持股成本", value: held.reduce(0) { $0 + $1.cost }.money)
                    LabeledContent("已實現損益") { ProfitText(value: holdings.reduce(0) { $0 + $1.realizedProfit }) }
                    let dividends = holdings.reduce(0) { $0 + $1.dividendIncome }
                    if dividends != 0 {
                        LabeledContent("股利收入") { ProfitText(value: dividends) }
                    }
                }
                .listRowBackground(Theme.card)
            }
            section("持有中", held)
            section("已出清", closed)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .overlay {
            if holdings.isEmpty {
                ContentUnavailableView("還沒有持股", systemImage: "chart.line.uptrend.xyaxis", description: Text("點右上角的 + 記錄第一筆買入"))
            }
        }
        .navigationTitle("股票持股")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { Button("新增買賣", systemImage: "plus") { adding = true } }
        .sheet(isPresented: $adding) { TradeForm() }
    }

    @ViewBuilder
    private func section(_ title: String, _ holdings: [Holding]) -> some View {
        if !holdings.isEmpty {
            Section(title) {
                ForEach(holdings) { holding in
                    NavigationLink { HoldingDetailView(holdingID: holding.id) } label: { row(holding) }
                        .accessibilityIdentifier("holdingRow")
                }
            }
            .listRowBackground(Theme.card)
        }
    }

    private func row(_ holding: Holding) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text(holding.title)
                Text(holding.shares > 0 ? "\(holding.shares.money) 股 · 平均成本 \(holding.averageCost.money)" : "0 股")
                    .font(.caption).foregroundStyle(.secondary)
                if holding.oversoldShares > 0 { OversoldWarning(shares: holding.oversoldShares) }
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 4) {
                Text(holding.cost.money).font(.system(.body, design: .rounded, weight: .medium))
                ProfitText(value: holding.realizedProfit).font(.caption)
            }
        }
    }
}

/// 一檔股票的成本、損益與買賣紀錄。
struct HoldingDetailView: View {
    @Environment(AppModel.self) private var model
    let holdingID: Holding.ID
    @State private var adding = false
    @State private var addingAction = false

    var body: some View {
        let holding = model.ledger.holdings().first { $0.id == holdingID }
        let trades = model.ledger.trades
            .filter { trade in trade.symbol == holding?.symbol && trade.market == holding?.market }
            .sorted { $0.date > $1.date }
        let actions = model.ledger.stockActions
            .filter { action in action.symbol == holding?.symbol && action.market == holding?.market }
            .sorted { $0.date > $1.date }
        List {
            if let holding {
                Section {
                    LabeledContent("股數") { Text(holding.shares.money).accessibilityIdentifier("holdingShares") }
                    LabeledContent("平均成本") { Text(holding.averageCost.money).accessibilityIdentifier("holdingAverageCost") }
                    LabeledContent("持股成本", value: holding.cost.money)
                    HStack {
                        Text("已實現損益")
                        Spacer()
                        ProfitText(value: holding.realizedProfit).accessibilityIdentifier("realizedProfit")
                    }
                    if holding.dividendIncome != 0 {
                        HStack {
                            Text("股利收入")
                            Spacer()
                            ProfitText(value: holding.dividendIncome).accessibilityIdentifier("dividendIncome")
                        }
                    }
                    if holding.oversoldShares > 0 { OversoldWarning(shares: holding.oversoldShares) }
                }
                .listRowBackground(Theme.card)

                Section("買賣紀錄") {
                    ForEach(trades) { TradeRow(trade: $0) }
                }
                .listRowBackground(Theme.card)

                if !actions.isEmpty {
                    Section("股利與分割") {
                        ForEach(actions) { StockActionRow(action: $0) }
                    }
                    .listRowBackground(Theme.card)
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .navigationTitle(holding?.title ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            Button("新增股利或分割", systemImage: "gift") { addingAction = true }
            Button("新增買賣", systemImage: "plus") { adding = true }
        }
        .sheet(isPresented: $addingAction) {
            if let holding { StockActionForm(market: holding.market, symbol: holding.symbol) }
        }
        .sheet(isPresented: $adding) { TradeForm(symbol: holding?.symbol ?? "", name: holding?.name ?? "") }
    }
}

/// 點一下編輯、左滑刪除的買賣列。
struct TradeRow: View {
    @Environment(AppModel.self) private var model
    let trade: StockTrade
    @State private var editing = false
    @State private var failure: String?

    var body: some View {
        Button { editing = true } label: {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(trade.side.title) \(trade.symbol) \(trade.shares.money) 股 @ \(trade.price.money)")
                    Text("\(trade.date.slashTitle) · \(model.account(trade.accountID)?.name ?? "")")
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 4) {
                    Text(trade.cashFlow.signedMoney).font(.system(.body, design: .rounded, weight: .medium))
                    if let profit = model.ledger.realizedProfit(of: trade.id) {
                        ProfitText(value: profit).font(.caption)
                    }
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("tradeRow")
        .swipeActions {
            Button("刪除", role: .destructive) {
                model.update {
                    do { try $0.removeTrade(trade.id) } catch { failure = "刪除後會有賣出超過持股，請先修改或刪除那筆賣出。" }
                }
            }
        }
        .sheet(isPresented: $editing) { TradeForm(editing: trade) }
        .alert(failure ?? "", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("好", role: .cancel) {}
        }
    }
}

struct TradeForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    private let editing: StockTrade?
    @State private var side: TradeSide
    @State private var symbol: String
    @State private var name: String
    @State private var shares: String
    @State private var price: String
    @State private var fee: String
    @State private var tax: String
    @State private var date: Date
    @State private var accountID: UUID?
    @State private var failure: String?

    init(editing: StockTrade? = nil, symbol: String = "", name: String = "") {
        self.editing = editing
        _side = State(initialValue: editing?.side ?? .buy)
        _symbol = State(initialValue: editing?.symbol ?? symbol)
        _name = State(initialValue: editing?.name ?? name)
        _shares = State(initialValue: editing.map { "\($0.shares)" } ?? "")
        _price = State(initialValue: editing.map { "\($0.price)" } ?? "")
        _fee = State(initialValue: editing.map { "\($0.fee)" } ?? "")
        _tax = State(initialValue: editing.map { "\($0.tax)" } ?? "")
        _date = State(initialValue: editing?.date ?? .now)
        _accountID = State(initialValue: editing?.accountID)
    }

    /// 股款不能用信用卡付，也只能用台幣帳戶。
    private var accounts: [Account] {
        model.ledger.accounts.filter { $0.kind != .creditCard && $0.currency == (editing?.market ?? .taiwan).currencyCode }
    }
    private var selectedAccountID: UUID? { accountID ?? (accounts.first { $0.kind == .bank } ?? accounts.first)?.id }

    var body: some View {
        NavigationStack {
            Form {
                Picker("買賣", selection: $side) {
                    ForEach(TradeSide.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                Section {
                    field("股票代號", $symbol, "tradeSymbol", prompt: "2330", keyboard: .asciiCapable)
                    field("名稱", $name, "tradeName", prompt: "選填", keyboard: .default)
                    field("股數", $shares, "tradeShares", prompt: "0", keyboard: .numberPad)
                    field("成交價", $price, "tradePrice", prompt: "0", keyboard: .decimalPad)
                    field("手續費", $fee, "tradeFee", prompt: "0", keyboard: .decimalPad)
                    field("交易稅", $tax, "tradeTax", prompt: "0", keyboard: .decimalPad)
                }
                Section {
                    Picker(side == .buy ? "付款帳戶" : "收款帳戶", selection: Binding(get: { selectedAccountID }, set: { accountID = $0 })) {
                        ForEach(accounts) { Text($0.name).tag(Optional($0.id)) }
                    }
                    DatePicker("成交時間", selection: $date)
                } footer: {
                    if let trade { Text("帳戶\(side == .buy ? "支出" : "收入") \(abs(trade.cashFlow).money)") }
                }
            }
            .navigationTitle(editing == nil ? "新增買賣" : "編輯買賣")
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

    private func field(_ title: String, _ text: Binding<String>, _ identifier: String, prompt: String,
                       keyboard: UIKeyboardType) -> some View {
        LabeledContent(title) {
            TextField(prompt, text: text)
                .keyboardType(keyboard)
                .autocorrectionDisabled()
                .multilineTextAlignment(.trailing)
                .accessibilityIdentifier(identifier)
        }
    }

    /// 欄位都讀得懂時的買賣內容；手續費與稅留空是 0。
    private var trade: StockTrade? {
        guard let accountID = selectedAccountID, let shares = Decimal(formText: shares), let price = Decimal(formText: price),
              let fee = Decimal(formText: fee), let tax = Decimal(formText: tax) else { return nil }
        var trade = StockTrade(side: side, market: editing?.market ?? .taiwan, symbol: symbol, shares: shares,
                               price: price, fee: fee, tax: tax, date: date, accountID: accountID)
        trade.name = name.trimmingCharacters(in: .whitespaces)
        if let editing { trade.id = editing.id }
        return trade
    }

    private func save() {
        guard let trade else {
            failure = TradeError.invalidInput.localizedDescription
            return
        }
        // 先在副本上試，拒絕時帳本和存檔都不動。
        var draft = model.ledger
        do {
            try draft.saveTrade(trade)
        } catch {
            failure = error.localizedDescription
            return
        }
        model.update { $0 = draft }
        dismiss()
    }
}

struct ProfitText: View {
    let value: Decimal

    var body: some View {
        // 台股習慣：賺是紅色、賠是綠色。
        Text(value.signedMoney)
            .foregroundStyle(value > 0 ? Theme.expense : value < 0 ? Theme.income : .secondary)
    }
}

private struct OversoldWarning: View {
    let shares: Decimal

    var body: some View {
        Label("賣出比持股多 \(shares.money) 股，請檢查買賣紀錄", systemImage: "exclamationmark.triangle")
            .font(.caption)
            .foregroundStyle(.orange)
    }
}

extension Holding {
    var title: String { name.isEmpty ? symbol : "\(symbol) \(name)" }
}

extension TradeSide {
    var title: String {
        switch self {
        case .buy: "買入"
        case .sell: "賣出"
        }
    }
}

extension Decimal {
    /// 表單欄位的數字；留空是 0，看不懂是 nil。
    init?(formText text: String) {
        let plain = text.replacingOccurrences(of: ",", with: "").trimmingCharacters(in: .whitespaces)
        // `Decimal(string:)` 會接受後面帶雜字的字串，先用 `Double` 擋掉。
        guard plain.isEmpty || Double(plain) != nil,
              let value = Decimal(string: plain.isEmpty ? "0" : plain, locale: Locale(identifier: "en_US_POSIX")) else { return nil }
        self = value
    }

    var signedMoney: String { (self > 0 ? "+" : "") + money }
}
