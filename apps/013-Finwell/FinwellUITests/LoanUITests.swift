import XCTest

final class LoanUITests: XCTestCase {
    private func tapWhenItExists(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 10), "\(element) 沒有出現", file: file, line: line)
        element.tap()
    }

    func testAnAdvanceIsNotAnExpenseAndIsCollectedInParts() {
        let app = XCUIApplication()
        app.launchArguments = ["-emptyData"]
        app.launch()

        tapWhenItExists(app.buttons["addButton"])
        tapWhenItExists(app.buttons["借還"])
        for key in ["3", "0", "0"] { tapWhenItExists(app.buttons["key-\(key)"]) }
        tapWhenItExists(app.textFields["counterparty"])
        app.textFields["counterparty"].typeText("Ming")
        tapWhenItExists(app.buttons["儲存"])
        XCTAssertTrue(app.buttons["recordRow"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["recordRow"].label.contains("代墊：Ming"), app.buttons["recordRow"].label)

        tapWhenItExists(app.buttons["帳戶"])
        tapWhenItExists(app.buttons["loansLink"])
        tapWhenItExists(app.buttons["收回"])
        // 預先帶入未結金額，改成分次收回的 100。
        for _ in 0..<3 { tapWhenItExists(app.buttons["key-⌫"]) }
        for key in ["1", "0", "0"] { tapWhenItExists(app.buttons["key-\(key)"]) }
        tapWhenItExists(app.buttons["儲存"])
        let receivable = app.descendants(matching: .any)["應收-Ming"].firstMatch
        XCTAssertTrue(receivable.waitForExistence(timeout: 5))
        XCTAssertTrue(receivable.label.contains("200"), receivable.label)
    }

    func testCopyingACollectionPastWhatIsOwedIsRefused() {
        let app = XCUIApplication()
        app.launchArguments = ["-emptyData"]
        app.launch()

        tapWhenItExists(app.buttons["addButton"])
        tapWhenItExists(app.buttons["借還"])
        for key in ["3", "0", "0"] { tapWhenItExists(app.buttons["key-\(key)"]) }
        tapWhenItExists(app.textFields["counterparty"])
        app.textFields["counterparty"].typeText("Ming")
        tapWhenItExists(app.buttons["儲存"])

        tapWhenItExists(app.buttons["帳戶"])
        tapWhenItExists(app.buttons["loansLink"])
        tapWhenItExists(app.buttons["收回"])
        tapWhenItExists(app.buttons["儲存"])

        tapWhenItExists(app.buttons["回首頁"])
        let collection = app.buttons.matching(identifier: "recordRow")
            .containing(NSPredicate(format: "label CONTAINS '收回：Ming'")).firstMatch
        let row = collection.exists ? collection : app.buttons.matching(NSPredicate(format: "label CONTAINS '收回：Ming'")).firstMatch
        tapWhenItExists(row)
        tapWhenItExists(app.buttons["複製"])
        let refusal = app.alerts.staticTexts.containing(NSPredicate(format: "label CONTAINS '超過未結金額'")).firstMatch
        XCTAssertTrue(refusal.waitForExistence(timeout: 5))
        tapWhenItExists(app.alerts.buttons["好"])
        tapWhenItExists(app.buttons["關閉"])
        XCTAssertEqual(app.buttons.matching(identifier: "recordRow").count, 2)
    }
}
