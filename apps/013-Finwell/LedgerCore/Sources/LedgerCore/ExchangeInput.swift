import Foundation

/// 記帳表單裡匯率與轉入金額的規則，iPhone 與 Mac 一致。
/// 沒改過的欄位（nil）跟著帳戶與日期帶入已知匯率。
public struct ExchangeInput: Sendable {
    public var typedRate: String?
    public var typedReceived: String?
    /// 正在修改的紀錄。沒動過的匯率與轉入金額，日期要照舊。
    private let original: Record?

    public init(editing record: Record? = nil) {
        original = record
        typedRate = record?.rate.map { "\($0)" }
        typedReceived = record?.toAmount.map { "\($0)" }
    }

    public struct Fields {
        public let source: String
        public let target: String
        /// 要填匯率嗎。台幣交易不用；換回台幣時由兩邊金額算出。
        public var needsRate: Bool { source != Ledger.homeCurrency && !(source != target && target == Ledger.homeCurrency) }
        public var needsReceived: Bool { source != target }
    }

    public static func fields(for record: Record, in ledger: Ledger) -> Fields {
        let source = ledger.currency(of: record.accountID)
        return Fields(source: source,
                      target: record.kind == .transfer && record.loan == nil ? ledger.currency(of: record.toAccountID) : source)
    }

    public func suggestion(for record: Record, in ledger: Ledger, quotes: [ExchangeRate]) -> ExchangeRate? {
        ledger.latestRate(of: ledger.currency(of: record.accountID), quotes: quotes, on: record.date)
    }

    public func rateText(for record: Record, in ledger: Ledger, quotes: [ExchangeRate]) -> String {
        typedRate ?? suggestion(for: record, in: ledger, quotes: quotes).map { "\($0.rate)" } ?? ""
    }

    public func receivedText(for record: Record, amount: Decimal?, in ledger: Ledger, quotes: [ExchangeRate]) -> String {
        if let typedReceived { return typedReceived }
        let fields = Self.fields(for: record, in: ledger)
        guard let amount, amount > 0,
              let suggested = ledger.suggestedReceipt(amount, from: fields.source, to: fields.target,
                                                      quotes: quotes, on: record.date) else { return "" }
        return "\(suggested)"
    }

    /// 把表單上的匯率與轉入金額填進紀錄，連同匯率實際的日期。
    public func applied(to record: Record, amount: Decimal?, in ledger: Ledger, quotes: [ExchangeRate]) -> Record {
        var record = record
        let fields = Self.fields(for: record, in: ledger)
        record.rate = nil
        record.rateDate = nil
        record.toAmount = nil
        record.receiptRateDate = nil
        if fields.needsRate {
            record.rate = AmountKeypad(typing: rateText(for: record, in: ledger, quotes: quotes))?.value
            if let typedRate {
                record.rateDate = keptDate(\.rateDate, unchanged: typedRate == original?.rate.map { "\($0)" }, on: record.date)
            } else {
                record.rateDate = suggestion(for: record, in: ledger, quotes: quotes)?.date
            }
        }
        if fields.needsReceived {
            record.toAmount = AmountKeypad(typing: receivedText(for: record, amount: amount, in: ledger, quotes: quotes))?.value
            if let typedReceived {
                record.receiptRateDate = keptDate(\.receiptRateDate, unchanged: typedReceived == original?.toAmount.map { "\($0)" },
                                                  on: record.date)
            } else {
                record.receiptRateDate = ledger.receiptRateDate(from: fields.source, to: fields.target,
                                                                quotes: quotes, on: record.date)
            }
        }
        return record
    }

    /// 自己打的數字是當天看到的（nil）；沒改過的舊數字沿用原本的日期。
    private func keptDate(_ path: KeyPath<Record, Date?>, unchanged: Bool, on date: Date) -> Date? {
        guard let original, unchanged else { return nil }
        return original[keyPath: path] ?? (original.date == date ? nil : original.date)
    }
}
