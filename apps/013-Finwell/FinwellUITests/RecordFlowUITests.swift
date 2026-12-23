import XCTest

final class RecordFlowUITests: XCTestCase {
    private func launch() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-emptyData"]
        app.launch()
        app.buttons["addButton"].tap()
        XCTAssertTrue(app.buttons["saveButton"].waitForExistence(timeout: 5))
        return app
    }

    func testAddingAnExpenseThenDeletingItFromItsDetailCard() {
        let app = launch()
        app.buttons["交通"].tap()
        for key in ["key-1", "key-2", "key-00"] { app.buttons[key].tap() }
        app.buttons["saveButton"].tap()

        let row = app.buttons["recordRow"]
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        XCTAssertTrue(row.label.contains("交通"), row.label)
        XCTAssertTrue(row.label.contains("1,200"), row.label)

        row.tap()
        app.buttons["刪除紀錄"].tap()
        app.alerts.buttons["刪除"].tap()
        XCTAssertTrue(app.staticTexts["這天還沒有紀錄"].waitForExistence(timeout: 5))
    }

    func testSavingWithoutAnAmountKeepsTheEntryScreenOpen() {
        let app = launch()
        app.buttons["saveButton"].tap()
        XCTAssertTrue(app.alerts["請輸入大於 0 的金額"].waitForExistence(timeout: 5))
    }
}
