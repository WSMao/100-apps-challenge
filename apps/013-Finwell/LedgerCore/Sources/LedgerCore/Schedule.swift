import CryptoKit
import Foundation

/// 不含時間與時區的日期。排程用它計算期別，各裝置在任何時區都得到同一組。
public struct Day: Codable, Hashable, Comparable, Sendable {
    public var year: Int
    public var month: Int
    public var day: Int

    public init(_ year: Int, _ month: Int, _ day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    /// `date` 在該時區的西曆日期。系統曆法可能是民國曆等，所以只沿用時區。
    public init(_ date: Date, calendar: Calendar = .current) {
        let parts = Self.gregorian(calendar.timeZone).dateComponents([.year, .month, .day], from: date)
        self.init(parts.year!, parts.month!, parts.day!)
    }

    /// 該日中午。
    public func date(calendar: Calendar = .current) -> Date {
        Self.gregorian(calendar.timeZone).date(from: DateComponents(year: year, month: month, day: day, hour: 12))!
    }

    public static func < (lhs: Day, rhs: Day) -> Bool {
        (lhs.year, lhs.month, lhs.day) < (rhs.year, rhs.month, rhs.day)
    }

    static func gregorian(_ timeZone: TimeZone) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar
    }
}

/// 讓紀錄到期時自動入帳的設定。
public struct Schedule: Codable, Identifiable, Hashable, Sendable {
    public enum Frequency: String, Codable, CaseIterable, Sendable {
        case daily, weekly, monthly, yearly
    }

    public var id = UUID()
    /// 每一期入帳的內容；它的識別碼與日期不使用。
    public var record: Record
    public var frequency: Frequency
    /// 每幾天／週／月／年一次。
    public var interval: Int
    /// 第一期。之後各期從它推算，日子不存在的月份取最後一天。
    public var start: Day
    /// 最後一天（含）。nil 代表一直重複。
    public var end: Day?
    public var pauses: [Pause] = []
    /// 這天（含）以前的期別已經照修改前的規則處理過，不再入帳。
    public var settledThrough: Day?
    /// 分期才有。`record.amount` 是分期的消費總額，每月入帳一期。
    public var installment: Installment?

    /// 暫停期間到期的期別不入帳：`from` 之後、`to` 之前。`to` 是 nil 代表還在暫停。
    public struct Pause: Codable, Hashable, Sendable {
        public var from: Day
        public var to: Day?
    }

    public init(record: Record, frequency: Frequency, interval: Int = 1, start: Day) {
        self.record = record
        self.frequency = frequency
        self.interval = interval
        self.start = start
    }

    /// 某一天那一期的期別。同一天、週、月、年只算一期，改了入帳日也不會重複入帳。
    func period(of day: Day) -> String {
        switch frequency {
        case .daily: "d\(day.year)-\(day.month)-\(day.day)"
        // 1970-01-01 是星期四，加 3 讓每週從星期一起算。
        case .weekly: "w\((Int(day.date(calendar: Day.gregorian(.gmt)).timeIntervalSince1970 / 86400) + 3) / 7)"
        case .monthly: "m\(day.year)-\(day.month)"
        case .yearly: "y\(day.year)"
        }
    }

    /// 由「排程＋期別」決定的紀錄識別碼，各裝置各自產生也是同一個。
    public static func recordID(scheduleID: UUID, period: String) -> UUID {
        var bytes = Array(SHA256.hash(data: Data("\(scheduleID.uuidString)/\(period)".utf8)).prefix(16))
        bytes[6] = bytes[6] & 0x0F | 0x80  // UUID 版本 8
        bytes[8] = bytes[8] & 0x3F | 0x80
        return bytes.withUnsafeBytes { UUID(uuid: $0.load(as: uuid_t.self)) }
    }

    public var isPaused: Bool { pauses.last.map { $0.to == nil } ?? false }

    public func isEnded(on day: Day) -> Bool {
        if end.map({ $0 <= day }) ?? false { return true }
        // 分期的各期都入帳了也算結束。
        guard let installment else { return false }
        if let settlement = installment.settlement { return settlement.day <= day }
        return days(through: day).count >= installment.periods
    }

    /// `day` 之後下一個會入帳的日期。暫停中或已結束時是 nil。
    public func nextDay(after day: Day) -> Day? {
        guard !isPaused, installment?.settlement == nil else { return nil }
        var upcoming = AnySequence(occurrences().lazy.filter(posts))
        if let installment { upcoming = AnySequence(upcoming.prefix(installment.periods)) }
        return upcoming.first { $0 > day }.flatMap { next in end.map { next <= $0 } ?? true ? next : nil }
    }

    /// 到 `last` 為止（含）要入帳的各期日期。
    func days(through last: Day) -> [Day] {
        let limit = [end, installment?.settlement?.day].compactMap { $0 }.reduce(last, min)
        let due = occurrences().prefix { $0 <= limit }.filter(posts)
        guard let installment else { return due }
        return Array(due.prefix(installment.periods))
    }

    /// 到 `last` 為止要入帳的內容；識別碼與日期由呼叫端填。
    func postings(through last: Day) -> [(day: Day, period: String, record: Record)] {
        let amounts = installmentAmounts
        var postings = days(through: last).enumerated().map { index, day in
            var content = record
            if let installment {
                content.amount = amounts[index]
                content.note = content.note.appendingNote("分期 \(index + 1)/\(installment.periods)")
            }
            return (day: day, period: period(of: day), record: content)
        }
        if let settlement = installment?.settlement, settlement.day <= last {
            var content = record
            content.amount = settlement.amount
            content.note = content.note.appendingNote("分期提前結清")
            postings.append((settlement.day, "settle", content))
        }
        return postings
    }

    private func posts(_ day: Day) -> Bool {
        if let settledThrough, day <= settledThrough { return false }
        return !pauses.contains { pause in day > pause.from && pause.to.map { day < $0 } ?? true }
    }

    /// 照規則排出的所有日期，不看結束、暫停。
    fileprivate func occurrences() -> some Sequence<Day> {
        let utc = Day.gregorian(.gmt)
        let unit: Calendar.Component = switch frequency {
        case .daily: .day
        case .weekly: .weekOfYear
        case .monthly: .month
        case .yearly: .year
        }
        let first = start.date(calendar: utc), step = max(interval, 1)
        // 一律從第一期推算，31 號才不會在二月之後停在 28 號。
        return (0...).lazy.map { Day(utc.date(byAdding: unit, value: $0 * step, to: first)!, calendar: utc) }
    }
}

extension Ledger {
    /// 把到期而帳本裡還沒有的期別記進去，回傳新增筆數。
    /// `deleted` 是已刪除紀錄的識別碼（`LedgerStore.deletedRecordIDs()`）。
    /// 外幣帳戶的期別帶入入帳日已知的匯率，`quotes` 是手動更新的匯率。
    @discardableResult
    public mutating func postDueRecords(on now: Date, deleted: Set<UUID>, quotes: [ExchangeRate] = [],
                                        calendar: Calendar = .current) -> Int {
        let today = Day(now, calendar: calendar)
        var known = Set(records.map(\.id))
        let before = records.count
        // 帳戶可能已在另一台裝置刪除。
        for schedule in schedules where accounts.contains(where: { $0.id == schedule.record.accountID }) {
            for posting in schedule.postings(through: today) {
                var record = posting.record
                record.id = Schedule.recordID(scheduleID: schedule.id, period: posting.period)
                guard !deleted.contains(record.id), known.insert(record.id).inserted else { continue }
                record.scheduleID = schedule.id
                record.period = posting.period
                record.date = posting.day.date(calendar: calendar)
                let currency = currency(of: record.accountID)
                if currency != Self.homeCurrency {
                    record.currency = currency
                    if let known = latestRate(of: currency, quotes: quotes, on: record.date, calendar: calendar) {
                        record.rate = known.rate
                        record.rateDate = known.date
                    } else if record.rate != nil {
                        record.rateDate = schedule.record.rateDate ?? schedule.record.date
                    }
                }
                records.append(record)
            }
        }
        return records.count - before
    }
}

extension Ledger {
    /// 新增或修改排程。已經入帳的紀錄不動，改動只影響之後的期別。
    public mutating func saveSchedule(_ schedule: Schedule, on now: Date, calendar: Calendar = .current) {
        guard let index = schedules.firstIndex(where: { $0.id == schedule.id }) else {
            schedules.append(schedule)
            return
        }
        let today = Day(now, calendar: calendar)
        let old = schedules[index]
        var new = schedule
        // 開始入帳的分期只能改內容，條件一改總額就對不起來；要改條件得先結清或刪除。
        if old.installment != nil, old.start <= today || old.installment?.settlement != nil {
            (new.frequency, new.interval, new.start, new.end) = (old.frequency, old.interval, old.start, old.end)
            new.record.amount = old.record.amount
            // 金額固定了，只能換到同幣別的帳戶。
            if currency(of: new.record.accountID) != currency(of: old.record.accountID) {
                new.record.accountID = old.record.accountID
            }
            new.installment = old.installment
        }
        if (old.frequency, old.interval, old.start) != (new.frequency, new.interval, new.start),
           let settled = old.occurrences().prefix(while: { $0 <= min(today, old.end ?? today) }).suffix(1).first {
            new.settledThrough = max(settled, new.settledThrough ?? settled)
        }
        // 延長已結束的排程等於恢復，中間的期別不補。
        if let ended = old.end, ended < today, new.end.map({ $0 > ended }) ?? true {
            new.pauses.append(.init(from: ended, to: today))
        }
        schedules[index] = new
    }

    public mutating func pauseSchedule(_ id: UUID, on now: Date, calendar: Calendar = .current) {
        changeSchedule(id) {
            if !$0.isPaused { $0.pauses.append(.init(from: Day(now, calendar: calendar))) }
        }
    }

    public mutating func resumeSchedule(_ id: UUID, on now: Date, calendar: Calendar = .current) {
        changeSchedule(id) {
            if $0.isPaused { $0.pauses[$0.pauses.count - 1].to = Day(now, calendar: calendar) }
        }
    }

    /// 今天是最後一天，已入帳的紀錄保留。
    public mutating func endSchedule(_ id: UUID, on now: Date, calendar: Calendar = .current) {
        changeSchedule(id) { $0.end = Day(now, calendar: calendar) }
    }

    /// 只刪排程，已入帳的紀錄保留。
    public mutating func removeSchedule(_ id: UUID) {
        schedules.removeAll { $0.id == id }
    }

    private mutating func changeSchedule(_ id: UUID, _ change: (inout Schedule) -> Void) {
        guard let index = schedules.firstIndex(where: { $0.id == id }) else { return }
        change(&schedules[index])
    }
}

extension LedgerStore {
    /// 存檔裡有刪除標記的紀錄。
    public func deletedRecordIDs() throws -> Set<UUID> {
        Set(try items().filter { $0.isDeleted && $0.id.kind == .record }.map(\.id.uuid))
    }
}

extension Record {
    /// 識別碼和它記載的「排程＋期別」相符；複製出來的紀錄有新的識別碼，不算。
    var isAutoPosted: Bool {
        guard let scheduleID, let period else { return false }
        return id == Schedule.recordID(scheduleID: scheduleID, period: period)
    }
}
