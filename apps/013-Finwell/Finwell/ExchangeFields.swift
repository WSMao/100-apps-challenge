import Foundation
import LedgerCore

/// 記帳表單裡匯率與轉入金額的規則，iPhone 與 Mac 一致。
/// 沒改過的欄位（nil）跟著帳戶與日期帶入已知匯率。
struct ExchangeInput {
    var typedRate: String?
    var typedReceived: String?

    init(editing record: Record? = nil) {
        typedRate = record?.rate.map { "\($0)" }
        typedReceived = record?.toAmount.map { "\($0)" }
    }

    struct Fields {
        let source: String
        let target: String
        /// 要填匯率嗎。台幣交易不用；換回台幣時由兩邊金額算出。
        var needsRate: Bool { source != Ledger.homeCurrency && !(source != target && target == Ledger.homeCurrency) }
        var needsReceived: Bool { source != target }
    }

    static func fields(for record: Record, in ledger: Ledger) -> Fields {
        let source = ledger.currency(of: record.accountID)
        return Fields(source: source,
                      target: record.kind == .transfer && record.loan == nil ? ledger.currency(of: record.toAccountID) : source)
    }

    func suggestion(for record: Record, in ledger: Ledger, quotes: [ExchangeRate]) -> ExchangeRate? {
        ledger.latestRate(of: ledger.currency(of: record.accountID), quotes: quotes, on: record.date)
    }

    func rateText(for record: Record, in ledger: Ledger, quotes: [ExchangeRate]) -> String {
        typedRate ?? suggestion(for: record, in: ledger, quotes: quotes).map { "\($0.rate)" } ?? ""
    }

    func receivedText(for record: Record, amount: Decimal?, in ledger: Ledger, quotes: [ExchangeRate]) -> String {
        if let typedReceived { return typedReceived }
        let fields = Self.fields(for: record, in: ledger)
        guard let amount, amount > 0,
              let suggested = ledger.suggestedReceipt(amount, from: fields.source, to: fields.target,
                                                      quotes: quotes, on: record.date) else { return "" }
        return "\(suggested)"
    }

    /// 把表單上的匯率與轉入金額填進紀錄。
    func applied(to record: Record, amount: Decimal?, in ledger: Ledger, quotes: [ExchangeRate]) -> Record {
        var record = record
        let fields = Self.fields(for: record, in: ledger)
        record.rate = fields.needsRate ? AmountKeypad(typing: rateText(for: record, in: ledger, quotes: quotes))?.value : nil
        record.toAmount = fields.needsReceived
            ? AmountKeypad(typing: receivedText(for: record, amount: amount, in: ledger, quotes: quotes))?.value : nil
        return record
    }
}
