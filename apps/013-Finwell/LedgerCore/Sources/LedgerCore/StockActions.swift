import Foundation

/// 股利或分割的內容。
public enum StockActionDetail: Codable, Hashable, Sendable {
    /// `amount` 是配發總額，`withholdingTax` 是發放時先扣下的稅費，幣別都跟著市場。
    case cashDividend(amount: Decimal, withholdingTax: Decimal?, accountID: UUID)
    /// 配到的股數。成本不變，平均成本跟著下降。
    case stockDividend(shares: Decimal)
    /// 分割：每 `from` 股變成 `to` 股；併股時 `to` 較小。總成本不變。
    case split(from: Decimal, to: Decimal)
}

/// 持股因為公司行為發生的變動，不是買賣。
public struct StockAction: Codable, Identifiable, Hashable, Sendable {
    public var id = UUID()
    public var market: Market
    public var symbol: String
    public var date: Date
    public var detail: StockActionDetail

    public init(market: Market = .taiwan, symbol: String, date: Date, detail: StockActionDetail) {
        self.market = market
        self.symbol = symbol
        self.date = date
        self.detail = detail
    }

    /// 收付款的帳戶；沒有金錢進出時是 nil。
    public var accountID: UUID? {
        switch detail {
        case .cashDividend(_, _, let accountID): accountID
        case .stockDividend, .split: nil
        }
    }

    /// 帳戶實際收到的金額。
    public var cashFlow: Decimal {
        switch detail {
        case .cashDividend(let amount, let tax, _): amount - (tax ?? 0)
        case .stockDividend, .split: 0
        }
    }
}
