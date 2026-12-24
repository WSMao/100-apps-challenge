import Foundation

/// 分期的條件。
public struct Installment: Codable, Hashable, Sendable {
    /// 期數。
    public var periods: Int
    /// 利息或手續費的總額，和消費金額一起分到各期。
    public var fee: Decimal
    /// 提前結清的日子與實收金額。結清後不再有下一期。
    public var settlement: Settlement?

    public struct Settlement: Codable, Hashable, Sendable {
        public var day: Day
        public var amount: Decimal
    }

    public init(periods: Int, fee: Decimal = 0) {
        self.periods = periods
        self.fee = fee
    }
}

extension Ledger {
    /// 提前結清：到期的期別照常入帳，剩下的併成今天的一筆。
    /// `amount` 是銀行實收的金額，沒給就是尚未入帳的全部。
    public mutating func settleInstallment(_ id: UUID, amount: Decimal? = nil, on now: Date, calendar: Calendar = .current) {
        guard let index = schedules.firstIndex(where: { $0.id == id }) else { return }
        let today = Day(now, calendar: calendar)
        let unbilled = schedules[index].unbilledAmount(on: today)
        guard unbilled > 0 else { return }
        schedules[index].installment?.settlement = .init(day: today, amount: amount ?? unbilled)
    }
}

extension Schedule {
    /// 到 `day` 為止已經入帳的期數。不含提前結清那一筆。
    public func billedPeriods(on day: Day) -> Int { days(through: day).count }

    /// 到 `day` 為止還沒輪到入帳的金額。結清後或不是分期時是 0。
    public func unbilledAmount(on day: Day) -> Decimal {
        guard installment != nil, installment?.settlement == nil else { return 0 }
        return installmentAmounts.dropFirst(days(through: day).count).reduce(0, +)
    }
}

extension Schedule {
    /// 各期金額，合計恰好是消費金額加利息手續費。除不盡的尾差併入第一期。
    /// 總額是整數時各期也是整數元，否則算到分。不是分期時是空的。
    public var installmentAmounts: [Decimal] {
        guard let installment, installment.periods > 0 else { return [] }
        let total = record.amount + installment.fee
        let count = installment.periods
        let regular = (total / Decimal(count)).roundedDown(scale: total == total.roundedDown(scale: 0) ? 0 : 2)
        return [total - regular * Decimal(count - 1)] + Array(repeating: regular, count: count - 1)
    }
}

extension Decimal {
    fileprivate func roundedDown(scale: Int) -> Decimal {
        var source = self, result = Decimal()
        NSDecimalRound(&result, &source, scale, .down)
        return result
    }
}

extension String {
    func appendingNote(_ addition: String) -> String {
        isEmpty ? addition : "\(self) · \(addition)"
    }
}
