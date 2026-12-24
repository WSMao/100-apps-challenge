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
    case invalidInput, insufficientShares

    public var errorDescription: String? {
        switch self {
        case .invalidInput: "請填寫股票代號，股數需為正整數，成交價需大於 0，手續費與稅不可為負。"
        case .insufficientShares: "賣出股數超過當時的持股。"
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
    /// 賣超過持股的股數。單一裝置存不出這種帳，兩台各自賣出同一批股票、同步後才會出現。
    public internal(set) var oversoldShares: Decimal = 0

    public var averageCost: Decimal { shares == 0 ? 0 : cost / shares }
}

/// 依成交時間走過所有買賣一次的結果。
private struct Replay {
    var holdings: [String: Holding] = [:]
    var realized: [UUID: Decimal] = [:]

    init(_ trades: [StockTrade]) {
        // 同一時間的買賣照清單順序（建立順序），各裝置一致。
        let ordered = trades.enumerated().sorted { ($0.element.date, $0.offset) < ($1.element.date, $1.offset) }
        for trade in ordered.map(\.element) {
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
    }
}

extension Ledger {
    /// 買過的每一檔，含已全部賣出的。
    public func holdings() -> [Holding] {
        Replay(trades).holdings.values.sorted { $0.id < $1.id }
    }

    /// 某一筆賣出的已實現損益。
    public func realizedProfit(of tradeID: UUID) -> Decimal? {
        Replay(trades).realized[tradeID]
    }

    /// 新增或修改一筆買賣。會讓任何一筆賣出超過當時持股的改動都拒絕。
    public mutating func saveTrade(_ trade: StockTrade) throws {
        var trade = trade
        trade.symbol = trade.symbol.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        var whole = Decimal()
        var shares = trade.shares
        NSDecimalRound(&whole, &shares, 0, .down)
        guard !trade.symbol.isEmpty, trade.shares > 0, whole == trade.shares,
              trade.price > 0, trade.fee >= 0, trade.tax >= 0 else { throw TradeError.invalidInput }
        var changed = trades
        if let index = changed.firstIndex(where: { $0.id == trade.id }) {
            changed[index] = trade
        } else {
            changed.append(trade)
        }
        try replaceTrades(with: changed)
    }

    public mutating func removeTrade(_ id: UUID) throws {
        try replaceTrades(with: trades.filter { $0.id != id })
    }

    /// 只要求改動不讓賣超變多：同步後已經賣超的帳本仍要能修正。
    private mutating func replaceTrades(with changed: [StockTrade]) throws {
        func shortfall(_ trades: [StockTrade]) -> Decimal {
            Replay(trades).holdings.values.reduce(0) { $0 + $1.oversoldShares }
        }
        guard shortfall(changed) <= shortfall(trades) else { throw TradeError.insufficientShares }
        trades = changed
    }
}
