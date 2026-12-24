import XCTest
@testable import LedgerCore

final class InstallmentTests: XCTestCase {
    private var calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Asia/Taipei")!
        return c
    }()

    private func noon(_ y: Int, _ m: Int, _ d: Int) -> Date {
        calendar.date(from: DateComponents(year: y, month: m, day: d, hour: 12))!
    }

    private let card = Account(name: "信用卡", kind: .creditCard, statementDay: 5, dueDay: 20)

    private func purchase(_ amount: Decimal, periods: Int, fee: Decimal = 0, from start: Day) -> Schedule {
        var record = Record(kind: .expense, amount: amount, date: .distantPast, accountID: card.id)
        record.name = "筆電"
        var schedule = Schedule(record: record, frequency: .monthly, start: start)
        schedule.installment = Installment(periods: periods, fee: fee)
        return schedule
    }

    private func post(_ book: inout Ledger, on now: Date) {
        book.postDueRecords(on: now, deleted: [], calendar: calendar)
    }

    private func days(_ ledger: Ledger) -> [Day] {
        ledger.records.map { Day($0.date, calendar: calendar) }
    }

    func testTheRemainderGoesToTheFirstPeriodAndTheTotalIsExact() {
        var book = Ledger(accounts: [card], schedules: [purchase(10000, periods: 3, from: Day(2026, 10, 10))])
        post(&book, on: noon(2027, 6, 1))
        XCTAssertEqual(book.records.map(\.amount), [3334, 3333, 3333])
        XCTAssertEqual(days(book), [Day(2026, 10, 10), Day(2026, 11, 10), Day(2026, 12, 10)])
        XCTAssertEqual(book.balance(of: card.id), -10000)
    }

    func testFeeIsSpreadWithTheAmountAndCentsStayExact() {
        XCTAssertEqual(purchase(12000, periods: 6, fee: 500, from: Day(2026, 12, 1)).installmentAmounts,
                       [2085, 2083, 2083, 2083, 2083, 2083])
        XCTAssertEqual(purchase(Decimal(string: "100.01")!, periods: 3, from: Day(2026, 12, 1)).installmentAmounts,
                       [Decimal(string: "33.35")!, Decimal(string: "33.33")!, Decimal(string: "33.33")!])
    }

    func testEachStatementGetsItsOwnPeriodOnly() {
        var book = Ledger(accounts: [card], schedules: [purchase(10000, periods: 3, from: Day(2026, 12, 10))])
        post(&book, on: noon(2027, 1, 12))
        XCTAssertEqual(book.records.map(\.note), ["分期 1/3", "分期 2/3"])
        let cycle = card.billingCycle(containing: noon(2027, 1, 12), calendar: calendar)!
        XCTAssertEqual(book.spending(on: card.id, in: cycle, calendar: calendar), 3333)
    }

    /// 暫停只把剩下的期數往後延，總額不變。
    func testPausingDefersTheRemainingPeriods() {
        let plan = purchase(10000, periods: 3, from: Day(2026, 10, 10))
        var book = Ledger(accounts: [card], schedules: [plan])
        post(&book, on: noon(2026, 10, 10))
        book.pauseSchedule(plan.id, on: noon(2026, 10, 11), calendar: calendar)
        post(&book, on: noon(2026, 12, 20))
        XCTAssertEqual(book.records.count, 1)
        XCTAssertFalse(book.schedules[0].isEnded(on: Day(2026, 12, 20)))
        book.resumeSchedule(plan.id, on: noon(2026, 12, 20), calendar: calendar)
        post(&book, on: noon(2027, 6, 1))

        XCTAssertEqual(days(book), [Day(2026, 10, 10), Day(2027, 1, 10), Day(2027, 2, 10)])
        XCTAssertEqual(book.records.map(\.amount), [3334, 3333, 3333])
        XCTAssertTrue(book.schedules[0].isEnded(on: Day(2027, 2, 10)))
        XCTAssertNil(book.schedules[0].nextDay(after: Day(2027, 2, 10)))
    }

    func testEarlyPayoffPostsTheUnbilledAmountOnceAndStopsTheSchedule() {
        let plan = purchase(10000, periods: 3, from: Day(2026, 10, 10))
        var book = Ledger(accounts: [card], schedules: [plan])
        post(&book, on: noon(2026, 10, 10))
        XCTAssertEqual(book.schedules[0].unbilledAmount(on: Day(2026, 11, 15)), 3333)

        // 11/10 那一期到期但還沒入帳，結清時照常入帳，不併進結清金額。
        book.settleInstallment(plan.id, on: noon(2026, 11, 15), calendar: calendar)
        post(&book, on: noon(2027, 6, 1))

        XCTAssertEqual(book.records.map(\.amount), [3334, 3333, 3333])
        XCTAssertEqual(days(book), [Day(2026, 10, 10), Day(2026, 11, 10), Day(2026, 11, 15)])
        XCTAssertEqual(book.records.last?.note, "分期提前結清")
        XCTAssertTrue(book.schedules[0].isEnded(on: Day(2026, 11, 15)))
        XCTAssertNil(book.schedules[0].nextDay(after: Day(2026, 11, 15)))
        XCTAssertEqual(book.schedules[0].unbilledAmount(on: Day(2026, 11, 15)), 0)
    }

    /// 銀行可能減免利息或加收違約金，實收金額可以改。
    func testEarlyPayoffCanUseTheAmountTheBankActuallyCharges() {
        let plan = purchase(12000, periods: 6, fee: 600, from: Day(2026, 12, 10))
        var book = Ledger(accounts: [card], schedules: [plan])
        book.settleInstallment(plan.id, amount: 10000, on: noon(2026, 12, 25), calendar: calendar)
        post(&book, on: noon(2027, 6, 1))
        XCTAssertEqual(book.records.map(\.amount), [2100, 10000])
    }

    /// 已經開始的分期，改金額或期數會讓總額對不起來，只能改內容。
    func testTermsAreFixedOnceThePlanHasStarted() {
        let plan = purchase(10000, periods: 3, from: Day(2026, 10, 10))
        var book = Ledger(accounts: [card], schedules: [plan])
        post(&book, on: noon(2026, 10, 10))

        var changed = book.schedules[0]
        changed.record.amount = 20000
        changed.record.name = "筆電與螢幕"
        changed.installment = Installment(periods: 6)
        changed.start = Day(2026, 10, 1)
        changed.interval = 2
        book.saveSchedule(changed, on: noon(2026, 10, 15), calendar: calendar)
        post(&book, on: noon(2027, 6, 1))

        XCTAssertEqual(book.records.map(\.amount), [3334, 3333, 3333])
        XCTAssertEqual(book.records.map(\.name), ["筆電", "筆電與螢幕", "筆電與螢幕"])
        XCTAssertEqual(days(book), [Day(2026, 10, 10), Day(2026, 11, 10), Day(2026, 12, 10)])
    }

    func testTermsCanStillChangeBeforeTheFirstPeriod() {
        var book = Ledger(accounts: [card])
        var plan = purchase(10000, periods: 3, from: Day(2027, 1, 10))
        book.saveSchedule(plan, on: noon(2026, 12, 25), calendar: calendar)
        plan.installment = Installment(periods: 2)
        book.saveSchedule(plan, on: noon(2026, 12, 26), calendar: calendar)
        post(&book, on: noon(2027, 6, 1))
        XCTAssertEqual(book.records.map(\.amount), [5000, 5000])
    }

    /// 舊版 App 不認得分期欄位，重存會把它變成每月扣全額的週期支出，所以存檔版本要擋掉舊版。
    func testInstallmentsNeedALedgerFileOfVersion4OrLater() throws {
        let store = LedgerStore(url: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
        var plan = purchase(10000, periods: 3, fee: 90, from: Day(2026, 10, 10))
        plan.installment?.settlement = .init(day: Day(2026, 11, 1), amount: 6000)
        let book = Ledger(accounts: [card], schedules: [plan])
        try store.save(book)
        XCTAssertEqual(try store.load(), book)
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: store.url)) as? [String: Any]
        XCTAssertGreaterThanOrEqual(json?["version"] as? Int ?? 0, 4)
    }
}
