import XCTest
@testable import LedgerCore

final class ScheduleTests: XCTestCase {
    private var calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Asia/Taipei")!
        return c
    }()

    private func noon(_ y: Int, _ m: Int, _ d: Int) -> Date {
        calendar.date(from: DateComponents(year: y, month: m, day: d, hour: 12))!
    }

    private let bank = Account(name: "銀行", kind: .bank, initialBalance: 100_000)

    private func rent(from start: Day, every frequency: Schedule.Frequency = .monthly) -> Schedule {
        var record = Record(kind: .expense, amount: 12000, date: .distantPast, accountID: bank.id)
        record.name = "房租"
        return Schedule(record: record, frequency: frequency, start: start)
    }

    private func days(_ ledger: Ledger) -> [Day] {
        ledger.records.map { Day($0.date, calendar: calendar) }.sorted()
    }

    func testMissedPeriodsAreAllPostedUpToToday() {
        var book = Ledger(accounts: [bank], schedules: [rent(from: Day(2026, 10, 5))])
        XCTAssertEqual(book.postDueRecords(on: noon(2026, 12, 25), deleted: [], calendar: calendar), 3)
        XCTAssertEqual(days(book), [Day(2026, 10, 5), Day(2026, 11, 5), Day(2026, 12, 5)])
        XCTAssertEqual(book.records.map(\.name), ["房租", "房租", "房租"])
        XCTAssertEqual(book.balance(of: bank.id), 64_000)
    }

    func testTwoDevicesPostTheSamePeriodAsTheSameSingleRecord() {
        let shared = Ledger(accounts: [bank], schedules: [rent(from: Day(2026, 11, 5))])
        var phone = shared, mac = shared
        phone.postDueRecords(on: noon(2026, 12, 25), deleted: [], calendar: calendar)
        var abroad = calendar
        abroad.timeZone = TimeZone(identifier: "America/Los_Angeles")!
        mac.postDueRecords(on: noon(2026, 12, 25), deleted: [], calendar: abroad)

        XCTAssertEqual(phone.records.map(\.id), mac.records.map(\.id))
        XCTAssertEqual(Set(phone.records.map(\.id)).count, 2)
    }

    func testPostingAgainAddsNothingAndKeepsAnEditedPeriod() {
        var book = Ledger(accounts: [bank], schedules: [rent(from: Day(2026, 11, 5))])
        book.postDueRecords(on: noon(2026, 12, 25), deleted: [], calendar: calendar)
        var edited = book.records[0]
        edited.amount = 11000
        edited.date = noon(2026, 11, 8)
        book.save(edited)

        XCTAssertEqual(book.postDueRecords(on: noon(2026, 12, 26), deleted: [], calendar: calendar), 0)
        XCTAssertEqual(book.records.map(\.amount), [11000, 12000])
    }

    private func newStore() -> LedgerStore {
        LedgerStore(url: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    }

    /// 模擬重開 App：讀檔、入帳、存檔。
    private func reopen(_ store: LedgerStore, on now: Date) throws -> Ledger {
        var book = try XCTUnwrap(try store.load())
        book.postDueRecords(on: now, deleted: try store.deletedRecordIDs(), calendar: calendar)
        try store.save(book, at: now)
        return book
    }

    func testSchedulesAreSavedInTheLedgerFile() throws {
        let store = newStore()
        let book = Ledger(accounts: [bank], schedules: [rent(from: Day(2026, 11, 5))])
        try store.save(book)
        XCTAssertEqual(try store.load(), book)
    }

    func testADeletedPeriodNeverComesBack() throws {
        let store = newStore()
        try store.save(Ledger(accounts: [bank], schedules: [rent(from: Day(2026, 11, 5))]))
        var book = try reopen(store, on: noon(2026, 12, 25))
        book.removeRecord(book.records[0].id)
        try store.save(book, at: noon(2026, 12, 25))

        XCTAssertEqual(days(try reopen(store, on: noon(2027, 1, 6))), [Day(2026, 12, 5), Day(2027, 1, 5)])
    }

    /// 另一台裝置晚一點才入帳同一期，不能蓋掉這台已經做的修改或刪除。
    func testAnAutoPostedPeriodIsOlderThanAnyUserChange() throws {
        let store = newStore()
        try store.save(Ledger(accounts: [bank], schedules: [rent(from: Day(2026, 12, 5))]))
        var book = try reopen(store, on: noon(2026, 12, 25))
        let posted = try XCTUnwrap(try store.items().first { $0.id.kind == .record })
        // 遠早於任何實際時間。
        XCTAssertLessThan(posted.modifiedAt, noon(1900, 1, 1))

        book.records[0].amount = 11000
        try store.save(book, at: noon(2026, 12, 26))
        XCTAssertEqual(try store.items().first { $0.id.kind == .record }?.modifiedAt, noon(2026, 12, 26))
    }

    func testACopyOfAPostedRecordIsAnOrdinaryRecord() throws {
        let store = newStore()
        try store.save(Ledger(accounts: [bank], schedules: [rent(from: Day(2026, 12, 5))]))
        var book = try reopen(store, on: noon(2026, 12, 25))
        let copy = try book.copy(of: book.records[0], on: noon(2026, 12, 26))
        XCTAssertNil(copy.scheduleID)
        XCTAssertNil(copy.period)
        book.save(copy)
        try store.save(book, at: noon(2026, 12, 26))
        XCTAssertEqual(try store.items().last?.modifiedAt, noon(2026, 12, 26))
    }

    func testMonthEndDatesUseTheLastDayOfShorterMonths() {
        var book = Ledger(accounts: [bank], schedules: [rent(from: Day(2027, 1, 31))])
        book.postDueRecords(on: noon(2027, 4, 30), deleted: [], calendar: calendar)
        XCTAssertEqual(days(book), [Day(2027, 1, 31), Day(2027, 2, 28), Day(2027, 3, 31), Day(2027, 4, 30)])
    }

    func testLeapDayYearlyScheduleFallsOnTheTwentyEighth() {
        var book = Ledger(accounts: [bank], schedules: [rent(from: Day(2028, 2, 29), every: .yearly)])
        book.postDueRecords(on: noon(2029, 3, 1), deleted: [], calendar: calendar)
        XCTAssertEqual(days(book), [Day(2028, 2, 29), Day(2029, 2, 28)])
    }

    func testIntervalAndShorterFrequencies() {
        var fortnightly = rent(from: Day(2026, 12, 4), every: .weekly)
        fortnightly.interval = 2
        var book = Ledger(accounts: [bank], schedules: [fortnightly])
        book.postDueRecords(on: noon(2027, 1, 3), deleted: [], calendar: calendar)
        XCTAssertEqual(days(book), [Day(2026, 12, 4), Day(2026, 12, 18), Day(2027, 1, 1)])

        var daily = Ledger(accounts: [bank], schedules: [rent(from: Day(2026, 12, 30), every: .daily)])
        daily.postDueRecords(on: noon(2027, 1, 1), deleted: [], calendar: calendar)
        XCTAssertEqual(days(daily), [Day(2026, 12, 30), Day(2026, 12, 31), Day(2027, 1, 1)])
    }

    /// 識別碼的算法一旦改變，舊版與新版 App 會把同一期記兩次。
    func testTheRecordIdentifierForAPeriodNeverChanges() {
        var schedule = rent(from: Day(2026, 12, 5))
        schedule.id = UUID(uuidString: "11111111-1111-1111-1111-111111111111")!
        var book = Ledger(accounts: [bank], schedules: [schedule])
        book.postDueRecords(on: noon(2026, 12, 5), deleted: [], calendar: calendar)
        XCTAssertEqual(book.records.map(\.id.uuidString), ["EC87C2F7-A978-8A73-8C93-7B32BA263A6C"])
    }

    private func post(_ book: inout Ledger, on now: Date) {
        book.postDueRecords(on: now, deleted: [], calendar: calendar)
    }

    func testPeriodsFallingWhilePausedAreSkipped() {
        let schedule = rent(from: Day(2026, 9, 5))
        var book = Ledger(accounts: [bank], schedules: [schedule])
        post(&book, on: noon(2026, 9, 20))
        book.pauseSchedule(schedule.id, on: noon(2026, 9, 20), calendar: calendar)
        XCTAssertTrue(book.schedules[0].isPaused)
        XCTAssertNil(book.schedules[0].nextDay(after: Day(2026, 9, 20)))
        post(&book, on: noon(2026, 11, 20))
        XCTAssertEqual(days(book), [Day(2026, 9, 5)])

        // 恢復當天到期的那一期照常入帳。
        book.resumeSchedule(schedule.id, on: noon(2026, 12, 5), calendar: calendar)
        XCTAssertFalse(book.schedules[0].isPaused)
        post(&book, on: noon(2026, 12, 25))
        XCTAssertEqual(days(book), [Day(2026, 9, 5), Day(2026, 12, 5)])
        XCTAssertEqual(book.schedules[0].nextDay(after: Day(2026, 12, 25)), Day(2027, 1, 5))
    }

    func testAnEndedScheduleStopsPostingAndKeepsItsRecords() {
        let schedule = rent(from: Day(2026, 11, 5))
        var book = Ledger(accounts: [bank], schedules: [schedule])
        post(&book, on: noon(2026, 11, 20))
        book.endSchedule(schedule.id, on: noon(2026, 11, 20), calendar: calendar)
        XCTAssertTrue(book.schedules[0].isEnded(on: Day(2026, 11, 20)))
        post(&book, on: noon(2027, 3, 1))
        XCTAssertEqual(days(book), [Day(2026, 11, 5)])
        XCTAssertNil(book.schedules[0].nextDay(after: Day(2027, 3, 1)))
    }

    /// 重新開啟已結束的排程，結束期間的期別不補。
    func testReopeningAnEndedScheduleDoesNotBackfillTheGap() {
        let schedule = rent(from: Day(2026, 9, 5))
        var book = Ledger(accounts: [bank], schedules: [schedule])
        post(&book, on: noon(2026, 9, 20))
        book.endSchedule(schedule.id, on: noon(2026, 9, 20), calendar: calendar)
        var reopened = book.schedules[0]
        reopened.end = nil
        book.saveSchedule(reopened, on: noon(2026, 12, 1), calendar: calendar)
        post(&book, on: noon(2026, 12, 25))
        XCTAssertEqual(days(book), [Day(2026, 9, 5), Day(2026, 12, 5)])
    }

    func testChangingTheAmountOnlyAffectsLaterPeriods() {
        let schedule = rent(from: Day(2026, 12, 5))
        var book = Ledger(accounts: [bank])
        book.saveSchedule(schedule, on: noon(2026, 12, 5), calendar: calendar)
        post(&book, on: noon(2026, 12, 5))
        var raised = book.schedules[0]
        raised.record.amount = 13000
        book.saveSchedule(raised, on: noon(2026, 12, 25), calendar: calendar)
        post(&book, on: noon(2027, 1, 5))
        XCTAssertEqual(book.schedules.count, 1)
        XCTAssertEqual(book.records.map(\.amount), [12000, 13000])
    }

    func testChangingTheRuleDoesNotPostSettledPeriodsAgain() {
        let schedule = rent(from: Day(2026, 10, 5))
        var book = Ledger(accounts: [bank], schedules: [schedule])
        post(&book, on: noon(2026, 12, 25))

        var changed = book.schedules[0]
        changed.frequency = .weekly
        changed.start = Day(2026, 10, 2)
        book.saveSchedule(changed, on: noon(2026, 12, 25), calendar: calendar)
        post(&book, on: noon(2026, 12, 25))

        // 舊規則最後一期是 12/5，新規則只補它之後的。
        XCTAssertEqual(days(book), [Day(2026, 10, 5), Day(2026, 11, 5), Day(2026, 12, 5),
                                    Day(2026, 12, 11), Day(2026, 12, 18), Day(2026, 12, 25)])
    }

    func testAScheduleKeepsItsAccountUntilItIsDeleted() {
        let schedule = rent(from: Day(2027, 1, 5))
        var book = Ledger(accounts: [bank], schedules: [schedule])
        XCTAssertFalse(book.removeAccount(bank.id))
        book.removeSchedule(schedule.id)
        XCTAssertTrue(book.removeAccount(bank.id))
    }

    /// 同步可能先帶來帳戶的刪除。
    func testNothingIsPostedIntoAMissingAccount() {
        var book = Ledger(schedules: [rent(from: Day(2026, 12, 5))])
        post(&book, on: noon(2026, 12, 25))
        XCTAssertEqual(book.records, [])
    }
}

/// 由內容決定的識別碼已經存在使用者的帳本裡，算法不能變。
final class DeterministicIDTests: XCTestCase {
    private let first = UUID(uuidString: "11111111-1111-1111-1111-111111111111")!
    private let second = UUID(uuidString: "22222222-2222-2222-2222-222222222222")!

    func testDerivedIdentifiersNeverChange() {
        XCTAssertEqual(Schedule.recordID(scheduleID: first, period: "m2026-12").uuidString, "EC87C2F7-A978-8A73-8C93-7B32BA263A6C")
        XCTAssertEqual(ReconciliationMark(entryID: first, accountID: second).id.uuidString, "A758572A-DF2A-804B-A9B5-A56E517691F5")
    }
}

/// 排程和同步合併的互動。
final class ScheduleSyncTests: XCTestCase {
    private func newStore() -> LedgerStore {
        LedgerStore(url: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    }

    private let bank = Account(name: "銀行", kind: .bank)
    private let now = Date(timeIntervalSinceReferenceDate: 800_000_000)

    private func schedule() -> Schedule {
        let record = Record(kind: .expense, amount: 390, date: .distantPast, accountID: bank.id)
        return Schedule(record: record, frequency: .monthly, start: Day(now))
    }

    func testTwoDevicesPostingOnePeriodMergeIntoOneRecordAndKeepADeletion() throws {
        let phone = newStore(), mac = newStore()
        let shared = Ledger(accounts: [bank], schedules: [schedule()])
        try phone.save(shared, at: now)
        try mac.save(shared, at: now)

        var onPhone = shared
        onPhone.postDueRecords(on: now, deleted: [])
        try phone.save(onPhone, at: now)
        onPhone.removeRecord(onPhone.records[0].id)
        try phone.save(onPhone, at: now.addingTimeInterval(10))

        // Mac 稍後才入帳同一期。
        var onMac = shared
        onMac.postDueRecords(on: now.addingTimeInterval(20), deleted: [])
        try mac.save(onMac, at: now.addingTimeInterval(20))

        _ = try mac.merge(try phone.items())
        _ = try phone.merge(try mac.items())
        for store in [phone, mac] {
            XCTAssertEqual(try store.load()?.records, [])
            XCTAssertEqual(try store.items().filter { $0.id.kind == .record }.count, 1)
        }
    }

    /// 一台改了排程、另一台還沒同步到就用舊條件入帳：新條件的那一筆勝出，和金額大小、合併方向無關。
    func testThePostingFromTheNewerScheduleTermsWins() throws {
        for newAmount: Decimal in [100, 900] {
            let phone = newStore(), mac = newStore()
            var terms = schedule()
            let shared = Ledger(accounts: [bank], schedules: [terms])
            try phone.save(shared, at: now)
            try mac.save(shared, at: now)

            terms.record.amount = newAmount
            var onPhone = shared
            onPhone.schedules = [terms]
            try phone.save(onPhone, at: now.addingTimeInterval(10))
            onPhone.postDueRecords(on: now.addingTimeInterval(10), deleted: [])
            try phone.save(onPhone, at: now.addingTimeInterval(10))

            // Mac 比較晚入帳，但用的是舊條件。
            var onMac = shared
            onMac.postDueRecords(on: now.addingTimeInterval(20), deleted: [])
            try mac.save(onMac, at: now.addingTimeInterval(20))

            let fromMac = try mac.items()
            _ = try mac.merge(try phone.items())
            _ = try phone.merge(fromMac)
            for store in [phone, mac] {
                XCTAssertEqual(try store.load()?.records.map(\.amount), [newAmount])
            }
        }
    }

    /// 較新的排程條件仍然輸給使用者對那一筆的修改與刪除。
    func testAUserChangeBeatsAPostingFromNewerScheduleTerms() throws {
        for deletes in [false, true] {
            let phone = newStore(), mac = newStore()
            var terms = schedule()
            let shared = Ledger(accounts: [bank], schedules: [terms])
            try phone.save(shared, at: now)
            try mac.save(shared, at: now)

            var onPhone = shared
            onPhone.postDueRecords(on: now, deleted: [])
            try phone.save(onPhone, at: now)
            if deletes { onPhone.removeRecord(onPhone.records[0].id) } else { onPhone.records[0].amount = 1 }
            try phone.save(onPhone, at: now.addingTimeInterval(1))

            terms.record.amount = 500
            var onMac = shared
            onMac.schedules = [terms]
            try mac.save(onMac, at: now.addingTimeInterval(100))
            onMac.postDueRecords(on: now.addingTimeInterval(100), deleted: [])
            try mac.save(onMac, at: now.addingTimeInterval(100))

            _ = try mac.merge(try phone.items())
            XCTAssertEqual(try mac.load()?.records.map(\.amount), deletes ? [] : [1])
        }
    }

    func testAnAccountDeletedElsewhereComesBackWhenAScheduleStillUsesIt() throws {
        let phone = newStore(), mac = newStore()
        try phone.save(Ledger(accounts: [bank]), at: now)
        try mac.save(Ledger(accounts: [bank]), at: now)
        try phone.save(Ledger(), at: now.addingTimeInterval(1))
        try mac.save(Ledger(accounts: [bank], schedules: [schedule()]), at: now.addingTimeInterval(2))

        _ = try phone.merge(try mac.items())
        XCTAssertEqual(try phone.load()?.accounts, [bank])
    }
}
