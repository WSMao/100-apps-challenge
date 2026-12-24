import XCTest
import LedgerCore

final class BatchEditTests: XCTestCase {
    private let cash = Account(name: "現金", kind: .cash, initialBalance: 1000)
    private let bank = Account(name: "銀行", kind: .bank, initialBalance: 5000)

    private func expense(_ amount: Decimal, on account: Account? = nil) -> Record {
        Record(kind: .expense, amount: amount, date: Date(timeIntervalSinceReferenceDate: 500), accountID: (account ?? cash).id)
    }

    func testDeletingSeveralRecordsCanBeUndoneAndRedone() {
        let lunch = expense(30), taxi = expense(70), rent = expense(100, on: bank)
        var ledger = Ledger(accounts: [cash, bank], records: [lunch, taxi, rent])

        let revision = ledger.apply(.delete, to: [lunch.id, taxi.id])
        XCTAssertEqual(revision.count, 2)
        XCTAssertEqual(ledger.records, [rent])
        XCTAssertEqual(ledger.balance(of: cash.id), 1000)

        let redo = ledger.revert(revision)
        XCTAssertEqual(Set(ledger.records), [lunch, taxi, rent])
        XCTAssertEqual(ledger.balance(of: cash.id), 900)

        ledger.revert(redo)
        XCTAssertEqual(ledger.records, [rent])
    }

    func testChangingTheCategoryOnlyTouchesRecordsOfThatType() {
        let ledger0 = Ledger.starter()
        let food = ledger0.categories.first { $0.name == "飲食" }!
        let transport = ledger0.categories.first { $0.name == "交通" }!
        let salary = ledger0.categories.first { $0.name == "薪資" }!
        let account = ledger0.accounts[0].id, other = ledger0.accounts[1].id
        var lunch = Record(kind: .expense, amount: 120, date: .now, accountID: account, categoryID: food.id)
        lunch.subcategory = "午餐"
        let bus = Record(kind: .expense, amount: 40, date: .now, accountID: account, categoryID: transport.id)
        let pay = Record(kind: .income, amount: 500, date: .now, accountID: account, categoryID: salary.id)
        let move = Record(kind: .transfer, amount: 10, date: .now, accountID: account, toAccountID: other)
        var ledger = ledger0
        ledger.records = [lunch, bus, pay, move]

        let revision = ledger.apply(.category(transport.id), to: Set(ledger.records.map(\.id)))

        // 只有原本不是「交通」的支出被改到，子類別屬於原類別所以清掉。
        XCTAssertEqual(revision.count, 1)
        XCTAssertEqual(ledger.records.map(\.categoryID), [transport.id, transport.id, salary.id, nil])
        XCTAssertNil(ledger.records[0].subcategory)

        ledger.revert(revision)
        XCTAssertEqual(ledger.records, [lunch, bus, pay, move])
    }

    func testChangingTheAccountSkipsTransfers() {
        let lunch = expense(30), taxi = expense(70)
        let move = Record(kind: .transfer, amount: 10, date: .now, accountID: cash.id, toAccountID: bank.id)
        var ledger = Ledger(accounts: [cash, bank], records: [lunch, taxi, move])

        let revision = ledger.apply(.account(bank.id), to: [lunch.id, taxi.id, move.id])

        XCTAssertEqual(revision.count, 2)
        XCTAssertEqual(ledger.balance(of: cash.id), 990)
        XCTAssertEqual(ledger.balance(of: bank.id), 4910)

        ledger.revert(revision)
        XCTAssertEqual(ledger.records, [lunch, taxi, move])
    }

    func testSettingAndClearingTheProject() {
        let trip = Project(name: "旅行")
        let lunch = expense(30)
        let move = Record(kind: .transfer, amount: 10, date: .now, accountID: cash.id, toAccountID: bank.id)
        var ledger = Ledger(accounts: [cash, bank], projects: [trip], records: [lunch, move])

        let set = ledger.apply(.project(trip.id), to: [lunch.id, move.id])
        XCTAssertEqual(set.count, 2)
        XCTAssertEqual(ledger.records.map(\.projectID), [trip.id, trip.id])

        let cleared = ledger.apply(.project(nil), to: [lunch.id])
        XCTAssertEqual(ledger.records.map(\.projectID), [nil, trip.id])

        ledger.revert(cleared)
        ledger.revert(set)
        XCTAssertEqual(ledger.records, [lunch, move])
    }

    func testAChangeToSomethingThatNoLongerExistsDoesNothing() {
        let lunch = expense(30)
        var ledger = Ledger(accounts: [cash], records: [lunch])
        for edit in [RecordBatchEdit.account(UUID()), .category(UUID()), .project(UUID())] {
            XCTAssertEqual(ledger.apply(edit, to: [lunch.id]).count, 0)
        }
        XCTAssertEqual(ledger.records, [lunch])
    }

    /// 批次之後又被改過（手動或同步）的部分，復原時不蓋掉。
    func testUndoKeepsChangesMadeAfterTheBatch() {
        let card = Account(name: "卡", kind: .creditCard)
        let lunch = expense(30), taxi = expense(70)
        var ledger = Ledger(accounts: [cash, bank, card], records: [lunch, taxi])
        let revision = ledger.apply(.account(bank.id), to: [lunch.id, taxi.id])
        ledger.records[0].note = "之後補的備註"
        ledger.records[1].accountID = card.id

        let redo = ledger.revert(revision)

        XCTAssertEqual(ledger.records.map(\.accountID), [cash.id, card.id])
        XCTAssertEqual(ledger.records[0].note, "之後補的備註")
        XCTAssertEqual(redo.count, 1)
        ledger.revert(redo)
        XCTAssertEqual(ledger.records.map(\.accountID), [bank.id, card.id])
    }

    func testRedoingADeleteSparesARecordChangedSinceTheUndo() {
        let lunch = expense(30)
        var ledger = Ledger(accounts: [cash], records: [lunch])
        let redo = ledger.revert(ledger.apply(.delete, to: [lunch.id]))
        ledger.records[0].amount = 45

        XCTAssertEqual(ledger.revert(redo).count, 0)
        XCTAssertEqual(ledger.records.map(\.amount), [45])
    }

    /// 紀錄移走或刪掉後帳戶可能被刪除；復原時帳戶要一起回來。
    func testUndoBringsBackAnAccountDeletedAfterTheBatch() {
        for edit in [RecordBatchEdit.delete, .account(bank.id)] {
            let lunch = expense(30)
            var ledger = Ledger(accounts: [cash, bank], records: [lunch])
            let revision = ledger.apply(edit, to: [lunch.id])
            XCTAssertTrue(ledger.removeAccount(cash.id))

            ledger.revert(revision)

            XCTAssertEqual(ledger.records, [lunch], "\(edit)")
            XCTAssertEqual(Set(ledger.accounts), [cash, bank], "\(edit)")
        }
    }
}
