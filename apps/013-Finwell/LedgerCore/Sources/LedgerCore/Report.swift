import Foundation

/// 報表依什麼分組。
public enum ReportDimension: CaseIterable, Sendable {
    case category, account, project
}

public struct ReportSlice: Equatable, Sendable {
    /// 類別、帳戶或專案的識別碼；nil 是沒有指定。
    public let id: UUID?
    public let total: Decimal
    public let share: Double
}

/// 一段期間的收支，以及其中一種收支的分組比例。
public struct Report: Equatable, Sendable {
    public let totals: Totals
    public let slices: [ReportSlice]
}

extension Ledger {
    public func report(_ kind: RecordKind, by dimension: ReportDimension, in period: RecordPeriod,
                       now: Date = .now, calendar: Calendar = .current) -> Report {
        let range = period.range(now: now, calendar: calendar)
        let matching = records.filter { range?.contains($0.date) ?? true }
        return Report(totals: Self.totals(of: matching), slices: Self.slices(kind, by: dimension, of: matching))
    }

    /// 各組金額由 `totals(of:)` 算出，「什麼算收支」只在那裡決定。
    static func slices(_ kind: RecordKind, by dimension: ReportDimension, of records: [Record]) -> [ReportSlice] {
        let groups = Dictionary(grouping: records.filter { $0.kind == kind }) { record -> UUID? in
            switch dimension {
            case .category: record.categoryID
            case .account: record.accountID
            case .project: record.projectID
            }
        }
        let sums = groups.mapValues { group -> Decimal in
            let totals = Self.totals(of: group)
            return kind == .income ? totals.income : totals.expense
        }.filter { $0.value != Decimal.zero }
        let sum = sums.values.reduce(0, +)
        guard sum != 0 else { return [] }
        return sums
            .map { ReportSlice(id: $0.key, total: $0.value, share: NSDecimalNumber(decimal: $0.value / sum).doubleValue) }
            .sorted { ($0.total, $1.id?.uuidString ?? "") > ($1.total, $0.id?.uuidString ?? "") }
    }
}

/// 跨期比較的單位。
public enum ComparisonUnit: CaseIterable, Sendable {
    case month, year
}

/// 一個整月或整年的收支，以及拿來比較的數字。
public struct PeriodTotals: Equatable, Sendable {
    public let start: Date
    public let totals: Totals
    /// 上一個月 (或上一年)。
    public let previous: Totals
    /// 去年同一個月；按年比較時是 nil。
    public let yearAgo: Totals?
}

extension Ledger {
    /// 舊到新。最後一格是 `period` 結束時所在的月或年；期間跨到未來時停在今天。
    /// 按月給 12 個月，按年從第一筆紀錄那年起、至少兩年。一律算整月整年，不受期間起訖裁切。
    public func comparison(by unit: ComparisonUnit, through period: RecordPeriod,
                           now: Date = .now, calendar: Calendar = .current) -> [PeriodTotals] {
        let component: Calendar.Component = unit == .month ? .month : .year
        func start(of date: Date) -> Date { calendar.dateInterval(of: component, for: date)!.start }
        func shifted(_ date: Date, _ value: Int) -> Date { calendar.date(byAdding: component, value: value, to: date)! }

        var anchor = now
        if let range = period.range(now: now, calendar: calendar), range.lowerBound > now || range.upperBound <= now {
            anchor = range.upperBound.addingTimeInterval(-1)
        }
        let last = start(of: anchor)
        let grouped = Dictionary(grouping: records) { start(of: $0.date) }.mapValues { Self.totals(of: $0) }

        let count: Int
        switch unit {
        case .month: count = 12
        case .year:
            let first = start(of: records.map(\.date).min() ?? last)
            count = max(2, (calendar.dateComponents([.year], from: first, to: last).year ?? 0) + 1)
        }
        return (0..<count).reversed().map { offset in
            let bucket = shifted(last, -offset)
            return PeriodTotals(
                start: bucket,
                totals: grouped[bucket] ?? Totals(),
                previous: grouped[shifted(bucket, -1)] ?? Totals(),
                yearAgo: unit == .month ? grouped[calendar.date(byAdding: .year, value: -1, to: bucket)!] ?? Totals() : nil)
        }
    }
}
