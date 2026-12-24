import XCTest
@testable import LedgerCore

final class ReportTests: XCTestCase {
    private let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Taipei")!
        return calendar
    }()

    private let starter = Ledger.starter()
    private var cash: UUID { starter.accounts[0].id }
    private var bank: UUID { starter.accounts[1].id }
    private var food: UUID { starter.categories[0].id }
    private var transit: UUID { starter.categories[1].id }
    private var salary: UUID { starter.categories[8].id }
    private var living: UUID { starter.projects[0].id }

    private func date(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 0) -> Date {
        calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour))!
    }

    private func record(_ kind: RecordKind, _ amount: Decimal, _ date: Date, _ account: UUID,
                        _ category: UUID? = nil, project: UUID? = nil) -> Record {
        var record = Record(kind: kind, amount: amount, date: date, accountID: account, categoryID: category)
        record.projectID = project
        return record
    }

    private var ledger: Ledger {
        var ledger = starter
        ledger.records = [
            record(.expense, 999, date(2026, 1, 9, 23), cash, food),
            record(.expense, 100, date(2026, 1, 10), cash, food, project: living),
            record(.expense, 300, date(2026, 2, 5, 12), bank, transit),
            record(.income, 5000, date(2026, 2, 10), bank, salary),
            record(.expense, 100, date(2026, 2, 20, 23), bank, food),
            record(.transfer, 700, date(2026, 2, 1), bank),
            record(.expense, 888, date(2026, 2, 21), cash, food),
        ]
        return ledger
    }

    private var span: RecordPeriod { .custom(from: date(2026, 1, 10), to: date(2026, 2, 20)) }

    private func report(_ kind: RecordKind, by dimension: ReportDimension) -> Report {
        ledger.report(kind, by: dimension, in: span, now: date(2026, 12, 1), calendar: calendar)
    }

    func testACustomPeriodTotalsBothEndDaysAndLeavesTransfersOut() {
        let result = report(.expense, by: .category)

        XCTAssertEqual(result.totals.expense, 500)
        XCTAssertEqual(result.totals.income, 5000)
        XCTAssertEqual(result.slices.map(\.id), [transit, food])
        XCTAssertEqual(result.slices.map(\.total), [300, 200])
        XCTAssertEqual(result.slices.map(\.share), [0.6, 0.4])
    }

    func testTheSameMoneyGroupedByAccountOrByProject() {
        let accounts = report(.expense, by: .account)
        XCTAssertEqual(accounts.slices.map(\.id), [bank, cash])
        XCTAssertEqual(accounts.slices.map(\.total), [400, 100])

        let projects = report(.expense, by: .project)
        XCTAssertEqual(projects.slices.map(\.id), [nil, living])
        XCTAssertEqual(projects.slices.map(\.total), [400, 100])
    }

    func testIncomeSlicesAndAPeriodWithNothingInIt() {
        XCTAssertEqual(report(.income, by: .category).slices.map(\.id), [salary])
        let empty = ledger.report(.expense, by: .category, in: .thisMonth, now: date(2025, 6, 1), calendar: calendar)
        XCTAssertEqual(empty.totals, Totals())
        XCTAssertEqual(empty.slices, [])
    }

    func testComparingMonthsAcrossAYearBoundary() {
        var ledger = starter
        ledger.records = [
            record(.expense, 40, date(2025, 2, 3), cash, food),
            record(.expense, 70, date(2025, 12, 31, 23), cash, food),
            record(.expense, 90, date(2026, 1, 5), cash, food),
            record(.income, 500, date(2026, 2, 5), bank, salary),
            record(.expense, 60, date(2026, 2, 28, 23), cash, food),
            record(.expense, 1, date(2026, 3, 1), cash, food),
        ]

        let months = ledger.comparison(by: .month, through: .lastMonth, now: date(2026, 3, 15), calendar: calendar)

        XCTAssertEqual(months.count, 12)
        XCTAssertEqual(months.first?.start, date(2025, 3, 1))
        XCTAssertEqual(months.suffix(3).map(\.start), [date(2025, 12, 1), date(2026, 1, 1), date(2026, 2, 1)])
        XCTAssertEqual(months.suffix(3).map(\.totals.expense), [70, 90, 60])
        XCTAssertEqual(months.suffix(3).map(\.previous.expense), [0, 70, 90])
        XCTAssertEqual(months.last?.totals.income, 500)
        // 2025 年 2 月：同期。
        XCTAssertEqual(months.last?.yearAgo?.expense, 40)
        XCTAssertEqual(months.first?.totals, Totals())
    }

    func testComparingYearsStartsAtTheFirstRecord() {
        var ledger = starter
        ledger.records = [
            record(.expense, 10, date(2023, 6, 1), cash, food),
            record(.expense, 30, date(2025, 1, 1), cash, food),
            record(.expense, 50, date(2026, 12, 31, 23), cash, food),
        ]

        let years = ledger.comparison(by: .year, through: .all, now: date(2026, 3, 15), calendar: calendar)

        XCTAssertEqual(years.map(\.start), [date(2023, 1, 1), date(2024, 1, 1), date(2025, 1, 1), date(2026, 1, 1)])
        XCTAssertEqual(years.map(\.totals.expense), [10, 0, 30, 50])
        XCTAssertEqual(years.map(\.previous.expense), [0, 10, 0, 30])
        XCTAssertNil(years.last?.yearAgo)
    }

    func testAComparisonEndsWithTheChosenPeriodButNotInTheFuture() {
        func lastMonth(_ period: RecordPeriod) -> Date? {
            starter.comparison(by: .month, through: period, now: date(2026, 3, 15), calendar: calendar).last?.start
        }
        XCTAssertEqual(lastMonth(.thisYear), date(2026, 3, 1))
        XCTAssertEqual(lastMonth(.custom(from: date(2024, 5, 1), to: date(2024, 7, 31))), date(2024, 7, 1))
        XCTAssertEqual(lastMonth(.custom(from: date(2027, 5, 1), to: date(2027, 7, 31))), date(2027, 7, 1))
    }

    func testAnEmptyBookStillComparesThisYearWithTheLastOne() {
        let years = starter.comparison(by: .year, through: .all, now: date(2026, 3, 15), calendar: calendar)
        XCTAssertEqual(years.map(\.start), [date(2025, 1, 1), date(2026, 1, 1)])
    }

    func testLoansStayOutOfEveryGroupingAndComparison() {
        var ledger = ledger
        ledger.records += [
            Record(loan: Loan(action: .advance, counterparty: "小明"), amount: 4000, date: date(2026, 2, 3), accountID: cash),
            Record(loan: Loan(action: .borrow, counterparty: "小華"), amount: 6000, date: date(2026, 2, 4), accountID: bank),
        ]
        for dimension in ReportDimension.allCases {
            let result = ledger.report(.expense, by: dimension, in: span, now: date(2026, 12, 1), calendar: calendar)
            XCTAssertEqual(result.totals.expense, 500)
            XCTAssertEqual(result.totals.income, 5000)
            XCTAssertEqual(result.slices.reduce(0) { $0 + $1.total }, 500)
        }
        let months = ledger.comparison(by: .month, through: span, now: date(2026, 12, 1), calendar: calendar)
        XCTAssertEqual(months.last?.totals.expense, 1288)
        XCTAssertEqual(months.last?.totals.income, 5000)
    }
}
