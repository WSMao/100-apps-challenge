import XCTest

/// 只用鍵盤操作。需要在系統允許 UI 自動化的 Mac 上執行。
final class MacRecordFlowUITests: XCTestCase {
    private func launch() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-emptyData"]
        app.launch()
        XCTAssertTrue(app.windows.firstMatch.waitForExistence(timeout: 10))
        return app
    }

    func testRecordingAnExpenseWithOnlyTheKeyboard() {
        let app = launch()
        app.typeKey("n", modifierFlags: .command)
        XCTAssertTrue(app.textFields["amount"].waitForExistence(timeout: 5))
        app.typeText("120+35\r")

        let amount = app.staticTexts["recordAmount"]
        XCTAssertTrue(amount.waitForExistence(timeout: 5))
        XCTAssertEqual(amount.value as? String, "155")
    }

    func testTabbingToTheCategoryAndChangingItWithArrowKeys() {
        let app = launch()
        app.typeKey("n", modifierFlags: .command)
        XCTAssertTrue(app.textFields["amount"].waitForExistence(timeout: 5))
        app.typeText("40\t")
        app.typeKey(.rightArrow, modifierFlags: [])
        app.typeText("\r")

        let title = app.staticTexts["recordTitle"]
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        XCTAssertEqual(title.value as? String, "交通")
    }

    func testSavingWithoutAnAmountKeepsTheFormOpen() {
        let app = launch()
        app.typeKey("n", modifierFlags: .command)
        XCTAssertTrue(app.textFields["amount"].waitForExistence(timeout: 5))
        app.typeText("\r")
        XCTAssertTrue(app.staticTexts["warning"].waitForExistence(timeout: 5))
        app.typeKey(.escape, modifierFlags: [])
        XCTAssertTrue(app.textFields["amount"].waitForNonExistence(timeout: 5))
    }
}
