import XCTest
import LedgerCore

final class ReconciliationTests: XCTestCase {
    private let card = Account(name: "信用卡", kind: .creditCard, statementDay: 5, dueDay: 20)
    private let bank = Account(name: "銀行", kind: .bank, initialBalance: 10000)

    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Taipei")!
        return calendar
    }

    private func date(_ month: Int, _ day: Int) -> Date {
        Day(2026, month, day).date(calendar: calendar)
    }

    private func expense(_ amount: Decimal, _ month: Int, _ day: Int, on account: Account? = nil) -> Record {
        Record(kind: .expense, amount: amount, date: date(month, day), accountID: (account ?? card).id)
    }

    func testTickingChargesShrinksTheDifferenceFromTheStatementAmount() {
        var ledger = Ledger(accounts: [card, bank])
        let lunch = expense(120, 11, 6), book = expense(380, 12, 5)
        ledger.records = [book, lunch, expense(999, 11, 5), expense(888, 12, 6), expense(50, 11, 20, on: bank)]
        let cycle = Day(2026, 11, 6)...Day(2026, 12, 5)

        var reconciliation = ledger.reconciliation(of: card.id, over: cycle, calendar: calendar)
        XCTAssertEqual(reconciliation.entries.map(\.id), [lunch.id, book.id])
        XCTAssertEqual(reconciliation.entries.map(\.amount), [120, 380])
        XCTAssertEqual(reconciliation.difference(from: 500), 500)

        ledger.setReconciled(true, entry: lunch.id, account: card.id)
        reconciliation = ledger.reconciliation(of: card.id, over: cycle, calendar: calendar)
        XCTAssertEqual(reconciliation.entries.map(\.isReconciled), [true, false])
        XCTAssertEqual(reconciliation.reconciledTotal, 120)
        XCTAssertEqual(reconciliation.difference(from: 500), 380)

        ledger.setReconciled(false, entry: lunch.id, account: card.id)
        XCTAssertEqual(ledger.reconciliation(of: card.id, over: cycle, calendar: calendar).difference(from: 500), 500)
    }

    func testBankStatementComparesTheClosingBalanceAcrossEverythingThatMovedMoney() {
        var payment = Record(kind: .transfer, amount: 500, date: date(11, 10), accountID: bank.id, toAccountID: card.id)
        payment.name = "繳卡費"
        let before = expense(1000, 10, 31, on: bank)
        var trade = StockTrade(side: .buy, symbol: "0050", shares: 10, price: 100, fee: 20, date: date(11, 12), accountID: bank.id)
        trade.name = "元大台灣50"
        let dividend = StockAction(symbol: "0050", date: date(11, 30),
                                   detail: .cashDividend(amount: 300, withholdingTax: 10, accountID: bank.id))
        var ledger = Ledger(accounts: [card, bank], records: [payment, before], trades: [trade], stockActions: [dividend])
        let november = Day(2026, 11, 1)...Day(2026, 11, 30)

        for entry in [payment.id, trade.id, dividend.id] { ledger.setReconciled(true, entry: entry, account: bank.id) }
        let onBank = ledger.reconciliation(of: bank.id, over: november, calendar: calendar)
        XCTAssertEqual(onBank.entries.map(\.title), ["繳卡費", "買入 0050 元大台灣50", "股利 0050"])
        XCTAssertEqual(onBank.entries.map(\.amount), [-500, -1020, 290])
        XCTAssertEqual(onBank.openingBalance, 9000)
        // 9000 - 500 - 1020 + 290
        XCTAssertEqual(onBank.difference(from: 7770), 0)

        // 轉帳的另一邊要在信用卡的帳單上另外打勾；繳款讓欠款減少。
        let onCard = ledger.reconciliation(of: card.id, over: november, calendar: calendar)
        XCTAssertEqual(onCard.entries.map(\.amount), [-500])
        XCTAssertEqual(onCard.entries.map(\.isReconciled), [false])
        XCTAssertEqual(onCard.openingBalance, 0)
    }

    func testStatementPeriodsPageThroughBillingCyclesIncludingShortMonths() {
        let monthEnd = Account(name: "月底卡", kind: .creditCard, statementDay: 31, dueDay: 15)
        func period(_ account: Account, _ offset: Int) -> ClosedRange<Day>? {
            account.statementPeriod(offset, from: date(3, 10), calendar: calendar)
        }
        XCTAssertEqual(period(card, 0), Day(2026, 3, 6)...Day(2026, 4, 5))
        XCTAssertEqual(period(card, -1), Day(2026, 2, 6)...Day(2026, 3, 5))
        XCTAssertEqual(period(monthEnd, -1), Day(2026, 2, 1)...Day(2026, 2, 28))
        XCTAssertEqual(period(monthEnd, -2), Day(2026, 1, 1)...Day(2026, 1, 31))
        XCTAssertEqual(period(monthEnd, 1), Day(2026, 4, 1)...Day(2026, 4, 30))
        XCTAssertNil(period(bank, 0))
    }

    func testTypedStatementAmount() {
        XCTAssertEqual(Reconciliation.statementAmount(typing: "12,345"), 12345)
        XCTAssertEqual(Reconciliation.statementAmount(typing: " -500 "), -500)
        XCTAssertEqual(Reconciliation.statementAmount(typing: "0"), 0)
        XCTAssertNil(Reconciliation.statementAmount(typing: ""))
        XCTAssertNil(Reconciliation.statementAmount(typing: "-"))
        XCTAssertNil(Reconciliation.statementAmount(typing: "abc"))
    }
}
