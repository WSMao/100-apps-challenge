import XCTest

final class RecordFlowUITests: XCTestCase {
    private func launch() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-emptyData"]
        app.launch()
        tapWhenItExists(app.buttons["addButton"])
        XCTAssertTrue(app.buttons["saveButton"].waitForExistence(timeout: 5))
        return app
    }

    /// 轉場後才出現的元素要先等到它存在，雲端建置較慢時直接點會找不到。
    private func tapWhenItExists(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 10), "\(element) 沒有出現", file: file, line: line)
        element.tap()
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
        tapWhenItExists(app.buttons["刪除紀錄"])
        tapWhenItExists(app.alerts.buttons["刪除"])
        XCTAssertTrue(app.staticTexts["這天還沒有紀錄"].waitForExistence(timeout: 5))
    }

    func testSavingWithoutAnAmountKeepsTheEntryScreenOpen() {
        let app = launch()
        app.buttons["saveButton"].tap()
        XCTAssertTrue(app.alerts["請輸入大於 0 的金額"].waitForExistence(timeout: 5))
    }
}
