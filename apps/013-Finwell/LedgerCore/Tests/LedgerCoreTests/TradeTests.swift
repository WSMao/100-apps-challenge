import XCTest
import LedgerCore

final class TradeTests: XCTestCase {
    private let bank = Account(name: "銀行", kind: .bank, initialBalance: 1_000_000)

    private func trade(_ side: TradeSide, _ shares: Decimal, at price: Decimal, fee: Decimal = 0, tax: Decimal = 0,
                       symbol: String = "2330", day: Double) -> StockTrade {
        StockTrade(side: side, symbol: symbol, shares: shares, price: price, fee: fee, tax: tax,
                   date: Date(timeIntervalSinceReferenceDate: day * 86_400), accountID: bank.id)
    }

    private func decimal(_ text: String) -> Decimal { Decimal(string: text)! }

    func testBuyingPaysFromTheAccountAndCapitalisesFeeAndTax() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 1000, at: 500, fee: 712, tax: 8, day: 1))

        XCTAssertEqual(book.balance(of: bank.id), 499_280)
        let holding = try XCTUnwrap(book.holdings().first)
        XCTAssertEqual(holding.symbol, "2330")
        XCTAssertEqual(holding.market, .taiwan)
        XCTAssertEqual(holding.shares, 1000)
        XCTAssertEqual(holding.cost, 500_720)
        XCTAssertEqual(holding.averageCost, decimal("500.72"))
        XCTAssertEqual(holding.realizedProfit, 0)
    }

    func testAPartialSellRealizesProfitAgainstTheAverageCost() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 1000, at: 100, day: 1))
        try book.saveTrade(trade(.buy, 1000, at: 120, fee: 200, day: 2))
        let sale = trade(.sell, 500, at: 130, fee: 100, tax: 195, day: 3)
        try book.saveTrade(sale)

        let holding = try XCTUnwrap(book.holdings().first)
        XCTAssertEqual(holding.shares, 1500)
        XCTAssertEqual(holding.cost, 165_150)
        XCTAssertEqual(holding.averageCost, decimal("110.1"))
        XCTAssertEqual(holding.realizedProfit, 9_655)
        XCTAssertEqual(book.realizedProfit(of: sale.id), 9_655)
        XCTAssertEqual(book.balance(of: bank.id), 1_000_000 - 220_200 + 64_705)
    }

    func testBuyingAgainAfterSellingEverythingStartsANewAverage() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 3, at: 33, fee: 1, day: 1))
        try book.saveTrade(trade(.sell, 1, at: 40, day: 2))
        try book.saveTrade(trade(.sell, 2, at: 40, day: 3))

        var holding = try XCTUnwrap(book.holdings().first)
        XCTAssertEqual(holding.shares, 0)
        XCTAssertEqual(holding.cost, 0)
        XCTAssertEqual(holding.averageCost, 0)
        XCTAssertEqual(holding.realizedProfit, 20)

        try book.saveTrade(trade(.buy, 10, at: 50, day: 4))
        holding = try XCTUnwrap(book.holdings().first)
        XCTAssertEqual(holding.averageCost, 50)
        XCTAssertEqual(holding.realizedProfit, 20)
    }

    /// 補登較早的買賣時，依成交時間而不是輸入順序計算。
    func testTradesAreReplayedInDateOrder() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 100, at: 10, day: 1))
        try book.saveTrade(trade(.buy, 100, at: 30, day: 3))
        try book.saveTrade(trade(.sell, 100, at: 20, day: 2))

        let holding = try XCTUnwrap(book.holdings().first)
        XCTAssertEqual(holding.averageCost, 30)
        XCTAssertEqual(holding.realizedProfit, 1_000)
    }

    private func assertRefused(_ expected: TradeError, _ change: @autoclosure () throws -> Void,
                               file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertThrowsError(try change(), file: file, line: line) {
            XCTAssertEqual($0 as? TradeError, expected, file: file, line: line)
        }
    }

    func testSellingMoreThanHeldIsRefused() throws {
        var book = Ledger(accounts: [bank])
        assertRefused(.insufficientShares, try book.saveTrade(trade(.sell, 1, at: 10, day: 1)))
        try book.saveTrade(trade(.buy, 100, at: 10, day: 2))
        let before = book

        assertRefused(.insufficientShares, try book.saveTrade(trade(.sell, 101, at: 10, day: 3)))
        assertRefused(.insufficientShares, try book.saveTrade(trade(.sell, 1, at: 10, symbol: "0050", day: 3)))
        // 持股夠，但成交時間早於買入。
        assertRefused(.insufficientShares, try book.saveTrade(trade(.sell, 100, at: 10, day: 1)))
        XCTAssertEqual(book, before)
    }

    func testAChangeThatLeavesALaterSaleShortIsRefused() throws {
        var book = Ledger(accounts: [bank])
        var purchase = trade(.buy, 100, at: 10, day: 1)
        let sale = trade(.sell, 80, at: 12, day: 2)
        try book.saveTrade(purchase)
        try book.saveTrade(sale)
        let before = book

        assertRefused(.insufficientShares, try book.removeTrade(purchase.id))
        purchase.shares = 79
        assertRefused(.insufficientShares, try book.saveTrade(purchase))
        XCTAssertEqual(book, before)

        purchase.shares = 80
        try book.saveTrade(purchase)
        XCTAssertEqual(book.trades.count, 2)
        try book.removeTrade(sale.id)
        try book.removeTrade(purchase.id)
        XCTAssertEqual(book.holdings(), [])
    }

    func testSymbolsAreNormalisedAndBadInputIsRefused() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 100, at: 10, symbol: " 00679b ", day: 1))
        try book.saveTrade(trade(.sell, 100, at: 10, symbol: "00679B", day: 2))
        XCTAssertEqual(book.holdings().map(\.symbol), ["00679B"])

        for bad in [trade(.buy, 0, at: 10, day: 3), trade(.buy, -1, at: 10, day: 3), trade(.buy, decimal("0.5"), at: 10, day: 3),
                    trade(.buy, 1, at: 0, day: 3), trade(.buy, 1, at: 10, fee: -1, day: 3),
                    trade(.buy, 1, at: 10, tax: -1, day: 3), trade(.buy, 1, at: 10, symbol: "  ", day: 3)] {
            assertRefused(.invalidInput, try book.saveTrade(bad))
        }
        XCTAssertEqual(book.trades.count, 2)
    }

    private func newStore() -> LedgerStore {
        LedgerStore(url: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
    }

    func testTradesAreSavedAndDeletedOnesLeaveATombstone() throws {
        let store = newStore()
        var book = Ledger(accounts: [bank])
        let purchase = trade(.buy, 100, at: decimal("25.35"), fee: 20, day: 1)
        try book.saveTrade(purchase)
        try store.save(book)
        XCTAssertEqual(try store.load(), book)

        try book.removeTrade(purchase.id)
        try store.save(book)
        XCTAssertEqual(try store.load(), book)
        XCTAssertEqual(try store.items().filter(\.isDeleted).map(\.id), [.init(.trade, purchase.id)])
    }

    /// 舊版 App 不認得買賣項目，要看到「版本較新」而不是「檔案損壞」。
    func testFilesWithTradesAreAtLeastFormatVersion3() throws {
        let store = newStore()
        try store.save(Ledger())
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: store.url)) as? [String: Any]
        XCTAssertGreaterThanOrEqual(try XCTUnwrap(json?["version"] as? Int), 3)
    }

    func testAnAccountUsedByATradeCannotBeDeleted() throws {
        var book = Ledger(accounts: [bank])
        let purchase = trade(.buy, 100, at: 10, day: 1)
        try book.saveTrade(purchase)
        XCTAssertFalse(book.removeAccount(bank.id))
        try book.removeTrade(purchase.id)
        XCTAssertTrue(book.removeAccount(bank.id))
    }

    /// 還沒有行情，持股先以成本計入淨資產：買進只少掉帳戶的錢、多出等值的持股。
    func testNetWorthCountsHoldingsAtCost() throws {
        var book = Ledger(accounts: [bank])
        try book.saveTrade(trade(.buy, 1000, at: 500, fee: 712, day: 1))
        XCTAssertEqual(book.netWorth, 1_000_000)
        try book.saveTrade(trade(.sell, 1000, at: 510, fee: 726, tax: 1530, day: 2))
        XCTAssertEqual(book.netWorth, 1_007_032)
    }

    func testAHoldingShowsTheLatestNameEnteredForIt() throws {
        var book = Ledger(accounts: [bank])
        var first = trade(.buy, 1, at: 10, day: 1)
        first.name = "台積電"
        try book.saveTrade(first)
        try book.saveTrade(trade(.buy, 1, at: 10, day: 2))
        XCTAssertEqual(book.holdings().map(\.name), ["台積電"])
    }
}
