import Foundation

/// 代墊、借入，以及之後的收回、償還。
public enum LoanAction: String, Codable, CaseIterable, Sendable {
    case advance, collect, borrow, repay

    /// 這個動作讓帳戶的錢往哪邊走：付出去的記成支出方向，收進來的記成收入方向。
    public var kind: RecordKind {
        switch self {
        case .advance, .repay: .expense
        case .collect, .borrow: .income
        }
    }

    public var title: String {
        switch self {
        case .advance: "代墊"
        case .collect: "收回"
        case .borrow: "借入"
        case .repay: "償還"
        }
    }

    /// 收回沖銷代墊，償還沖銷借入。
    public var settles: LoanAction? {
        switch self {
        case .collect: .advance
        case .repay: .borrow
        case .advance, .borrow: nil
        }
    }
}

/// 紀錄的代墊／借入資訊。有它的紀錄只搬動帳戶的錢，不算支出也不算收入。
public struct Loan: Codable, Hashable, Sendable {
    public var action: LoanAction
    /// 對象。
    public var counterparty: String

    public init(action: LoanAction, counterparty: String) {
        self.action = action
        self.counterparty = counterparty
    }
}

extension Record {
    public init(loan: Loan, amount: Decimal, date: Date, accountID: UUID) {
        self.init(kind: loan.action.kind, amount: amount, date: date, accountID: accountID)
        self.loan = loan
    }
}

/// 某個對象的未結金額。收得或還得比原本多時是負數。
public struct CounterpartyBalance: Equatable, Sendable, Identifiable {
    public let counterparty: String
    /// 金額的幣別；不同幣別分開算，匯率變動不影響結清。
    public let currency: String
    /// 應收：對方還沒還給自己的。
    public let receivable: Decimal
    /// 應付：自己還沒還給對方的。
    public let payable: Decimal

    public var id: String { "\(counterparty)/\(currency)" }

    public init(counterparty: String, currency: String = Ledger.homeCurrency, receivable: Decimal, payable: Decimal) {
        self.counterparty = counterparty
        self.currency = currency
        self.receivable = receivable
        self.payable = payable
    }
}

extension Ledger {
    /// 還有未結金額的對象與幣別，依名稱排序，同一對象台幣在前。
    public func outstandingLoans() -> [CounterpartyBalance] {
        struct Key: Hashable { let counterparty: String, currency: String }
        return Dictionary(grouping: records.filter { $0.loan != nil }) {
            Key(counterparty: $0.loan!.counterparty, currency: $0.currency ?? Self.homeCurrency)
        }
        .map { key, records in
            func sum(_ action: LoanAction) -> Decimal {
                records.filter { $0.loan?.action == action }.reduce(0) { $0 + $1.amount }
            }
            return CounterpartyBalance(counterparty: key.counterparty, currency: key.currency,
                                       receivable: sum(.advance) - sum(.collect),
                                       payable: sum(.borrow) - sum(.repay))
        }
        .filter { $0.receivable != 0 || $0.payable != 0 }
        .sorted {
            ($0.counterparty, $0.currency == Self.homeCurrency ? "" : $0.currency)
                < ($1.counterparty, $1.currency == Self.homeCurrency ? "" : $1.currency)
        }
    }

    /// 應收減應付換算成台幣。
    public func netLoans(quotes: [ExchangeRate] = []) -> NetWorth {
        converted(outstandingLoans().reduce(into: [:]) { $0[$1.currency, default: 0] += $1.receivable - $1.payable },
                  quotes: quotes)
    }
}

extension Ledger {
    /// 某個對象在這個動作上還能收回或償還多少；`excluding` 是正在修改的紀錄。
    public func outstanding(_ action: LoanAction, with counterparty: String, currency: String = Ledger.homeCurrency,
                            excluding recordID: UUID? = nil) -> Decimal {
        guard let original = action.settles else { return 0 }
        return records.reduce(0) { sum, record in
            guard record.id != recordID, let loan = record.loan, loan.counterparty == counterparty,
                  (record.currency ?? Self.homeCurrency) == currency else { return sum }
            if loan.action == original { return sum + record.amount }
            return loan.action == action ? sum - record.amount : sum
        }
    }

    /// 代墊／借入紀錄的存檔規則。
    func validatedLoan(_ record: Record) throws -> Record {
        var record = record
        guard var loan = record.loan else { return record }
        loan.counterparty = loan.counterparty.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !loan.counterparty.isEmpty else { throw RecordProblem.counterparty }
        if loan.action.settles != nil {
            var limit = max(outstanding(loan.action, with: loan.counterparty, currency: record.currency ?? Self.homeCurrency,
                                        excluding: record.id), 0)
            // 同步後可能已經超收；不讓它變多即可，原紀錄仍要能修改。
            if let old = records.first(where: { $0.id == record.id }), old.loan == loan, old.currency == record.currency { limit = max(limit, old.amount) }
            guard record.amount <= limit else { throw RecordProblem.exceedsOutstanding(limit) }
        }
        record.loan = loan
        record.kind = loan.action.kind
        record.toAccountID = nil
        record.categoryID = nil
        record.subcategory = nil
        return record
    }
}

extension Ledger {
    /// 用過的對象，最近記過的在前。
    public var counterparties: [String] {
        var seen = Set<String>()
        return records.sorted { $0.date > $1.date }.compactMap(\.loan?.counterparty).filter { seen.insert($0).inserted }
    }
}
