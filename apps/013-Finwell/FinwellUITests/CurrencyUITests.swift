import XCTest

final class CurrencyUITests: XCTestCase {
    private func tapWhenItExists(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 10), "\(element) 沒有出現", file: file, line: line)
        element.tap()
    }

    private func addDollarAccount(_ app: XCUIApplication) {
        tapWhenItExists(app.buttons["帳戶"])
        tapWhenItExists(app.buttons["新增帳戶"])
        tapWhenItExists(app.textFields["帳戶名稱"])
        app.textFields["帳戶名稱"].typeText("Dollar")
        tapWhenItExists(app.buttons["accountCurrency"])
        tapWhenItExists(app.buttons["USD"])
        tapWhenItExists(app.textFields["openingBalance"])
        app.textFields["openingBalance"].typeText("100")
        tapWhenItExists(app.textFields["openingRate"])
        app.textFields["openingRate"].typeText("32")
        tapWhenItExists(app.buttons["儲存"])
    }

    /// 台幣換美元：轉入金額依匯率帶入。
    func testACrossCurrencyTransferSuggestsWhatArrives() {
        let app = XCUIApplication()
        app.launchArguments = ["-emptyData"]
        app.launch()
        addDollarAccount(app)

        // 其他分頁點中間按鈕先回首頁，再點一次才記帳。
        tapWhenItExists(app.buttons["addButton"])
        tapWhenItExists(app.buttons["addButton"])
        tapWhenItExists(app.buttons["轉帳"])
        for key in ["6", "4", "0"] { tapWhenItExists(app.buttons["key-\(key)"]) }
        tapWhenItExists(app.buttons.containing(NSPredicate(format: "label CONTAINS '轉入帳戶'")).firstMatch)
        tapWhenItExists(app.buttons["Dollar"])
        let received = app.textFields["receivedAmount"]
        XCTAssertTrue(received.waitForExistence(timeout: 5))
        XCTAssertEqual(received.value as? String, "20")
        tapWhenItExists(app.buttons["儲存"])

        tapWhenItExists(app.buttons["帳戶"])
        let balance = app.buttons.containing(NSPredicate(format: "label CONTAINS 'USD 120'")).firstMatch
        XCTAssertTrue(balance.waitForExistence(timeout: 5))
    }

    func testAForeignAccountShowsItsOwnCurrencyAndTotalsInTaiwanDollars() {
        let app = XCUIApplication()
        app.launchArguments = ["-emptyData"]
        app.launch()

        addDollarAccount(app)

        let net = app.staticTexts["netWorth"]
        XCTAssertTrue(net.waitForExistence(timeout: 5))
        XCTAssertEqual(net.label, "3,200")
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'USD 100'")).firstMatch.exists
                      || app.buttons.containing(NSPredicate(format: "label CONTAINS 'USD 100'")).firstMatch.exists)
        XCTAssertTrue(app.buttons["rate-USD"].label.contains("USD 32"), app.buttons["rate-USD"].label)

        // 手動改匯率，總額跟著變。
        tapWhenItExists(app.buttons["rate-USD"])
        let field = app.alerts.textFields.firstMatch
        tapWhenItExists(field)
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 5) + "33")
        tapWhenItExists(app.alerts.buttons["更新"])
        XCTAssertTrue(net.wait(for: \.label, toEqual: "3,300", timeout: 5), net.label)
    }
}
