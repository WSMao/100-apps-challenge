import CryptoKit
import Foundation

/// 「這一筆在這個帳戶的帳單上核對過了」。
///
/// 獨立的項目而不是紀錄的欄位：最後修改為準是整個項目取代，寫在紀錄上的話，一台打勾、另一台改紀錄會有一邊消失。
public struct ReconciliationMark: Codable, Identifiable, Hashable, Sendable {
    /// 紀錄、股票買賣或現金股利的識別碼。
    public let entryID: UUID
    /// 轉帳在轉出與轉入帳戶的帳單上各核對一次。
    public let accountID: UUID

    public init(entryID: UUID, accountID: UUID) {
        self.entryID = entryID
        self.accountID = accountID
    }

    /// 由內容決定，各裝置各自打勾也只會是同一個項目。
    public var id: UUID {
        var bytes = Array(SHA256.hash(data: Data("\(entryID.uuidString)/\(accountID.uuidString)".utf8)).prefix(16))
        bytes[6] = bytes[6] & 0x0F | 0x80  // UUID 版本 8
        bytes[8] = bytes[8] & 0x3F | 0x80
        return bytes.withUnsafeBytes { UUID(uuid: $0.load(as: uuid_t.self)) }
    }
}

/// 帳單上可能出現的一筆。
public struct StatementEntry: Identifiable, Equatable, Sendable {
    /// 紀錄、股票買賣或現金股利的識別碼。
    public let id: UUID
    public let date: Date
    public let title: String
    /// 照帳單的正負號：信用卡以消費（欠款增加）為正，其他帳戶以存入為正。
    public let amount: Decimal
    public let isReconciled: Bool
}

/// 一個帳戶在一段期間的對帳內容。
public struct Reconciliation: Equatable, Sendable {
    /// 期間第一天以前的帳本餘額。信用卡帳單只算本期，是 0。
    public let openingBalance: Decimal
    /// 期間內動到這個帳戶錢的每一筆，舊到新。
    public let entries: [StatementEntry]

    public var reconciledTotal: Decimal { entries.filter(\.isReconciled).reduce(0) { $0 + $1.amount } }

    /// 帳單金額減掉帳本裡已核對的部分。0 代表對上了。
    /// 帳單金額：信用卡是本期帳單金額，其他帳戶是期末餘額。
    public func difference(from statementAmount: Decimal) -> Decimal {
        statementAmount - openingBalance - reconciledTotal
    }
}

extension Ledger {
    /// `period` 兩端的日期都算在內。
    public func reconciliation(of accountID: UUID, over period: ClosedRange<Day>, calendar: Calendar = .current) -> Reconciliation {
        let account = accounts.first { $0.id == accountID }
        let isCard = account?.kind == .creditCard
        let categoryByID = Dictionary(categories.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })

        /// 這個帳戶所有的進出，存入為正。
        var movements: [(id: UUID, date: Date, title: String, amount: Decimal)] = []
        for record in records {
            var flow: Decimal?
            if record.accountID == accountID { flow = record.kind == .income ? record.amount : -record.amount }
            if record.kind == .transfer, record.toAccountID == accountID { flow = (flow ?? 0) + (record.toAmount ?? record.amount) }
            guard let flow else { continue }
            movements.append((record.id, record.date, record.title(category: record.categoryID.flatMap { categoryByID[$0] }), flow))
        }
        for trade in trades where trade.accountID == accountID {
            let title = "\(trade.side == .buy ? "買入" : "賣出") \(trade.symbol) \(trade.name)"
            movements.append((trade.id, trade.date, title.trimmingCharacters(in: .whitespaces), trade.cashFlow))
        }
        for action in stockActions where action.accountID == accountID {
            movements.append((action.id, action.date, "股利 \(action.symbol)", action.cashFlow))
        }

        let marked = Set(reconciliations.filter { $0.accountID == accountID }.map(\.entryID))
        var opening = isCard ? 0 : account?.initialBalance ?? 0
        var entries: [StatementEntry] = []
        for movement in movements.sorted(by: { ($0.date, $0.id.uuidString) < ($1.date, $1.id.uuidString) }) {
            let day = Day(movement.date, calendar: calendar)
            if period.contains(day) {
                entries.append(StatementEntry(id: movement.id, date: movement.date, title: movement.title,
                                              amount: isCard ? -movement.amount : movement.amount,
                                              isReconciled: marked.contains(movement.id)))
            } else if !isCard, day < period.lowerBound {
                opening += movement.amount
            }
        }
        return Reconciliation(openingBalance: opening, entries: entries)
    }

    public mutating func setReconciled(_ isReconciled: Bool, entry entryID: UUID, account accountID: UUID) {
        let mark = ReconciliationMark(entryID: entryID, accountID: accountID)
        reconciliations.removeAll { $0 == mark }
        if isReconciled { reconciliations.append(mark) }
    }
}

extension Reconciliation {
    /// 使用者打的帳單金額。餘額與帳單都可能是負的；沒打或打錯是 nil。
    public static func statementAmount(typing text: String) -> Decimal? {
        var text = text.trimmingCharacters(in: .whitespaces)
        let isNegative = text.hasPrefix("-") || text.hasPrefix("−")
        if isNegative { text.removeFirst() }
        guard text.contains(where: \.isNumber), let value = AmountKeypad(typing: text)?.value else { return nil }
        return isNegative ? -value : value
    }
}

extension Account {
    /// 信用卡帳期的起訖日。`offset` 0 是 `date` 所在的帳期，-1 是上一期。沒有結帳日的帳戶是 nil。
    public func statementPeriod(_ offset: Int, from date: Date, calendar: Calendar = .current) -> ClosedRange<Day>? {
        guard var cycle = billingCycle(containing: date, calendar: calendar) else { return nil }
        for _ in 0..<abs(offset) {
            let neighbour = offset < 0
                ? calendar.date(byAdding: .day, value: -1, to: cycle.start)!
                : calendar.date(byAdding: .day, value: 1, to: cycle.statementDate)!
            guard let next = billingCycle(containing: neighbour, calendar: calendar) else { return nil }
            cycle = next
        }
        return Day(cycle.start, calendar: calendar)...Day(cycle.statementDate, calendar: calendar)
    }
}
