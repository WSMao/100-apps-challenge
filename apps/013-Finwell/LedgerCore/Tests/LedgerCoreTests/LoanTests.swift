import XCTest
import LedgerCore

final class LoanTests: XCTestCase {
    private let cash = Account(name: "現金", kind: .cash, initialBalance: 1000)
    private let date = Date(timeIntervalSinceReferenceDate: 500)

    private func loan(_ action: LoanAction, _ amount: Decimal, _ counterparty: String = "小明") -> Record {
        Record(loan: Loan(action: action, counterparty: counterparty), amount: amount, date: date, accountID: cash.id)
    }

    func testAdvancesAndBorrowingsMoveMoneyButAreNotExpenseOrIncome() {
        var ledger = Ledger(accounts: [cash])
        ledger.save(loan(.advance, 300))
        ledger.save(loan(.collect, 100))
        ledger.save(loan(.borrow, 500))
        ledger.save(loan(.repay, 200))

        XCTAssertEqual(ledger.balance(of: cash.id), 1100)
        XCTAssertEqual(ledger.totals(inMonthOf: date), Totals())
        XCTAssertEqual(ledger.breakdown(.expense, inMonthOf: date), [])
        XCTAssertEqual(ledger.breakdown(.income, inMonthOf: date), [])
    }

    func testPartialCollectionsAndRepaymentsLeaveWhatIsStillOutstandingPerCounterparty() {
        var ledger = Ledger(accounts: [cash])
        ledger.save(loan(.advance, 300))
        ledger.save(loan(.advance, 200))
        ledger.save(loan(.collect, 100))
        ledger.save(loan(.collect, 150))
        ledger.save(loan(.borrow, 80))
        ledger.save(loan(.borrow, 1000, "阿華"))
        ledger.save(loan(.repay, 400, "阿華"))
        // 結清的對象不列出。
        ledger.save(loan(.advance, 60, "老王"))
        ledger.save(loan(.collect, 60, "老王"))

        XCTAssertEqual(ledger.outstandingLoans(), [
            CounterpartyBalance(counterparty: "小明", receivable: 250, payable: 80),
            CounterpartyBalance(counterparty: "阿華", receivable: 0, payable: 600),
        ])
    }

    func testNetWorthCountsReceivablesAndPayables() {
        var ledger = Ledger(accounts: [cash])
        ledger.save(loan(.advance, 300))
        XCTAssertEqual(ledger.netWorth, 1000)
        ledger.save(loan(.borrow, 500, "阿華"))
        XCTAssertEqual(ledger.netWorth, 1000)
        ledger.save(loan(.collect, 120))
        ledger.save(loan(.repay, 500, "阿華"))
        XCTAssertEqual(ledger.netWorth, 1000)
    }

    /// 明細卡片的「複製」和範本直接新增，套用和記帳表單一樣的規則。
    func testACopyCannotCollectMoreThanIsOutstanding() throws {
        var ledger = Ledger(accounts: [cash])
        ledger.save(loan(.advance, 300))
        let collection = loan(.collect, 200)
        ledger.save(collection)
        XCTAssertThrowsError(try ledger.copy(of: collection, on: date)) {
            XCTAssertEqual($0 as? RecordProblem, .exceedsOutstanding(100))
        }

        ledger.save(loan(.advance, 100))
        let copy = try ledger.copy(of: collection, on: date.addingTimeInterval(60))
        XCTAssertNotEqual(copy.id, collection.id)
        XCTAssertEqual(copy.date, date.addingTimeInterval(60))
        XCTAssertEqual(copy.amount, 200)
    }

    private func assertProblem(_ expected: RecordProblem, _ ledger: Ledger, _ record: Record,
                               file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertThrowsError(try ledger.validated(record, amount: record.amount), file: file, line: line) {
            XCTAssertEqual($0 as? RecordProblem, expected, file: file, line: line)
        }
    }

    func testALoanNeedsACounterpartyAndKeepsNoCategory() throws {
        let ledger = Ledger.starter()
        var record = loan(.advance, 300, "  ")
        record.accountID = ledger.accounts[0].id
        assertProblem(.counterparty, ledger, record)

        record.loan?.counterparty = " 小明 "
        record.kind = .transfer
        record.toAccountID = ledger.accounts[1].id
        record.categoryID = ledger.categories[0].id
        record.subcategory = "早餐"
        let saved = try ledger.validated(record, amount: 300)
        XCTAssertEqual(saved.loan?.counterparty, "小明")
        XCTAssertEqual(saved.kind, .expense)
        XCTAssertNil(saved.toAccountID)
        XCTAssertNil(saved.categoryID)
        XCTAssertNil(saved.subcategory)
        XCTAssertNil(ledger.withDefaults(loan(.borrow, 1)).categoryID)
        XCTAssertEqual(ledger.withDefaults(loan(.borrow, 1)).accountID, ledger.accounts[0].id)
    }

    func testCollectingOrRepayingMoreThanIsOutstandingIsRefused() throws {
        var ledger = Ledger(accounts: [cash])
        ledger.save(loan(.advance, 300))
        ledger.save(loan(.borrow, 50))
        assertProblem(.exceedsOutstanding(300), ledger, loan(.collect, 301))
        assertProblem(.exceedsOutstanding(50), ledger, loan(.repay, 51))
        assertProblem(.exceedsOutstanding(0), ledger, loan(.collect, 1, "阿華"))

        var collection = loan(.collect, 300)
        ledger.save(try ledger.validated(collection, amount: 300))
        // 修改既有的收回時，不把它自己算成已收。
        collection.note = "現金"
        XCTAssertNoThrow(try ledger.validated(collection, amount: 300))
        // 同步後已經收超過的帳，原金額仍可修改其他欄位。
        ledger.save(loan(.collect, 40))
        XCTAssertNoThrow(try ledger.validated(collection, amount: 300))
        // 新增的收回不能再加。
        assertProblem(.exceedsOutstanding(0), ledger, loan(.collect, 1))
    }

    func testAnUnnamedLoanRecordIsTitledByActionAndCounterparty() {
        XCTAssertEqual(loan(.advance, 1).title(category: nil), "代墊：小明")
        XCTAssertEqual(loan(.repay, 1, "阿華").title(category: nil), "償還：阿華")
        var named = loan(.borrow, 1)
        named.name = "週轉"
        XCTAssertEqual(named.title(category: nil), "週轉")
    }

    func testLoansSurviveSavingAndOlderAppsRefuseTheFile() throws {
        let store = LedgerStore(url: FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString)/ledger.json"))
        let ledger = Ledger(accounts: [cash], records: [loan(.borrow, 500)])
        try store.save(ledger)
        XCTAssertEqual(try store.load(), ledger)
        // 舊版不認得 `loan`，重存會把代墊變回支出，所以要讓它拒絕開檔。
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: store.url)) as? [String: Any]
        XCTAssertEqual(json?["version"] as? Int, 8)
    }

    func testAnAccountUsedOnlyByALoanCannotBeDeleted() {
        var ledger = Ledger(accounts: [cash], records: [loan(.advance, 1)])
        XCTAssertFalse(ledger.removeAccount(cash.id))
    }

    func testAdvancesOnACardArePartOfItsBillButNotProjectSpending() {
        let card = Account(name: "信用卡", kind: .creditCard, statementDay: 5, dueDay: 20)
        let project = Project(name: "旅行")
        var record = loan(.advance, 700)
        record.accountID = card.id
        record.projectID = project.id
        let ledger = Ledger(accounts: [card], projects: [project], records: [record])
        XCTAssertEqual(ledger.spending(on: card.id, in: card.billingCycle(containing: date)!), 700)
        XCTAssertEqual(ledger.spending(inProject: project.id, monthOf: date), 0)
    }

    func testTableRowsShowTheActionAndSearchFindsTheCounterparty() {
        let ledger = Ledger(accounts: [cash], records: [loan(.advance, 1), loan(.borrow, 2, "阿華")])
        let rows = ledger.rows(matching: RecordFilter(searchText: "阿華"))
        XCTAssertEqual(rows.map(\.categoryName), ["借入"])
        XCTAssertEqual(rows.map(\.title), ["借入：阿華"])
    }

    /// 表單讓使用者挑已用過的對象，避免打錯字分成兩個人。
    func testKnownCounterpartiesAreListedOnceMostRecentFirst() {
        var old = loan(.advance, 1, "老王")
        old.date = date.addingTimeInterval(-86400)
        let ledger = Ledger(records: [old, loan(.borrow, 1, "阿華"), loan(.repay, 1, "阿華")])
        XCTAssertEqual(ledger.counterparties, ["阿華", "老王"])
    }

    func testBatchCategoryChangeSkipsLoanRecords() {
        var ledger = Ledger.starter()
        var record = loan(.advance, 1)
        record.accountID = ledger.accounts[0].id
        ledger.save(record)
        XCTAssertEqual(ledger.apply(.category(ledger.categories[0].id), to: [record.id]).count, 0)
        XCTAssertNil(ledger.records[0].categoryID)
    }
}
