import XCTest
@testable import LedgerCore

final class CSVExportTests: XCTestCase {
    private let taipei: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Taipei")!
        return calendar
    }()

    private func moment(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 12, _ minute: Int = 0) -> Date {
        taipei.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
    }

    /// 某一段的資料列（不含段名與標題列）。段落之間以空行分隔。
    private func rows(_ section: String, of ledger: Ledger) -> [String] {
        let blocks = ledger.csv(calendar: taipei).dropFirst().components(separatedBy: "\r\n\r\n")
        let block = blocks.first { $0.hasPrefix(section + "\r\n") } ?? ""
        return block.components(separatedBy: "\r\n").dropFirst(2).filter { !$0.isEmpty }
    }

    func testReconciliationTicksSayWhichAccountAndEntryWereChecked() {
        let bank = Account(name: "銀行", kind: .bank)
        var rent = Record(kind: .expense, amount: 12000, date: moment(2026, 3, 1), accountID: bank.id)
        rent.name = "房租"
        var ledger = Ledger(accounts: [bank], records: [rent])
        ledger.setReconciled(true, entry: rent.id, account: bank.id)
        // 打勾後刪掉的紀錄不再列出。
        ledger.setReconciled(true, entry: UUID(), account: bank.id)

        XCTAssertEqual(rows("對帳勾選", of: ledger), ["銀行,2026-03-01 12:00,房租,-12000,TWD"])
    }

    func testRecordsCarryTheNamesOfTheirAccountCategoryAndProject() {
        let cash = Account(name: "現金", kind: .cash), bank = Account(name: "銀行", kind: .bank)
        let food = Category(kind: .expense, name: "飲食", symbol: "fork.knife", color: 0)
        let trip = Project(name: "旅行")
        var lunch = Record(kind: .expense, amount: Decimal(string: "120.5")!, date: moment(2026, 3, 5, 8, 7), accountID: cash.id, categoryID: food.id)
        lunch.subcategory = "午餐"
        lunch.projectID = trip.id
        lunch.name = "便當"
        lunch.merchant = "巷口"
        let move = Record(kind: .transfer, amount: 1000, date: moment(2026, 3, 1), accountID: bank.id, toAccountID: cash.id)
        let ledger = Ledger(accounts: [cash, bank], categories: [food], projects: [trip], records: [lunch, move])

        XCTAssertEqual(rows("紀錄", of: ledger), [
            "2026-03-01 12:00,轉帳,1000,銀行,現金,,,,,,,,,TWD,,",
            "2026-03-05 08:07,支出,120.5,現金,,飲食,午餐,旅行,便當,巷口,,,,TWD,,",
        ])
    }

    func testCommasQuotesNewlinesAndChineseAreEscaped() {
        let cash = Account(name: "現金,零用", kind: .cash)
        var record = Record(kind: .expense, amount: 1, date: moment(2026, 1, 1), accountID: cash.id)
        record.name = "他說\"好\""
        record.merchant = "第一行\n第二行"
        record.note = "甲\r\n乙"
        let ledger = Ledger(accounts: [cash], records: [record])

        let csv = ledger.csv(calendar: taipei)
        XCTAssertTrue(csv.contains("2026-01-01 12:00,支出,1,\"現金,零用\",,,,,\"他說\"\"好\"\"\",\"第一行\n第二行\",\"甲\r\n乙\",,,TWD,,\r\n"), csv)
    }

    func testTheFileIsUTF8WithAByteOrderMarkSoExcelReadsChinese() {
        XCTAssertEqual(Array(Data(Ledger().csv().utf8).prefix(3)), [0xEF, 0xBB, 0xBF])
    }

    func testAccountsCategoriesProjectsAndTemplatesAreListedEvenWhenNoRecordUsesThem() {
        let card = Account(name: "信用卡", kind: .creditCard, initialBalance: -500, statementDay: 5, dueDay: 20)
        let food = Category(kind: .expense, name: "飲食", symbol: "fork.knife", color: 0x0D9CDB, subcategories: ["早餐", "午餐"])
        let trip = Project(name: "旅行", monthlyBudget: 3000)
        var coffee = Record(kind: .expense, amount: 65, date: .now, accountID: card.id, categoryID: food.id)
        coffee.name = "拿鐵"
        let ledger = Ledger(accounts: [card], categories: [food], projects: [trip], templates: [Template(title: "咖啡", record: coffee)])

        XCTAssertEqual(rows("帳戶", of: ledger), ["信用卡,信用卡,-500,5,20,TWD,,"])
        XCTAssertEqual(rows("類別", of: ledger), ["支出,飲食,早餐、午餐,fork.knife,#0D9CDB"])
        XCTAssertEqual(rows("專案", of: ledger), ["旅行,3000"])
        XCTAssertEqual(rows("範本", of: ledger), ["咖啡,支出,65,信用卡,,飲食,,,拿鐵,,,,TWD,,"])
    }

    func testStockTradesDividendsAndSplitsAreExported() {
        let bank = Account(name: "交割戶", kind: .bank)
        var buy = StockTrade(side: .buy, symbol: "2330", shares: 1000, price: Decimal(string: "580.5")!, fee: 20, date: moment(2026, 1, 5, 9, 30), accountID: bank.id)
        buy.name = "台積電"
        let sell = StockTrade(side: .sell, symbol: "2330", shares: 100, price: 600, fee: 20, tax: 180, date: moment(2026, 2, 1), accountID: bank.id)
        let actions = [
            StockAction(symbol: "2330", date: moment(2026, 5, 1), detail: .split(from: 1, to: 2)),
            StockAction(symbol: "2330", date: moment(2026, 3, 1), detail: .cashDividend(amount: 4500, withholdingTax: 95, accountID: bank.id)),
            StockAction(symbol: "2330", date: moment(2026, 4, 1), detail: .stockDividend(shares: 30)),
        ]
        let ledger = Ledger(accounts: [bank], trades: [sell, buy], stockActions: actions)

        XCTAssertEqual(rows("股票買賣", of: ledger), [
            "2026-01-05 09:30,買入,台股,TWD,2330,台積電,1000,580.5,20,0,交割戶",
            "2026-02-01 12:00,賣出,台股,TWD,2330,,100,600,20,180,交割戶",
        ])
        XCTAssertEqual(rows("股利與分割", of: ledger), [
            "2026-03-01 12:00,現金股利,台股,TWD,2330,4500,95,交割戶,,,",
            "2026-04-01 12:00,股票股利,台股,TWD,2330,,,,30,,",
            "2026-05-01 12:00,分割,台股,TWD,2330,,,,,1,2",
        ])
    }

    func testSchedulesAreExportedWithTheirRuleAndPostedRecordsAreMarked() {
        let bank = Account(name: "銀行", kind: .bank)
        var rent = Record(kind: .expense, amount: 12000, date: .now, accountID: bank.id)
        rent.name = "房租"
        var schedule = Schedule(record: rent, frequency: .monthly, interval: 2, start: Day(2026, 1, 31))
        schedule.end = Day(2027, 1, 31)
        schedule.pauses = [.init(from: Day(2026, 2, 1), to: Day(2026, 3, 1)), .init(from: Day(2026, 4, 1))]
        schedule.settledThrough = Day(2026, 1, 31)
        var posted = rent
        posted.date = moment(2026, 1, 31)
        posted.scheduleID = schedule.id
        let ledger = Ledger(accounts: [bank], records: [posted], schedules: [schedule])

        XCTAssertEqual(rows("排程", of: ledger), [
            "支出,12000,銀行,,,,,房租,,,,每月,2,2026-01-31,2027-01-31,2026-02-01~2026-03-01、2026-04-01~,2026-01-31,,,,,TWD,,",
        ])
        XCTAssertEqual(rows("紀錄", of: ledger), ["2026-01-31 12:00,支出,12000,銀行,,,,,房租,,,,是,TWD,,"])
    }

    func testAnInstallmentKeepsItsPeriodsFeeAndEarlySettlement() {
        let card = Account(name: "信用卡", kind: .creditCard)
        let purchase = Record(kind: .expense, amount: 30000, date: .now, accountID: card.id)
        var schedule = Schedule(record: purchase, frequency: .monthly, start: Day(2026, 1, 10))
        schedule.installment = Installment(periods: 12, fee: 360)
        var settled = schedule
        settled.installment?.settlement = .init(day: Day(2026, 4, 2), amount: 22000)

        XCTAssertEqual(rows("排程", of: Ledger(accounts: [card], schedules: [schedule, settled])), [
            "支出,30000,信用卡,,,,,,,,,每月,1,2026-01-10,,,,12,360,,,TWD,,",
            "支出,30000,信用卡,,,,,,,,,每月,1,2026-01-10,,,,12,360,2026-04-02,22000,TWD,,",
        ])
    }

    func testAdvancesAndSettlementsSayWhatTheyAreAndWithWhom() {
        let cash = Account(name: "現金", kind: .cash)
        let lent = Record(loan: Loan(action: .advance, counterparty: "小明"), amount: 500, date: moment(2026, 1, 1), accountID: cash.id)
        let back = Record(loan: Loan(action: .collect, counterparty: "=小明"), amount: 200, date: moment(2026, 1, 2), accountID: cash.id)

        XCTAssertEqual(rows("紀錄", of: Ledger(accounts: [cash], records: [lent, back])), [
            "2026-01-01 12:00,代墊,500,現金,,,,,,,,小明,,TWD,,",
            "2026-01-02 12:00,收回,200,現金,,,,,,,,'=小明,,TWD,,",
        ])
    }

    /// 試算表會把這些開頭的儲存格當公式執行。前面加單引號讓它保持文字。
    func testTextThatASpreadsheetWouldRunAsAFormulaIsNeutralised() {
        let dangerous = ["=1+1", "+886", "-5", "@SUM(A1)", "\tx", "\rx", "\nx", "＝1", "＋1", "－1", "＠a", "'quoted"]
        let projects = dangerous.map { Project(name: $0, monthlyBudget: -1) }

        XCTAssertEqual(rows("專案", of: Ledger(projects: projects)), [
            "'=1+1,-1", "'+886,-1", "'-5,-1", "'@SUM(A1),-1", "'\tx,-1", "\"'\rx\",-1", "\"'\nx\",-1",
            "'＝1,-1", "'＋1,-1", "'－1,-1", "'＠a,-1", "''quoted,-1",
        ])
    }

    func testEveryTextFieldIsGuardedAndNumbersStayNumbers() {
        let account = Account(name: "=A", kind: .bank, initialBalance: -500)
        var record = Record(kind: .expense, amount: 1, date: moment(2026, 1, 1), accountID: account.id)
        record.name = "=HYPERLINK(\"x\",\"y\")"
        record.merchant = "@m"
        record.note = "-n"
        let ledger = Ledger(accounts: [account], records: [record])

        XCTAssertEqual(rows("紀錄", of: ledger), [
            "2026-01-01 12:00,支出,1,'=A,,,,,\"'=HYPERLINK(\"\"x\"\",\"\"y\"\")\",'@m,'-n,,,TWD,,",
        ])
        XCTAssertEqual(rows("帳戶", of: ledger), ["'=A,銀行,-500,,,TWD,,"])
    }

    func testTheFileNameCarriesTheGregorianDate() {
        XCTAssertEqual(Ledger.exportFileName(on: moment(2026, 3, 5), calendar: taipei), "Finwell-匯出-2026-03-05.csv")
    }

    func testForeignCurrencyRateAndReceivedAmountAreBackedUp() {
        let bank = Account(name: "銀行", kind: .bank)
        let usd = Account(name: "美元戶", kind: .bank, initialBalance: 100, currencyCode: "USD",
                          openingRate: Decimal(string: "31.5")!, openingRateDate: moment(2026, 1, 1))
        var spent = Record(kind: .expense, amount: 10, date: moment(2026, 3, 1), accountID: usd.id)
        spent.currency = "USD"
        spent.rate = 32
        var exchange = Record(kind: .transfer, amount: 3300, date: moment(2026, 3, 2), accountID: bank.id, toAccountID: usd.id)
        exchange.toAmount = 100
        let ledger = Ledger(accounts: [bank, usd], records: [spent, exchange])

        XCTAssertEqual(rows("紀錄", of: ledger), [
            "2026-03-01 12:00,支出,10,美元戶,,,,,,,,,,USD,32,",
            "2026-03-02 12:00,轉帳,3300,銀行,美元戶,,,,,,,,,TWD,,100",
        ])
        XCTAssertEqual(rows("帳戶", of: ledger), ["銀行,銀行,0,,,TWD,,", "美元戶,銀行,100,,,USD,31.5,2026-01-01"])
    }
}

