import XCTest

final class HoldingsUITests: XCTestCase {
    private var app: XCUIApplication!

    private func tapWhenItExists(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 10), "\(element) 沒有出現", file: file, line: line)
        element.tap()
    }

    private func type(_ text: String, into identifier: String) {
        tapWhenItExists(app.textFields[identifier])
        app.textFields[identifier].typeText(text)
    }

    private func attach(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testBuyingThenSellingShowsSharesAverageCostAndRealizedProfit() {
        app = XCUIApplication()
        app.launchArguments = ["-emptyData"]
        app.launch()
        tapWhenItExists(app.buttons["帳戶"])
        tapWhenItExists(app.buttons["holdingsLink"])

        tapWhenItExists(app.buttons["新增買賣"])
        type("2330", into: "tradeSymbol")
        type("1000", into: "tradeShares")
        type("500", into: "tradePrice")
        type("712", into: "tradeFee")
        attach("trade-form")
        app.buttons["儲存"].tap()

        let row = app.buttons["holdingRow"]
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        XCTAssertTrue(row.label.contains("1,000 股"), row.label)
        XCTAssertTrue(row.label.contains("500.71"), row.label)

        row.tap()
        tapWhenItExists(app.buttons["新增買賣"])
        tapWhenItExists(app.buttons["賣出"])
        type("1001", into: "tradeShares")
        type("600", into: "tradePrice")
        app.buttons["儲存"].tap()
        tapWhenItExists(app.alerts["賣出股數超過當時的持股。"].buttons["好"])

        // 欄位靠右對齊，點右緣游標才會在最後面。
        app.textFields["tradeShares"].coordinate(withNormalizedOffset: CGVector(dx: 0.99, dy: 0.5)).tap()
        app.textFields["tradeShares"].typeText(XCUIKeyboardKey.delete.rawValue + XCUIKeyboardKey.delete.rawValue + "00")
        // 1001 → 1000
        XCTAssertEqual(app.textFields["tradeShares"].value as? String, "1000")
        app.buttons["儲存"].tap()

        let profit = app.staticTexts["realizedProfit"]
        XCTAssertTrue(profit.waitForExistence(timeout: 5))
        XCTAssertEqual(profit.label, "+99,288")
        attach("holding-detail")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(app.staticTexts["已出清"].waitForExistence(timeout: 5))
        attach("holdings")
    }
}
