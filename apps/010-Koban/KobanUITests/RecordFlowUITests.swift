import XCTest

final class RecordFlowUITests: XCTestCase {
    func testAddingAnExpenseShowsItOnTheHomeScreen() {
        let app = XCUIApplication()
        app.launchArguments = ["-emptyData"]
        app.launch()

        app.buttons["addButton"].tap()
        XCTAssertTrue(app.buttons["saveButton"].waitForExistence(timeout: 5))
        for key in ["key-1", "key-2", "key-0"] { app.buttons[key].tap() }
        app.buttons["saveButton"].tap()

        XCTAssertTrue(app.staticTexts["支出 120"].waitForExistence(timeout: 5))
    }

    func testSavingWithoutAnAmountKeepsTheEntryScreenOpen() {
        let app = XCUIApplication()
        app.launchArguments = ["-emptyData"]
        app.launch()

        app.buttons["addButton"].tap()
        app.buttons["saveButton"].tap()

        XCTAssertTrue(app.alerts["請輸入大於 0 的金額"].waitForExistence(timeout: 5))
    }
}
