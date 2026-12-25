import XCTest
import LedgerCore

final class StockActionTests: XCTestCase {
    private let bank = Account(name: "銀行", kind: .bank, initialBalance: 1_000_000)

    private func date(_ day: Double) -> Date { Date(timeIntervalSinceReferenceDate: day * 86_400) }

    private func decimal(_ text: String) -> Decimal { Decimal(string: text)! }

    private func trade(_ side: TradeSide, _ shares: Decimal, at price: Decimal, fee: Decimal = 0, day: Double) -> StockTrade {
        StockTrade(side: side, symbol: "2330", shares: shares, price: price, fee: fee, date: date(day), accountID: bank.id)
    }

    private func action(_ detail: StockActionDetail, symbol: String = "2330", day: Double) -> StockAction {
        StockAction(symbol: symbol, date: date(day), detail: detail)
    }

    private func cash(_ amount: Decimal, tax: Decimal? = nil, symbol: String = "2330", day: Double) -> StockAction {
        action(.cashDividend(amount: amount, withholdingTax: tax, accountID: bank.id), symbol: symbol, day: day)
    }

    func testACashDividendPaysTheNetAmountIntoTheAccount() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 1000, at: 500, day: 1))
        try book.saveStockAction(cash(5_000, day: 2))
        try book.saveStockAction(cash(1_000, tax: 300, day: 3))

        XCTAssertEqual(book.balance(of: bank.id), 505_700)
        let holding = try XCTUnwrap(book.holdings().first)
        XCTAssertEqual(holding.dividendIncome, 5_700)
        XCTAssertEqual(holding.shares, 1000)
        XCTAssertEqual(holding.cost, 500_000)
        XCTAssertEqual(holding.realizedProfit, 0)
        XCTAssertEqual(book.netWorth, 1_005_700)
    }

    private func newStore() -> LedgerStore {
        LedgerStore(url: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    }

    func testDividendsAreSavedAndDeletedOnesLeaveATombstone() throws {
        let store = newStore()
        var book = Ledger(accounts: [bank])
        let dividend = cash(5_000, tax: decimal("105.5"), day: 2)
        try book.saveTrade(trade(.buy, 1000, at: 500, day: 1))
        try book.saveStockAction(dividend)
        try store.save(book)
        XCTAssertEqual(try store.load(), book)

        try book.removeStockAction(dividend.id)
        try store.save(book)
        XCTAssertEqual(try store.load(), book)
        XCTAssertEqual(try store.items().filter(\.isDeleted).map(\.id), [.init(.stockAction, dividend.id)])
    }

    /// 舊版 App 不認得股利項目，要看到「版本較新」而不是「檔案損壞」。
    func testFilesWithStockActionsNeedFormatVersion4OrLater() throws {
        let store = newStore()
        try store.save(Ledger())
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: store.url)) as? [String: Any]
        XCTAssertGreaterThanOrEqual(json?["version"] as? Int ?? 0, 4)
    }

    func testAnAccountThatReceivedADividendCannotBeDeleted() throws {
        var book = Ledger(accounts: [bank, Account(name: "股利戶", kind: .bank)])
        let dividends = book.accounts[1]
        try book.saveTrade(trade(.buy, 1000, at: 500, day: 1))
        let dividend = action(.cashDividend(amount: 100, withholdingTax: nil, accountID: dividends.id), day: 2)
        try book.saveStockAction(dividend)
        XCTAssertFalse(book.removeAccount(dividends.id))
        try book.removeStockAction(dividend.id)
        XCTAssertTrue(book.removeAccount(dividends.id))
    }

    func testAStockDividendAddsSharesAndLowersTheAverageCost() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 1000, at: 110, day: 1))
        try book.saveStockAction(action(.stockDividend(shares: 100), day: 2))

        let holding = try XCTUnwrap(book.holdings().first)
        XCTAssertEqual(holding.shares, 1100)
        XCTAssertEqual(holding.cost, 110_000)
        XCTAssertEqual(holding.averageCost, 100)
        XCTAssertEqual(holding.dividendIncome, 0)
        XCTAssertEqual(book.balance(of: bank.id), 890_000)
    }

    /// 配到的股票可以賣，損益以攤低後的平均成本計。
    func testSharesFromAStockDividendCanBeSoldAtTheNewAverage() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 1000, at: 110, day: 1))
        try book.saveStockAction(action(.stockDividend(shares: 100), day: 3))
        // 配股之後才補登，仍依日期排在配股後面。
        let sale = trade(.sell, 1100, at: 105, day: 4)
        try book.saveTrade(sale)

        XCTAssertEqual(book.realizedProfit(of: sale.id), 5_500)
    }

    func testASplitMultipliesSharesAndKeepsTheTotalCost() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 100, at: 200, day: 1))
        try book.saveStockAction(action(.split(from: 1, to: 4), day: 2))

        let holding = try XCTUnwrap(book.holdings().first)
        XCTAssertEqual(holding.shares, 400)
        XCTAssertEqual(holding.cost, 20_000)
        XCTAssertEqual(holding.averageCost, 50)
        XCTAssertEqual(holding.realizedProfit, 0)
    }

    /// 反分割（併股）不足一股的部分捨去，成本不變。
    func testAReverseSplitDropsTheFractionOfAShare() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 1005, at: 10, day: 1))
        try book.saveStockAction(action(.split(from: 10, to: 1), day: 2))

        let holding = try XCTUnwrap(book.holdings().first)
        XCTAssertEqual(holding.shares, 100)
        XCTAssertEqual(holding.cost, 10_050)
    }

    /// 除權或分割當天的買賣已是新股數，不管當天幾點輸入。
    func testAnActionComesBeforeTradesAtTheSameTime() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 100, at: 200, day: 1))
        try book.saveTrade(trade(.buy, 100, at: 50, day: 2))
        try book.saveStockAction(action(.split(from: 1, to: 4), day: 2))

        XCTAssertEqual(book.holdings().map(\.shares), [500])
    }

    private func assertRefused(_ expected: TradeError, _ change: @autoclosure () throws -> Void,
                               file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertThrowsError(try change(), file: file, line: line) {
            XCTAssertEqual($0 as? TradeError, expected, file: file, line: line)
        }
    }

    func testSymbolsAreNormalisedAndBadActionInputIsRefused() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 100, at: 10, day: 1))
        try book.saveStockAction(cash(10, symbol: " 2330 ", day: 2))
        XCTAssertEqual(book.holdings().map(\.dividendIncome), [10])
        let before = book

        for bad in [cash(0, day: 3), cash(10, tax: -1, day: 3), cash(10, tax: 11, day: 3), cash(10, symbol: " ", day: 3),
                    action(.stockDividend(shares: 0), day: 3), action(.stockDividend(shares: decimal("1.5")), day: 3),
                    action(.split(from: 0, to: 4), day: 3), action(.split(from: 1, to: 0), day: 3),
                    action(.split(from: 2, to: 2), day: 3), action(.split(from: 1, to: decimal("2.5")), day: 3)] {
            assertRefused(.invalidAction, try book.saveStockAction(bad))
        }
        XCTAssertEqual(book, before)
    }

    func testAnActionOnSharesNeverHeldIsRefused() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 100, at: 10, day: 2))

        assertRefused(.notHeld, try book.saveStockAction(cash(10, symbol: "0050", day: 3)))
        assertRefused(.notHeld, try book.saveStockAction(cash(10, day: 1)))
        assertRefused(.notHeld, try book.saveStockAction(action(.stockDividend(shares: 10), day: 1)))
        assertRefused(.notHeld, try book.saveStockAction(action(.split(from: 1, to: 2), day: 2)))
        // 併到不足一股。
        assertRefused(.notHeld, try book.saveStockAction(action(.split(from: 1000, to: 1), day: 3)))

        // 股利常在賣掉之後才入帳。
        try book.saveTrade(trade(.sell, 100, at: 10, day: 3))
        try book.saveStockAction(cash(10, day: 4))
        assertRefused(.notHeld, try book.saveStockAction(action(.stockDividend(shares: 10), day: 4)))
    }

    func testAnEditedActionReplacesTheOldOne() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 100, at: 10, day: 1))
        var split = action(.split(from: 1, to: 4), day: 2)
        try book.saveStockAction(split)
        split.detail = .split(from: 1, to: 2)
        try book.saveStockAction(split)

        XCTAssertEqual(book.holdings().map(\.shares), [200])
    }

    func testAChangeThatLeavesASaleShortIsRefused() throws {
        var book = Ledger(accounts: [bank])
        let purchase = trade(.buy, 100, at: 10, day: 1)
        var split = action(.split(from: 1, to: 4), day: 2)
        try book.saveTrade(purchase)
        try book.saveStockAction(split)
        try book.saveTrade(trade(.sell, 400, at: 3, day: 3))
        let before = book

        assertRefused(.insufficientShares, try book.removeStockAction(split.id))
        split.detail = .split(from: 1, to: 2)
        assertRefused(.insufficientShares, try book.saveStockAction(split))
        // 反分割插在賣出之前。
        assertRefused(.insufficientShares, try book.saveStockAction(action(.split(from: 2, to: 1), day: 2.5)))
        XCTAssertEqual(book, before)
    }
}
