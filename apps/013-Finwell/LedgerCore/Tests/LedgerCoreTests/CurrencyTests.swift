import XCTest
import LedgerCore

final class CurrencyTests: XCTestCase {
    private let date = Date(timeIntervalSinceReferenceDate: 500)
    private let twd = Account(name: "銀行", kind: .bank, initialBalance: 10000)
    private let usd = Account(name: "美元戶", kind: .bank, initialBalance: 100, currencyCode: "USD")

    private func ledger() -> Ledger { Ledger(accounts: [twd, usd]) }

    func testAccountsWithoutACurrencyAreTaiwanDollars() {
        XCTAssertEqual(twd.currency, "TWD")
        XCTAssertEqual(usd.currency, "USD")
        XCTAssertNil(Account(name: "現金", kind: .cash, currencyCode: "TWD").currencyCode)
    }

    func testACrossCurrencyTransferMovesEachSideInItsOwnCurrency() throws {
        var ledger = ledger()
        var draft = Record(kind: .transfer, amount: 0, date: date, accountID: twd.id, toAccountID: usd.id)
        XCTAssertThrowsError(try ledger.validated(draft, amount: 3250)) {
            XCTAssertEqual($0 as? RecordProblem, .toAmount)
        }
        draft.toAmount = 100
        ledger.save(try ledger.validated(draft, amount: 3250))

        XCTAssertEqual(ledger.balance(of: twd.id), 6750)
        XCTAssertEqual(ledger.balance(of: usd.id), 200)
        XCTAssertEqual(ledger.totals(inMonthOf: date), Totals())
    }

    private let project = Project(name: "旅行", monthlyBudget: 31000)

    private func expense(_ amount: Decimal, on account: Account, rate: Decimal? = nil) -> Record {
        var record = Record(kind: .expense, amount: amount, date: date, accountID: account.id)
        record.rate = rate
        record.projectID = project.id
        return record
    }

    func testForeignSpendingCountsInTaiwanDollarsAtTheRateOfTheDay() throws {
        var ledger = ledger()
        ledger.projects = [project]
        XCTAssertThrowsError(try ledger.validated(expense(10, on: usd), amount: 10)) {
            XCTAssertEqual($0 as? RecordProblem, .rate)
        }
        ledger.save(try ledger.validated(expense(10, on: usd, rate: 32), amount: 10))
        ledger.save(try ledger.validated(expense(80, on: twd), amount: 80))

        XCTAssertEqual(ledger.balance(of: usd.id), 90)
        XCTAssertEqual(ledger.totals(inMonthOf: date).expense, 400)
        XCTAssertEqual(ledger.breakdown(.expense, inMonthOf: date).map(\.total), [400])
        XCTAssertEqual(ledger.spending(inProject: project.id, monthOf: date), 400)
        let calendar = Calendar.current
        let days = calendar.range(of: .day, in: .month, for: date)!.count - calendar.component(.day, from: date) + 1
        XCTAssertEqual(ledger.allowance(for: project, on: date), Decimal(31000 / days - 400))
    }

    func testARecordWithoutARateIsLeftOutOfTotalsAndReported() {
        var ledger = ledger()
        var record = expense(10, on: usd)
        record.currency = "USD"
        ledger.save(record)
        ledger.save(expense(80, on: twd))

        XCTAssertEqual(ledger.totals(inMonthOf: date).expense, 80)
        XCTAssertEqual(ledger.totals(inMonthOf: date).unconverted, 1)
        XCTAssertEqual(ledger.breakdown(.expense, inMonthOf: date).map(\.total), [80])
    }

    private func day(_ offset: Double) -> Date { date.addingTimeInterval(offset * 86400) }

    func testNetWorthValuesForeignBalancesAtTheLatestKnownRateAndSaysWhen() throws {
        let account = Account(name: "美元戶", kind: .bank, initialBalance: 100, currencyCode: "USD", openingRate: 30, openingRateDate: day(0))
        var ledger = Ledger(accounts: [twd, account])
        XCTAssertEqual(ledger.netWorthSummary(),
                       NetWorth(total: 13000, rates: [ExchangeRate(currency: "USD", rate: 30, date: day(0))], missing: []))

        // 換匯的成交匯率比開戶時新。
        var transfer = Record(kind: .transfer, amount: 3200, date: day(1), accountID: twd.id, toAccountID: account.id)
        transfer.toAmount = 100
        ledger.save(try ledger.validated(transfer, amount: 3200))
        XCTAssertEqual(ledger.netWorthSummary().total, 6800 + 200 * 32)
        XCTAssertEqual(ledger.netWorthSummary().rates.first?.date, day(1))

        // 手動更新的匯率又更新。
        let quote = ExchangeRate(currency: "USD", rate: 33, date: day(2))
        XCTAssertEqual(ledger.netWorthSummary(quotes: [quote]), NetWorth(total: 6800 + 200 * 33, rates: [quote], missing: []))

        // 記舊帳時帶入的是那天以前的匯率。
        XCTAssertEqual(ledger.latestRate(of: "USD", quotes: [quote], on: day(0))?.rate, 30)
    }

    func testACurrencyWithNoRateIsLeftOutOfNetWorthAndReported() {
        let ledger = ledger()
        XCTAssertEqual(ledger.netWorthSummary(), NetWorth(total: 10000, rates: [], missing: ["USD"]))
        XCTAssertEqual(ledger.netWorth, 10000)
    }

    private func loan(_ action: LoanAction, _ amount: Decimal, on account: Account, rate: Decimal? = nil) -> Record {
        var record = Record(loan: Loan(action: action, counterparty: "小明"), amount: amount, date: date, accountID: account.id)
        record.rate = rate
        return record
    }

    func testLoansStayInTheCurrencyTheyWereMadeIn() throws {
        var ledger = ledger()
        ledger.save(try ledger.validated(loan(.advance, 50, on: usd, rate: 30), amount: 50))
        ledger.save(try ledger.validated(loan(.advance, 500, on: twd), amount: 500))

        XCTAssertEqual(ledger.outstandingLoans(), [
            CounterpartyBalance(counterparty: "小明", receivable: 500, payable: 0),
            CounterpartyBalance(counterparty: "小明", currency: "USD", receivable: 50, payable: 0),
        ])
        XCTAssertEqual(ledger.outstanding(.collect, with: "小明", currency: "USD"), 50)
        // 台幣只能收回台幣的部分。
        XCTAssertThrowsError(try ledger.validated(loan(.collect, 600, on: twd), amount: 600)) {
            XCTAssertEqual($0 as? RecordProblem, .exceedsOutstanding(500))
        }
        // 匯率變了，收回同樣的美元就是結清。
        ledger.save(try ledger.validated(loan(.collect, 50, on: usd, rate: 33), amount: 50))
        XCTAssertEqual(ledger.outstandingLoans(), [CounterpartyBalance(counterparty: "小明", receivable: 500, payable: 0)])
    }

    func testNetLoansAndNetWorthConvertForeignReceivables() throws {
        var ledger = ledger()
        ledger.save(try ledger.validated(loan(.advance, 50, on: usd, rate: 30), amount: 50))
        ledger.save(try ledger.validated(loan(.borrow, 200, on: twd), amount: 200))

        XCTAssertEqual(ledger.netLoans().total, 1300)
        XCTAssertEqual(ledger.netWorth, 10200 + 50 * 30 + 1300)
    }

    func testTaiwanStocksAndTheirDividendsOnlyUseTaiwanDollarAccounts() throws {
        var ledger = ledger()
        XCTAssertThrowsError(try ledger.saveTrade(StockTrade(side: .buy, symbol: "2330", shares: 1, price: 100, date: date, accountID: usd.id))) {
            XCTAssertEqual($0 as? TradeError, .currencyMismatch)
        }
        try ledger.saveTrade(StockTrade(side: .buy, symbol: "2330", shares: 1, price: 100, date: date, accountID: twd.id))
        XCTAssertThrowsError(try ledger.saveStockAction(StockAction(symbol: "2330", date: day(1),
                detail: .cashDividend(amount: 5, withholdingTax: nil, accountID: usd.id)))) {
            XCTAssertEqual($0 as? TradeError, .currencyMismatch)
        }
    }

    func testBatchAccountChangesNeverRelabelAnAmountAsAnotherCurrency() {
        var ledger = ledger()
        let spent = expense(80, on: twd)
        ledger.save(spent)
        XCTAssertEqual(ledger.apply(.account(usd.id), to: [spent.id]).count, 0)
        XCTAssertEqual(ledger.records.first?.accountID, twd.id)
    }

    func testRecentAmountsAreOfferedPerCurrency() throws {
        var ledger = ledger()
        ledger.save(try ledger.validated(expense(10, on: usd, rate: 32), amount: 10))
        ledger.save(try ledger.validated(expense(80, on: twd), amount: 80))
        XCTAssertEqual(ledger.recentAmounts(.expense, limit: 5), [80])
        XCTAssertEqual(ledger.recentAmounts(.expense, currency: "USD", limit: 5), [10])
    }

    func testScheduledChargesOnAForeignAccountTakeTheRateKnownOnTheirDay() {
        var ledger = ledger()
        var charge = expense(10, on: usd, rate: 30)
        charge.currency = "USD"
        ledger.schedules = [Schedule(record: charge, frequency: .monthly, start: Day(2026, 1, 1))]
        var exchange = expense(1, on: usd, rate: 31)
        exchange.currency = "USD"
        exchange.date = Day(2026, 1, 15).date()
        ledger.save(exchange)

        ledger.postDueRecords(on: Day(2026, 2, 1).date(), deleted: [])

        // 一月那期之前還沒有交易，用最早知道的匯率；二月用一月中的成交匯率。
        let posted = ledger.records.filter { $0.scheduleID != nil }
        XCTAssertEqual(posted.map(\.currency), ["USD", "USD"])
        XCTAssertEqual(posted.map(\.rate), [31, 31])
        XCTAssertEqual(ledger.totals(inMonthOf: Day(2026, 2, 1).date()).expense, 310)
    }

    func testAStartedInstallmentCannotMoveToAnAccountOfAnotherCurrency() {
        var ledger = ledger()
        var schedule = Schedule(record: expense(300, on: twd), frequency: .monthly, start: Day(2026, 1, 1))
        schedule.installment = Installment(periods: 3)
        ledger.saveSchedule(schedule, on: Day(2025, 12, 1).date())
        schedule.record.accountID = usd.id
        ledger.saveSchedule(schedule, on: Day(2026, 1, 2).date())
        XCTAssertEqual(ledger.schedules.first?.record.accountID, twd.id)
    }

    // MARK: - 匯率日期是實際看到或輸入的那天

    private let observed = Day(2026, 1, 10).date()
    private let later = Day(2026, 3, 1).date()

    /// 美元戶只有一筆 1/10 的匯率。
    private func oneOldRate() -> (ledger: Ledger, dollars: Account) {
        let dollars = Account(name: "美元戶", kind: .bank, currencyCode: "USD", openingRate: 30, openingRateDate: observed)
        return (Ledger(accounts: [twd, dollars]), dollars)
    }

    private func charge(on account: Account, at date: Date) -> Record {
        Record(kind: .expense, amount: 10, date: date, accountID: account.id)
    }

    func testAScheduledPostingDoesNotMakeAnOldRateLookFresh() {
        var (ledger, dollars) = oneOldRate()
        ledger.schedules = [Schedule(record: charge(on: dollars, at: observed), frequency: .monthly, start: Day(2026, 3, 1))]
        ledger.postDueRecords(on: later, deleted: [])

        XCTAssertEqual(ledger.records.map(\.rate), [30])
        XCTAssertEqual(ledger.latestRate(of: "USD")?.date, observed)
    }

    func testACopyDoesNotMakeAnOldRateLookFresh() throws {
        var (ledger, dollars) = oneOldRate()
        var original = charge(on: dollars, at: observed)
        original.rate = 30
        ledger.save(try ledger.validated(original, amount: 10))

        ledger.save(try ledger.copy(of: ledger.records[0], on: later))

        XCTAssertEqual(ledger.latestRate(of: "USD")?.date, observed)
    }

    func testASuggestedRateKeepsItsDateAndATypedRateIsDatedByTheRecord() throws {
        var (ledger, dollars) = oneOldRate()
        var input = ExchangeInput()
        let draft = input.applied(to: charge(on: dollars, at: later), amount: 10, in: ledger, quotes: [])
        ledger.save(try ledger.validated(draft, amount: 10))
        XCTAssertEqual(ledger.latestRate(of: "USD")?.date, observed)

        // 改別的欄位再存一次，日期不能變新。
        var edited = ledger.records[0]
        edited.note = "午餐"
        edited = ExchangeInput(editing: ledger.records[0]).applied(to: edited, amount: 10, in: ledger, quotes: [])
        ledger.save(try ledger.validated(edited, amount: 10))
        XCTAssertEqual(ledger.latestRate(of: "USD")?.date, observed)

        input.typedRate = "31"
        let typed = input.applied(to: charge(on: dollars, at: later), amount: 10, in: ledger, quotes: [])
        ledger.save(try ledger.validated(typed, amount: 10))
        XCTAssertEqual(ledger.latestRate(of: "USD"), ExchangeRate(currency: "USD", rate: 31, date: later))
    }

    func testASuggestedReceiptDoesNotMakeAnOldRateLookFresh() throws {
        var (ledger, dollars) = oneOldRate()
        let draft = Record(kind: .transfer, amount: 300, date: later, accountID: twd.id, toAccountID: dollars.id)
        let filled = ExchangeInput().applied(to: draft, amount: 300, in: ledger, quotes: [])
        ledger.save(try ledger.validated(filled, amount: 300))

        XCTAssertEqual(ledger.records[0].toAmount, 10)
        XCTAssertEqual(ledger.latestRate(of: "USD")?.date, observed)

        ledger.save(try ledger.copy(of: ledger.records[0], on: later.addingTimeInterval(86400)))
        XCTAssertEqual(ledger.latestRate(of: "USD")?.date, observed)
    }

    private struct FakeProvider: ExchangeRateProvider {
        let rates: [String: ExchangeRate]
        struct Offline: Error {}
        func rate(for currency: String) async throws -> ExchangeRate {
            guard let rate = rates[currency] else { throw Offline() }
            return rate
        }
    }

    func testRefreshingRatesKeepsTheLastOneAndNamesWhatCouldNotBeFetched() async throws {
        let url = FileManager.default.temporaryDirectory.appending(path: "\(UUID().uuidString)/rates.json")
        let cache = RateCache(url: url)
        XCTAssertEqual(cache.load(), [])
        let old = [ExchangeRate(currency: "JPY", rate: 0.2, date: day(0)), ExchangeRate(currency: "USD", rate: 30, date: day(0))]
        try cache.save(old)

        let fresh = ExchangeRate(currency: "USD", rate: 31, date: day(1))
        let result = await RateCache.refresh(cache.load(), currencies: ["JPY", "USD"], from: FakeProvider(rates: ["USD": fresh]))
        XCTAssertEqual(result.quotes, [old[0], fresh])
        XCTAssertEqual(result.failed, ["JPY"])
    }

    func testCurrencyFieldsSurviveSavingInTheNewFormat() throws {
        let url = FileManager.default.temporaryDirectory.appending(path: "\(UUID().uuidString)/ledger.json")
        let store = LedgerStore(url: url)
        var ledger = Ledger(accounts: [twd, Account(name: "美元戶", kind: .bank, currencyCode: "USD", openingRate: 30, openingRateDate: day(0))])
        var transfer = Record(kind: .transfer, amount: 3200, date: date, accountID: twd.id, toAccountID: ledger.accounts[1].id)
        transfer.toAmount = 100
        ledger.save(try ledger.validated(transfer, amount: 3200))
        try store.save(ledger)

        XCTAssertEqual(try store.load(), ledger)
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        XCTAssertGreaterThanOrEqual(try XCTUnwrap(json?["version"] as? Int), 8)
    }

    func testTheFormIsPrefilledFromTheRatesKnownOnTheRecordsDay() {
        let ledger = ledger()
        let quotes = [ExchangeRate(currency: "USD", rate: 32, date: day(0)), ExchangeRate(currency: "JPY", rate: 0.2, date: day(0))]
        XCTAssertEqual(ledger.suggestedReceipt(3200, from: "TWD", to: "USD", quotes: quotes, on: date), 100)
        XCTAssertEqual(ledger.suggestedReceipt(10, from: "USD", to: "JPY", quotes: quotes, on: date), 1600)
        XCTAssertEqual(ledger.suggestedReceipt(100, from: "TWD", to: "JPY", quotes: quotes, on: date), 500)
        XCTAssertNil(ledger.suggestedReceipt(100, from: "TWD", to: "EUR", quotes: quotes, on: date))

        // 複製舊紀錄或用範本快速記帳時，用現在的匯率。
        var old = expense(10, on: usd, rate: 29)
        old.currency = "USD"
        XCTAssertEqual(ledger.repriced(old, quotes: quotes).rate, 32)
        XCTAssertNil(ledger.repriced(expense(80, on: twd), quotes: quotes).rate)
    }

    func testReportsByAccountCompareForeignSpendingInTaiwanDollars() throws {
        var ledger = ledger()
        ledger.save(try ledger.validated(expense(10, on: usd, rate: 32), amount: 10))
        ledger.save(try ledger.validated(expense(80, on: twd), amount: 80))

        let report = ledger.report(.expense, by: .account, in: .all)
        XCTAssertEqual(report.totals.expense, 400)
        XCTAssertEqual(report.slices.map(\.id), [usd.id, twd.id])
        XCTAssertEqual(report.slices.map(\.total), [320, 80])
    }

    func testReconciliationOfAForeignAccountUsesWhatArrivedThere() throws {
        var ledger = ledger()
        var exchange = Record(kind: .transfer, amount: 3200, date: date, accountID: twd.id, toAccountID: usd.id)
        exchange.toAmount = 100
        ledger.save(try ledger.validated(exchange, amount: 3200))
        ledger.setReconciled(true, entry: exchange.id, account: usd.id)
        let period = Day(2000, 1, 1)...Day(2002, 1, 1)

        let onDollars = ledger.reconciliation(of: usd.id, over: period)
        XCTAssertEqual(onDollars.entries.map(\.amount), [100])
        XCTAssertEqual(onDollars.difference(from: 200), 0)
        XCTAssertEqual(ledger.reconciliation(of: twd.id, over: period).entries.map(\.amount), [-3200])
        // 備份裡的勾選金額要看得出幣別。
        XCTAssertTrue(ledger.csv().contains(",100,USD\r\n"), ledger.csv())
    }
}
