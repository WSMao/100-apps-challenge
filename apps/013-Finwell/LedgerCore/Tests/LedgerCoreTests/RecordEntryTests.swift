import XCTest
@testable import LedgerCore

final class TypedAmountTests: XCTestCase {
    func testTypedExpressionIsCalculatedLikeTheKeypad() {
        XCTAssertEqual(AmountKeypad(typing: "120+35*2")?.value, 190)
        XCTAssertEqual(AmountKeypad(typing: " 1,200.5 ")?.value, Decimal(string: "1200.5"))
        XCTAssertEqual(AmountKeypad(typing: "100×2−50÷5")?.value, 190)
    }
}

extension TypedAmountTests {
    func testInputTheKeypadWouldSilentlyDropIsRejected() {
        for text in ["12a", "1.2.3", "-5", "3*-2", "1234567890123"] {
            XCTAssertNil(AmountKeypad(typing: text), text)
        }
        XCTAssertEqual(AmountKeypad(typing: "05")?.value, 5)
        XCTAssertEqual(AmountKeypad(typing: "")?.value, 0)
    }
}

extension TypedAmountTests {
    /// 逗號只能是千分位；「1,5」不能默默讀成 15。
    func testACommaIsOnlyAcceptedAsAThousandsSeparator() {
        XCTAssertEqual(AmountKeypad(typing: "1,200")?.value, 1200)
        XCTAssertEqual(AmountKeypad(typing: "1,234,567.5+1,000")?.value, Decimal(string: "1235567.5"))
        for text in ["1,5", "12,00", "1,2000", ",500", "1,,200", "0.1,234", "1,200,", "1234,567"] {
            XCTAssertNil(AmountKeypad(typing: text), text)
        }
    }
}

final class RecordEntryTests: XCTestCase {
    private let ledger = Ledger.starter()
    private var cash: UUID { ledger.accounts[0].id }
    private var bank: UUID { ledger.accounts[1].id }

    private func blank(_ kind: RecordKind) -> Record {
        Record(kind: kind, amount: 0, date: .now, accountID: UUID())
    }

    func testBlankEntryStartsWithTheFirstAccountAndCategoryOfItsKind() {
        let expense = ledger.withDefaults(blank(.expense))
        XCTAssertEqual(expense.accountID, cash)
        XCTAssertEqual(expense.categoryID, ledger.categories.first { $0.name == "飲食" }?.id)

        let income = ledger.withDefaults(blank(.income))
        XCTAssertEqual(income.categoryID, ledger.categories.first { $0.name == "薪資" }?.id)

        XCTAssertEqual(ledger.withDefaults(blank(.transfer)).toAccountID, bank)
    }

    func testSwitchingKindDropsACategoryThatNoLongerApplies() {
        var record = ledger.withDefaults(blank(.expense))
        record.subcategory = "早餐"
        record.kind = .income
        let income = ledger.withDefaults(record)
        XCTAssertEqual(income.categoryID, ledger.categories.first { $0.name == "薪資" }?.id)
        XCTAssertNil(income.subcategory)
    }

    private func assertRefused(_ record: Record, amount: Decimal?, _ reason: String, line: UInt = #line) {
        XCTAssertThrowsError(try ledger.validated(record, amount: amount), line: line) {
            XCTAssertEqual($0.localizedDescription, reason, line: line)
        }
    }

    func testIncompleteEntriesAreRefusedWithAReason() {
        let expense = ledger.withDefaults(blank(.expense))
        assertRefused(expense, amount: nil, "請輸入大於 0 的金額")
        assertRefused(expense, amount: 0, "請輸入大於 0 的金額")
        assertRefused(blank(.expense), amount: 10, "請先新增帳戶")

        var transfer = ledger.withDefaults(blank(.transfer))
        transfer.toAccountID = transfer.accountID
        assertRefused(transfer, amount: 10, "轉出與轉入帳戶不能相同")
    }

    func testAcceptedRecordKeepsOnlyTheFieldsItsKindUses() throws {
        var transfer = ledger.withDefaults(blank(.expense))
        transfer.subcategory = "早餐"
        transfer.kind = .transfer
        transfer.toAccountID = bank
        let saved = try ledger.validated(transfer, amount: 500)
        XCTAssertEqual(saved.amount, 500)
        XCTAssertNil(saved.categoryID)
        XCTAssertNil(saved.subcategory)
        XCTAssertEqual(saved.toAccountID, bank)

        var expense = ledger.withDefaults(blank(.expense))
        expense.toAccountID = bank
        XCTAssertNil(try ledger.validated(expense, amount: 60).toAccountID)
    }
}

final class RecordTitleTests: XCTestCase {
    func testTitleFallsBackFromNameToSubcategoryToCategory() {
        let food = Category(kind: .expense, name: "飲食", symbol: "fork.knife", color: 0)
        var record = Record(kind: .expense, amount: 1, date: .now, accountID: UUID(), categoryID: food.id)
        XCTAssertEqual(record.title(category: nil), "未分類")
        XCTAssertEqual(record.title(category: food), "飲食")
        record.subcategory = "早餐"
        XCTAssertEqual(record.title(category: food), "早餐")
        record.name = "蛋餅豆漿"
        XCTAssertEqual(record.title(category: food), "蛋餅豆漿")
        XCTAssertEqual(Record(kind: .transfer, amount: 1, date: .now, accountID: UUID()).title(category: nil), "轉帳")
    }
}
