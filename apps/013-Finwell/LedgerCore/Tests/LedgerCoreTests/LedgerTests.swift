import XCTest
@testable import LedgerCore

final class LedgerTests: XCTestCase {
    private var calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Asia/Taipei")!
        return c
    }()

    private func day(_ y: Int, _ m: Int, _ d: Int) -> Date {
        calendar.date(from: DateComponents(year: y, month: m, day: d, hour: 12))!
    }

    private let cash = Account(name: "現金", kind: .cash, initialBalance: 1000)
    private let bank = Account(name: "銀行", kind: .bank, initialBalance: 5000)
    private let card = Account(name: "信用卡", kind: .creditCard, statementDay: 5, dueDay: 20)

    func testBalancesFollowExpenseIncomeAndTransfer() {
        let book = Ledger(accounts: [cash, bank], records: [
            Record(kind: .expense, amount: 120, date: day(2026, 12, 1), accountID: cash.id),
            Record(kind: .income, amount: 300, date: day(2026, 12, 2), accountID: cash.id),
            Record(kind: .transfer, amount: 1000, date: day(2026, 12, 3), accountID: bank.id, toAccountID: cash.id),
        ])
        XCTAssertEqual(book.balance(of: cash.id), 2180)
        XCTAssertEqual(book.balance(of: bank.id), 4000)
        XCTAssertEqual(book.netWorth, 6180)
    }

    func testMonthTotalsExcludeTransfersAndOtherMonths() {
        let book = Ledger(accounts: [cash, bank], records: [
            Record(kind: .expense, amount: 100, date: day(2026, 12, 1), accountID: cash.id),
            Record(kind: .income, amount: 900, date: day(2026, 12, 31), accountID: bank.id),
            Record(kind: .transfer, amount: 50, date: day(2026, 12, 5), accountID: bank.id, toAccountID: cash.id),
            Record(kind: .expense, amount: 999, date: day(2026, 11, 30), accountID: cash.id),
        ])
        let totals = book.totals(inMonthOf: day(2026, 12, 15), calendar: calendar)
        XCTAssertEqual(totals.expense, 100)
        XCTAssertEqual(totals.income, 900)
        XCTAssertEqual(totals.net, 800)
    }

    func testBreakdownRanksCategoriesBySpending() {
        let food = UUID(), transport = UUID()
        let book = Ledger(records: [
            Record(kind: .expense, amount: 30, date: day(2026, 12, 1), accountID: cash.id, categoryID: transport),
            Record(kind: .expense, amount: 50, date: day(2026, 12, 2), accountID: cash.id, categoryID: food),
            Record(kind: .expense, amount: 20, date: day(2026, 12, 3), accountID: cash.id, categoryID: food),
        ])
        let slices = book.breakdown(.expense, inMonthOf: day(2026, 12, 1), calendar: calendar)
        XCTAssertEqual(slices.map(\.categoryID), [food, transport])
        XCTAssertEqual(slices.map(\.total), [70, 30])
        XCTAssertEqual(slices.map(\.share), [0.7, 0.3])
    }

    func testCardCycleRunsFromDayAfterStatementToNextStatement() {
        let cycle = card.billingCycle(containing: day(2026, 12, 22), calendar: calendar)!
        XCTAssertEqual(cycle.start, calendar.startOfDay(for: day(2026, 12, 6)))
        XCTAssertEqual(calendar.dateComponents([.year, .month, .day], from: cycle.statementDate),
                       DateComponents(year: 2027, month: 1, day: 5))
        XCTAssertEqual(calendar.dateComponents([.year, .month, .day], from: cycle.dueDate),
                       DateComponents(year: 2027, month: 1, day: 20))
    }

    func testStatementDay31FallsOnLastDayOfShortMonth() {
        let endOfMonth = Account(name: "卡", kind: .creditCard, statementDay: 31, dueDay: 15)
        let cycle = endOfMonth.billingCycle(containing: day(2027, 2, 10), calendar: calendar)!
        XCTAssertEqual(calendar.component(.day, from: cycle.start), 1)
        XCTAssertEqual(calendar.component(.day, from: cycle.statementDate), 28)
        XCTAssertEqual(calendar.component(.month, from: cycle.dueDate), 3)
    }

    func testCycleSpendingCountsOnlyThatCardInsideTheCycle() {
        let book = Ledger(accounts: [card, cash], records: [
            Record(kind: .expense, amount: 200, date: day(2026, 12, 6), accountID: card.id),
            Record(kind: .expense, amount: 70, date: day(2026, 12, 5), accountID: card.id),
            Record(kind: .expense, amount: 40, date: day(2026, 12, 8), accountID: cash.id),
        ])
        let cycle = card.billingCycle(containing: day(2026, 12, 22), calendar: calendar)!
        XCTAssertEqual(book.spending(on: card.id, in: cycle, calendar: calendar), 200)
    }

    func testDeletingAnAccountInUseIsRefused() {
        var book = Ledger(accounts: [cash, bank], records: [
            Record(kind: .transfer, amount: 1, date: day(2026, 12, 1), accountID: bank.id, toAccountID: cash.id),
        ])
        XCTAssertFalse(book.removeAccount(cash.id))
        book.records = []
        XCTAssertTrue(book.removeAccount(cash.id))
        XCTAssertEqual(book.accounts, [bank])
    }

    func testSavingAnExistingRecordReplacesIt() {
        var record = Record(kind: .expense, amount: 10, date: day(2026, 12, 1), accountID: cash.id)
        var book = Ledger(accounts: [cash])
        book.save(record)
        record.amount = 25
        book.save(record)
        XCTAssertEqual(book.records.map(\.amount), [25])
    }

    func testLedgerSurvivesEncodingRoundTrip() throws {
        let store = LedgerStore(url: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
        XCTAssertNil(try store.load())
        var book = Ledger.starter()
        book.save(Record(kind: .expense, amount: Decimal(string: "12.5")!, date: day(2026, 12, 1), accountID: book.accounts[0].id))
        try store.save(book)
        XCTAssertEqual(try store.load(), book)
    }

    func testCorruptFileThrowsInsteadOfLookingEmpty() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try Data("not json".utf8).write(to: url)
        XCTAssertThrowsError(try LedgerStore(url: url).load())
    }

    func testRecentAmountsAreNewestFirstWithoutRepeats() {
        let book = Ledger(records: [
            Record(kind: .expense, amount: 50, date: day(2026, 12, 1), accountID: cash.id),
            Record(kind: .expense, amount: 120, date: day(2026, 12, 3), accountID: cash.id),
            Record(kind: .expense, amount: 50, date: day(2026, 12, 4), accountID: cash.id),
            Record(kind: .income, amount: 900, date: day(2026, 12, 5), accountID: cash.id),
        ])
        XCTAssertEqual(book.recentAmounts(.expense, limit: 5), [50, 120])
        XCTAssertEqual(book.recentAmounts(.expense, limit: 1), [50])
    }

    func testTodayAllowanceSpreadsWhatIsLeftOverTheRemainingDays() {
        let project = Project(name: "生活", monthlyBudget: 3100)
        func expense(_ amount: Decimal, _ date: Date) -> Record {
            var record = Record(kind: .expense, amount: amount, date: date, accountID: cash.id)
            record.projectID = project.id
            return record
        }
        // 12/22 起還有 10 天；之前花掉 2100，每天可用 100，今天已花 30
        let book = Ledger(projects: [project], records: [expense(2100, day(2026, 12, 10)), expense(30, day(2026, 12, 22))])
        XCTAssertEqual(book.allowance(for: project, on: day(2026, 12, 22), calendar: calendar), 70)
        XCTAssertNil(book.allowance(for: Project(name: "旅行"), on: day(2026, 12, 22), calendar: calendar))
    }
}

final class LedgerStoreFormatTests: XCTestCase {
    private func file(_ contents: String) throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try Data(contents.utf8).write(to: url)
        return url
    }

    /// 第 1 版的存檔格式（沒有版本號），所有欄位都有值。這段不可改：它守住舊帳本一定讀得回來。
    private let version1 = """
    {"accounts":[
       {"id":"11111111-1111-1111-1111-111111111111","name":"現金","kind":"cash","initialBalance":100},
       {"id":"33333333-3333-3333-3333-333333333333","name":"信用卡","kind":"creditCard","initialBalance":0,"statementDay":5,"dueDay":20}],
     "categories":[{"id":"44444444-4444-4444-4444-444444444444","kind":"expense","name":"飲食","symbol":"fork.knife","color":255,"subcategories":["午餐"]}],
     "projects":[{"id":"55555555-5555-5555-5555-555555555555","name":"生活開銷","monthlyBudget":20000}],
     "templates":[{"id":"66666666-6666-6666-6666-666666666666","title":"午餐","record":
       {"id":"77777777-7777-7777-7777-777777777777","kind":"expense","amount":90,"date":0,
        "accountID":"11111111-1111-1111-1111-111111111111","name":"","merchant":"","note":""}}],
     "records":[
       {"id":"22222222-2222-2222-2222-222222222222","kind":"expense","amount":30,"date":0,
        "accountID":"11111111-1111-1111-1111-111111111111","categoryID":"44444444-4444-4444-4444-444444444444",
        "subcategory":"午餐","projectID":"55555555-5555-5555-5555-555555555555","name":"便當","merchant":"巷口","note":"加蛋"},
       {"id":"88888888-8888-8888-8888-888888888888","kind":"transfer","amount":20,"date":0,
        "accountID":"11111111-1111-1111-1111-111111111111","toAccountID":"33333333-3333-3333-3333-333333333333",
        "name":"","merchant":"","note":""}]}
    """

    func testFileWrittenBeforeVersioningStillLoads() throws {
        let ledger = try XCTUnwrap(try LedgerStore(url: file(version1)).load())
        XCTAssertEqual(ledger.accounts.map { ledger.balance(of: $0.id) }, [50, 20])
        XCTAssertEqual(ledger.accounts[1].statementDay, 5)
        XCTAssertEqual(ledger.accounts[1].dueDay, 20)
        XCTAssertEqual(ledger.categories[0].subcategories, ["午餐"])
        XCTAssertEqual(ledger.projects[0].monthlyBudget, 20000)
        XCTAssertEqual(ledger.templates[0].record.amount, 90)
        let lunch = ledger.records[0]
        XCTAssertEqual(lunch.categoryID, ledger.categories[0].id)
        XCTAssertEqual(lunch.projectID, ledger.projects[0].id)
        XCTAssertEqual([lunch.subcategory, lunch.name, lunch.merchant, lunch.note], ["午餐", "便當", "巷口", "加蛋"])
    }

    private func newStore() -> LedgerStore {
        LedgerStore(url: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    }

    private let cash = Account(name: "現金", kind: .cash, initialBalance: 100)
    private let food = Category(kind: .expense, name: "飲食", symbol: "fork.knife", color: 1)
    private let monday = Date(timeIntervalSinceReferenceDate: 1000)
    private let tuesday = Date(timeIntervalSinceReferenceDate: 2000)

    func testSavedFileRecordsItsFormatVersion() throws {
        let store = newStore()
        try store.save(Ledger())
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: store.url)) as? [String: Any]
        XCTAssertEqual(json?["version"] as? Int, 3)
    }

    func testEachItemIsStoredWithItsIdentifierAndModificationTime() throws {
        let store = newStore()
        XCTAssertEqual(try store.items(), [])
        try store.save(Ledger(accounts: [cash], categories: [food]), at: monday)

        XCTAssertEqual(try store.items(), [
            LedgerItem(id: .init(.account, cash.id), modifiedAt: monday, value: .account(cash)),
            LedgerItem(id: .init(.category, food.id), modifiedAt: monday, value: .category(food)),
        ])
    }

    /// 目前 App 寫出的第 1 版檔案帶有 `"version":1`，更早的沒有這個欄位。
    func testVersion1FilesConvertToVersion2KeepingEveryField() throws {
        let stamped = version1.replacingOccurrences(of: "{\"accounts\"", with: "{\"version\":1,\"accounts\"")
        for contents in [version1, stamped] {
            let store = LedgerStore(url: try file(contents))
            let written = try XCTUnwrap(FileManager.default.attributesOfItem(atPath: store.url.path)[.modificationDate] as? Date)
            // 期望值直接用第 1 版的解碼結果（欄位由上一個測試逐項守住）。
            let original = try JSONDecoder().decode(Ledger.self, from: Data(contents.utf8))

            let converted = try XCTUnwrap(try store.load())
            XCTAssertEqual(converted, original)
            XCTAssertEqual(try store.items().map(\.modifiedAt), Array(repeating: written, count: 7))

            try store.save(converted, at: written.addingTimeInterval(60))
            XCTAssertEqual(try store.load(), original)
        }
    }

    func testVersion2FilesStillLoad() throws {
        let saved = #"{"version":2,"items":[{"kind":"account","id":"11111111-1111-1111-1111-111111111111","modifiedAt":0,"value":{"id":"11111111-1111-1111-1111-111111111111","name":"現金","kind":"cash","initialBalance":50}}]}"#
        let ledger = try XCTUnwrap(try LedgerStore(url: file(saved)).load())
        XCTAssertEqual(ledger.accounts.map(\.name), ["現金"])
        XCTAssertEqual(ledger.schedules, [])
    }

    func testFileFromANewerVersionIsRefused() throws {
        let newer = version1.replacingOccurrences(of: "{\"accounts\"", with: "{\"version\":4,\"accounts\"")
        XCTAssertThrowsError(try LedgerStore(url: file(newer)).load()) {
            XCTAssertEqual(($0 as? LedgerStore.NewerFormatError)?.version, 4)
        }
    }

    func testOnlyNewOrChangedItemsGetANewModificationTime() throws {
        let store = newStore()
        try store.save(Ledger(accounts: [cash]), at: monday)
        var renamed = cash
        renamed.name = "皮夾"
        try store.save(Ledger(accounts: [cash], categories: [food]), at: tuesday)
        XCTAssertEqual(try store.items().map(\.modifiedAt), [monday, tuesday])

        try store.save(Ledger(accounts: [renamed], categories: [food]), at: monday.addingTimeInterval(5000))
        XCTAssertEqual(try store.items().map(\.modifiedAt), [monday.addingTimeInterval(5000), tuesday])
    }

    func testDeletingAnItemLeavesATombstone() throws {
        let store = newStore()
        var book = Ledger(accounts: [cash], categories: [food])
        let record = Record(kind: .expense, amount: 30, date: monday, accountID: cash.id)
        book.save(record)
        try store.save(book, at: monday)

        book.removeRecord(record.id)
        try store.save(book, at: tuesday)

        let tombstone = LedgerItem(id: .init(.record, record.id), modifiedAt: tuesday, value: nil)
        XCTAssertEqual(try store.items().filter(\.isDeleted), [tombstone])
        XCTAssertEqual(try store.load(), book)

        // 之後的存檔保留刪除標記和它原本的刪除時間。
        try store.save(book, at: tuesday.addingTimeInterval(100))
        XCTAssertEqual(try store.items().filter(\.isDeleted), [tombstone])
    }

    func testRestoringADeletedItemReplacesItsTombstone() throws {
        let store = newStore()
        try store.save(Ledger(accounts: [cash]), at: monday)
        try store.save(Ledger(), at: monday.addingTimeInterval(1))
        try store.save(Ledger(accounts: [cash]), at: tuesday)
        XCTAssertEqual(try store.items(), [LedgerItem(id: .init(.account, cash.id), modifiedAt: tuesday, value: .account(cash))])
    }

    func testAnItemWithoutContentsThatIsNotATombstoneIsRefused() throws {
        let damaged = #"{"version":2,"items":[{"kind":"account","id":"11111111-1111-1111-1111-111111111111","modifiedAt":0}]}"#
        XCTAssertThrowsError(try LedgerStore(url: file(damaged)).load())
    }

    func testSavingNeverOverwritesAFileItCannotRead() throws {
        for contents in ["{\"version\":999}", "not json"] {
            let store = LedgerStore(url: try file(contents))
            XCTAssertThrowsError(try store.save(.starter()))
            XCTAssertEqual(try Data(contentsOf: store.url), Data(contents.utf8))
        }
    }
}
