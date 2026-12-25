import Foundation

extension Ledger {
    /// 本位幣。淨資產與總額都以它呈現。
    public static var homeCurrency: String { "TWD" }
    /// 帳戶可以選的幣別。
    public static var supportedCurrencies: [String] { [homeCurrency, "USD", "JPY", "EUR", "CNY", "HKD", "GBP", "AUD"] }

    public func currency(of accountID: UUID?) -> String {
        accounts.first { $0.id == accountID }?.currency ?? Self.homeCurrency
    }

    /// 跨幣別轉帳時，照已知匯率估的轉入金額（算到分）；缺匯率時是 nil。
    public func suggestedReceipt(_ amount: Decimal, from source: String, to target: String,
                                 quotes: [ExchangeRate] = [], on day: Date) -> Decimal? {
        func rate(_ currency: String) -> Decimal? {
            currency == Self.homeCurrency ? 1 : latestRate(of: currency, quotes: quotes, on: day)?.rate
        }
        guard let paid = rate(source), let received = rate(target), received > 0 else { return nil }
        var exact = amount * paid / received, result = Decimal()
        NSDecimalRound(&result, &exact, 2, .plain)
        return result
    }

    /// `suggestedReceipt` 用到的匯率裡最舊的那個日期。
    func receiptRateDate(from source: String, to target: String, quotes: [ExchangeRate], on day: Date) -> Date? {
        [source, target].filter { $0 != Self.homeCurrency }
            .compactMap { latestRate(of: $0, quotes: quotes, on: day)?.date }.min()
    }

    /// 拿舊紀錄或範本記新的一筆時，換上 `record.date` 那天已知的匯率。
    public func repriced(_ record: Record, quotes: [ExchangeRate] = []) -> Record {
        var record = record
        if let currency = record.currency, record.toAmount == nil,
           let known = latestRate(of: currency, quotes: quotes, on: record.date) {
            record.rate = known.rate
            record.rateDate = known.date
        }
        return record
    }

    /// 照帳戶幣別整理紀錄的幣別、匯率與轉入金額。
    func withCurrency(_ record: Record) throws -> Record {
        var record = record
        let source = currency(of: record.accountID)
        let target = record.kind == .transfer && record.loan == nil ? currency(of: record.toAccountID) : source
        record.currency = source == Self.homeCurrency ? nil : source
        if source == target {
            record.toAmount = nil
        } else {
            guard let received = record.toAmount, received > 0 else { throw RecordProblem.toAmount }
            // 換回台幣時，實際成交匯率就是兩邊金額的比。
            if target == Self.homeCurrency {
                record.rate = received / record.amount
                record.rateDate = record.receiptRateDate
            }
        }
        if record.currency == nil {
            record.rate = nil
        } else if record.kind != .transfer || source != target {
            guard let rate = record.rate, rate > 0 else { throw RecordProblem.rate }
        }
        if record.rate == nil { record.rateDate = nil }
        if record.toAmount == nil { record.receiptRateDate = nil }
        return record
    }
}

extension Record {
    /// 換算成台幣的金額；外幣紀錄缺匯率時是 nil。
    public var homeAmount: Decimal? {
        currency == nil ? amount : rate.map { amount * $0 }
    }
}
