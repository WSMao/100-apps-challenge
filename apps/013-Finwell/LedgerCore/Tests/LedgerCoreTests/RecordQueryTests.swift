import XCTest
@testable import LedgerCore

final class RecordRowTests: XCTestCase {
    func testRowsShowTheNamesBehindEachRecordNewestFirst() {
        var ledger = Ledger.starter()
        var lunch = Record(kind: .expense, amount: 120, date: Date(timeIntervalSince1970: 1_000),
                           accountID: ledger.accounts[0].id, categoryID: ledger.categories[0].id)
        lunch.subcategory = "午餐"
        lunch.projectID = ledger.projects[0].id
        let move = Record(kind: .transfer, amount: 500, date: Date(timeIntervalSince1970: 2_000),
                          accountID: ledger.accounts[1].id, toAccountID: ledger.accounts[0].id)
        ledger.records = [lunch, move]

        let rows = ledger.rows()

        XCTAssertEqual(rows.map(\.id), [move.id, lunch.id])
        XCTAssertEqual(rows.map(\.title), ["轉帳", "午餐"])
        XCTAssertEqual(rows.map(\.categoryName), ["轉帳", "飲食"])
        XCTAssertEqual(rows.map(\.accountName), ["銀行帳戶 → 現金", "現金"])
        XCTAssertEqual(rows.map(\.projectName), ["", "生活開銷"])
        XCTAssertEqual(rows.map(\.amount), [500, 120])
    }
}

final class RecordSortTests: XCTestCase {
    private var ledger: Ledger = {
        var ledger = Ledger.starter()
        ledger.records = [(300, 3, "banana"), (20, 1, "Cherry"), (100, 2, "apple"), (20, 4, "date")].map { amount, day, name in
            var record = Record(kind: .expense, amount: Decimal(amount), date: Date(timeIntervalSince1970: Double(day) * 86_400),
                                accountID: ledger.accounts[0].id)
            record.name = name
            return record
        }
        return ledger
    }()

    func testSortingByAColumnInEitherDirection() {
        let ascending = ledger.rows(sortedBy: [KeyPathComparator(\RecordRow.title)])
        XCTAssertEqual(ascending.map(\.title), ["apple", "banana", "Cherry", "date"])

        let largestFirst = ledger.rows(sortedBy: [KeyPathComparator(\RecordRow.amount, order: .reverse)])
        XCTAssertEqual(largestFirst.map(\.amount), [300, 100, 20, 20])
    }

    func testRowsThatTieAreShownNewestFirst() {
        let smallestFirst = ledger.rows(sortedBy: [KeyPathComparator(\RecordRow.amount)])
        XCTAssertEqual(smallestFirst.map(\.title), ["date", "Cherry", "apple", "banana"])
    }
}

final class RecordSearchTests: XCTestCase {
    private var ledger: Ledger = {
        var ledger = Ledger.starter()
        func record(name: String = "", merchant: String = "", note: String = "") -> Record {
            var record = Record(kind: .expense, amount: 1, date: .now, accountID: ledger.accounts[0].id,
                                categoryID: ledger.categories[0].id)
            (record.name, record.merchant, record.note) = (name, merchant, note)
            return record
        }
        ledger.records = [record(name: "蛋餅豆漿"), record(merchant: "Seven Eleven"), record(note: "和同事的蛋糕")]
        return ledger
    }()

    private func found(_ text: String) -> Set<String> {
        Set(ledger.rows(matching: RecordFilter(searchText: text)).map { $0.record.name + $0.record.merchant + $0.record.note })
    }

    func testSearchLooksInNameMerchantAndNoteIgnoringCaseAndOuterSpaces() {
        XCTAssertEqual(found("蛋"), ["蛋餅豆漿", "和同事的蛋糕"])
        XCTAssertEqual(found("  seven "), ["Seven Eleven"])
        XCTAssertEqual(found("晚餐"), [])
        XCTAssertEqual(found("  ").count, 3)
    }
}

final class RecordFilterTests: XCTestCase {
    private let starter = Ledger.starter()
    private var cash: UUID { starter.accounts[0].id }
    private var bank: UUID { starter.accounts[1].id }
    private var food: UUID { starter.categories[0].id }
    private var travel: UUID { starter.projects[1].id }

    private var ledger: Ledger {
        var ledger = starter
        var lunch = Record(kind: .expense, amount: 1, date: .now, accountID: cash, categoryID: food)
        lunch.name = "lunch"
        var ticket = Record(kind: .expense, amount: 2, date: .now, accountID: bank, categoryID: ledger.categories[1].id)
        ticket.name = "ticket"
        ticket.projectID = travel
        var move = Record(kind: .transfer, amount: 3, date: .now, accountID: bank, toAccountID: cash)
        move.name = "move"
        ledger.records = [lunch, ticket, move]
        return ledger
    }

    private func found(_ filter: RecordFilter) -> Set<String> {
        Set(ledger.rows(matching: filter).map(\.title))
    }

    func testAnAccountIncludesTransfersIntoAndOutOfIt() {
        XCTAssertEqual(found(RecordFilter(accountID: cash)), ["lunch", "move"])
        XCTAssertEqual(found(RecordFilter(accountID: bank)), ["ticket", "move"])
    }

    func testCategoryAndProject() {
        XCTAssertEqual(found(RecordFilter(categoryID: food)), ["lunch"])
        XCTAssertEqual(found(RecordFilter(projectID: travel)), ["ticket"])
    }

    func testConditionsNarrowEachOther() {
        XCTAssertEqual(found(RecordFilter(searchText: "t", accountID: bank, projectID: travel)), ["ticket"])
        XCTAssertEqual(found(RecordFilter(accountID: cash, projectID: travel)), [])
    }
}

final class RecordPeriodTests: XCTestCase {
    private let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Taipei")!
        return calendar
    }()

    private func date(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 0, _ minute: Int = 0) -> Date {
        calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
    }

    private func found(_ period: RecordPeriod) -> [String] {
        var ledger = Ledger.starter()
        ledger.records = [date(2025, 12, 31, 23, 59), date(2026, 1, 1), date(2026, 1, 15, 12),
                          date(2026, 1, 31, 23, 59), date(2026, 2, 1)].map { date in
            var record = Record(kind: .expense, amount: 1, date: date, accountID: ledger.accounts[0].id)
            let parts = calendar.dateComponents([.month, .day], from: date)
            record.name = "\(parts.month!)/\(parts.day!)"
            return record
        }
        return ledger.rows(matching: RecordFilter(period: period), now: date(2026, 1, 20), calendar: calendar).map(\.title)
    }

    func testPresetPeriodsFollowTheCalendar() {
        XCTAssertEqual(found(.all), ["2/1", "1/31", "1/15", "1/1", "12/31"])
        XCTAssertEqual(found(.thisMonth), ["1/31", "1/15", "1/1"])
        XCTAssertEqual(found(.lastMonth), ["12/31"])
        XCTAssertEqual(found(.thisYear), ["2/1", "1/31", "1/15", "1/1"])
    }

    func testCustomPeriodIncludesBothEndDaysWhicheverOrderTheyAreGiven() {
        XCTAssertEqual(found(.custom(from: date(2026, 1, 15, 18), to: date(2026, 1, 31, 8))), ["1/31", "1/15"])
        XCTAssertEqual(found(.custom(from: date(2026, 1, 31), to: date(2026, 1, 15))), ["1/31", "1/15"])
        XCTAssertEqual(found(.custom(from: date(2026, 1, 1), to: date(2026, 1, 1))), ["1/1"])
    }
}
