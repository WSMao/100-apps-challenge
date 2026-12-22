import Foundation

public struct BillingCycle: Equatable, Sendable {
    /// 帳期第一天的零點。
    public let start: Date
    /// 結帳日的零點；當天的消費仍算在本期。
    public let statementDate: Date
    public let dueDate: Date
}

extension Account {
    public func billingCycle(containing date: Date, calendar: Calendar = .current) -> BillingCycle? {
        guard kind == .creditCard, let statementDay, let dueDay else { return nil }
        let today = calendar.startOfDay(for: date)

        /// 指定月份的第 day 天；月份天數不足時取最後一天。
        func dayOfMonth(_ day: Int, monthsFrom reference: Date, offset: Int) -> Date {
            let first = calendar.dateInterval(of: .month, for: reference)!.start
            let month = calendar.date(byAdding: .month, value: offset, to: first)!
            let length = calendar.range(of: .day, in: .month, for: month)!.count
            return calendar.date(byAdding: .day, value: min(max(day, 1), length) - 1, to: month)!
        }

        var statement = dayOfMonth(statementDay, monthsFrom: today, offset: 0)
        if statement < today { statement = dayOfMonth(statementDay, monthsFrom: today, offset: 1) }
        let previous = dayOfMonth(statementDay, monthsFrom: statement, offset: -1)
        var due = dayOfMonth(dueDay, monthsFrom: statement, offset: 0)
        if due <= statement { due = dayOfMonth(dueDay, monthsFrom: statement, offset: 1) }
        return BillingCycle(start: calendar.date(byAdding: .day, value: 1, to: previous)!, statementDate: statement, dueDate: due)
    }
}
