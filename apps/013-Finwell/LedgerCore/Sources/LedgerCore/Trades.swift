import Foundation

public enum Market: String, Codable, CaseIterable, Sendable {
    case taiwan

    /// 這個市場的成交價、手續費與稅使用的幣別。
    public var currencyCode: String { "TWD" }
}

public enum TradeSide: String, Codable, CaseIterable, Sendable {
    case buy, sell
}

public enum TradeError: LocalizedError, Equatable {
    case invalidInput, insufficientShares, invalidAction, notHeld, currencyMismatch

    public var errorDescription: String? {
        switch self {
        case .invalidInput: "請填寫股票代號，股數需為正整數，成交價需大於 0，手續費與稅不可為負。"
        case .insufficientShares: "賣出股數超過當時的持股。"
        case .invalidAction: "請填寫股票代號；股利金額需大於 0，預扣稅不可為負或超過股利；股數與分割比例需為正整數，且分割前後不同。"
        case .notHeld: "當時的持股不足，無法記錄這筆股利或分割。"
        case .currencyMismatch: "台股的股款與股利只能使用台幣帳戶。"
        }
    }
}

/// 一筆買入或賣出。
public struct StockTrade: Codable, Identifiable, Hashable, Sendable {
    public var id = UUID()
    public var side: TradeSide
    public var market: Market
    public var symbol: String
    /// 股票名稱，可不填。
    public var name = ""
    public var shares: Decimal
    public var price: Decimal
    public var fee: Decimal
    public var tax: Decimal
    public var date: Date
    /// 付款或收款的帳戶。
    public var accountID: UUID

    public init(side: TradeSide, market: Market = .taiwan, symbol: String, shares: Decimal, price: Decimal,
                fee: Decimal = 0, tax: Decimal = 0, date: Date, accountID: UUID) {
        self.side = side
        self.market = market
        self.symbol = symbol
        self.shares = shares
        self.price = price
        self.fee = fee
        self.tax = tax
        self.date = date
        self.accountID = accountID
    }

    /// 帳戶實際進出的金額：買入為負，賣出為正。
    public var cashFlow: Decimal {
        side == .buy ? -(shares * price + fee + tax) : shares * price - fee - tax
    }
}

/// 一檔股票由買賣推算出的現況。
public struct Holding: Equatable, Sendable, Identifiable {
    public let market: Market
    public let symbol: String
    public var id: String { Holding.id(market, symbol) }
    public internal(set) var name = ""

    static func id(_ market: Market, _ symbol: String) -> String { "\(market.rawValue).\(symbol)" }
    public internal(set) var shares: Decimal = 0
    /// 手上股數的取得成本，含買入的手續費與稅。
    public internal(set) var cost: Decimal = 0
    public internal(set) var realizedProfit: Decimal = 0
    /// 收到的現金股利淨額。不併入已實現損益，也不沖減成本。
    public internal(set) var dividendIncome: Decimal = 0
    /// 賣超過持股的股數。單一裝置存不出這種帳，兩台各自賣出同一批股票、同步後才會出現。
    public internal(set) var oversoldShares: Decimal = 0

    public var averageCost: Decimal { shares == 0 ? 0 : cost / shares }
}

/// 依時間走過所有買賣與股利一次的結果。
private struct Replay {
    var holdings: [String: Holding] = [:]
    var realized: [UUID: Decimal] = [:]

    private enum Event {
        case trade(StockTrade), action(StockAction)
    }

    init(_ trades: [StockTrade], _ actions: [StockAction]) {
        // 同一時間先算股利（除權當天的買賣已是除權後），其餘照清單順序（建立順序），各裝置一致。
        let events = actions.map { (date: $0.date, event: Event.action($0)) }
            + trades.map { (date: $0.date, event: Event.trade($0)) }
        let ordered = events.enumerated().sorted { ($0.element.date, $0.offset) < ($1.element.date, $1.offset) }
        for event in ordered.map(\.element.event) {
            switch event {
            case .trade(let trade): apply(trade)
            case .action(let action): apply(action)
            }
        }
    }

    private mutating func apply(_ trade: StockTrade) {
        let key = Holding.id(trade.market, trade.symbol)
        var holding = holdings[key] ?? Holding(market: trade.market, symbol: trade.symbol)
        if !trade.name.isEmpty { holding.name = trade.name }
        switch trade.side {
        case .buy:
            holding.shares += trade.shares
            holding.cost -= trade.cashFlow
        case .sell:
            // 超過持股的部分不計損益。
            let matched = min(trade.shares, holding.shares)
            holding.oversoldShares += trade.shares - matched
            guard matched > 0 else { break }
            // 全部賣出時直接取走剩下的成本，不留除不盡的零頭。
            let removed = matched == holding.shares ? holding.cost : holding.cost * matched / holding.shares
            let proceeds = matched == trade.shares ? trade.cashFlow : trade.cashFlow * matched / trade.shares
            let profit = proceeds - removed
            holding.shares -= matched
            holding.cost -= removed
            holding.realizedProfit += profit
            realized[trade.id] = profit
        }
        holdings[key] = holding
    }

    private mutating func apply(_ action: StockAction) {
        let key = Holding.id(action.market, action.symbol)
        var holding = holdings[key] ?? Holding(market: action.market, symbol: action.symbol)
        switch action.detail {
        case .cashDividend:
            holding.dividendIncome += action.cashFlow
        case .stockDividend(let shares):
            holding.shares += shares
        case .split(let from, let to):
            // 不足一股的部分捨去（券商另以現金找零）。
            var exact = holding.shares * to / from
            NSDecimalRound(&holding.shares, &exact, 0, .down)
        }
        holdings[key] = holding
    }
}

extension Ledger {
    /// 買過的每一檔，含已全部賣出的。
    public func holdings() -> [Holding] {
        Replay(trades, stockActions).holdings.values.sorted { $0.id < $1.id }
    }

    /// 某一筆賣出的已實現損益。
    public func realizedProfit(of tradeID: UUID) -> Decimal? {
        Replay(trades, stockActions).realized[tradeID]
    }

    /// 新增或修改一筆買賣。會讓任何一筆賣出超過當時持股的改動都拒絕。
    public mutating func saveTrade(_ trade: StockTrade) throws {
        var trade = trade
        trade.symbol = Self.normalized(trade.symbol)
        guard !trade.symbol.isEmpty, Self.isPositiveWhole(trade.shares),
              trade.price > 0, trade.fee >= 0, trade.tax >= 0 else { throw TradeError.invalidInput }
        guard currency(of: trade.accountID) == trade.market.currencyCode else { throw TradeError.currencyMismatch }
        var changed = trades
        if let index = changed.firstIndex(where: { $0.id == trade.id }) {
            changed[index] = trade
        } else {
            changed.append(trade)
        }
        try replace(trades: changed, actions: stockActions)
    }

    /// 新增或修改一筆股利或分割。配股與分割當時要有持股；現金股利常晚於賣出才入帳，之前買過即可。
    public mutating func saveStockAction(_ action: StockAction) throws {
        var action = action
        action.symbol = Self.normalized(action.symbol)
        guard !action.symbol.isEmpty else { throw TradeError.invalidAction }
        if let accountID = action.accountID, currency(of: accountID) != action.market.currencyCode {
            throw TradeError.currencyMismatch
        }
        let sameStock = trades.filter { $0.market == action.market && $0.symbol == action.symbol && $0.date < action.date }
        /// 這筆生效前一刻的股數。
        var held: Decimal {
            Replay(sameStock, stockActions.filter { $0.id != action.id && $0.date <= action.date })
                .holdings[Holding.id(action.market, action.symbol)]?.shares ?? 0
        }
        switch action.detail {
        case .cashDividend(let amount, let tax, _):
            guard amount > 0, (tax ?? 0) >= 0, (tax ?? 0) <= amount else { throw TradeError.invalidAction }
            guard sameStock.contains(where: { $0.side == .buy }) else { throw TradeError.notHeld }
        case .stockDividend(let shares):
            guard Self.isPositiveWhole(shares) else { throw TradeError.invalidAction }
            guard held > 0 else { throw TradeError.notHeld }
        case .split(let from, let to):
            guard Self.isPositiveWhole(from), Self.isPositiveWhole(to), from != to else { throw TradeError.invalidAction }
            guard held * to >= from else { throw TradeError.notHeld }
        }
        var changed = stockActions
        if let index = changed.firstIndex(where: { $0.id == action.id }) {
            changed[index] = action
        } else {
            changed.append(action)
        }
        try replace(trades: trades, actions: changed)
    }

    public mutating func removeStockAction(_ id: UUID) throws {
        try replace(trades: trades, actions: stockActions.filter { $0.id != id })
    }

    public mutating func removeTrade(_ id: UUID) throws {
        try replace(trades: trades.filter { $0.id != id }, actions: stockActions)
    }

    private static func normalized(_ symbol: String) -> String {
        symbol.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
    }

    private static func isPositiveWhole(_ value: Decimal) -> Bool {
        var whole = Decimal()
        var value = value
        NSDecimalRound(&whole, &value, 0, .down)
        return whole == value && value > 0
    }

    /// 只要求改動不讓賣超變多：同步後已經賣超的帳本仍要能修正。
    private mutating func replace(trades newTrades: [StockTrade], actions newActions: [StockAction]) throws {
        func shortfall(_ trades: [StockTrade], _ actions: [StockAction]) -> Decimal {
            Replay(trades, actions).holdings.values.reduce(0) { $0 + $1.oversoldShares }
        }
        guard shortfall(newTrades, newActions) <= shortfall(trades, stockActions) else { throw TradeError.insufficientShares }
        trades = newTrades
        stockActions = newActions
    }
}
