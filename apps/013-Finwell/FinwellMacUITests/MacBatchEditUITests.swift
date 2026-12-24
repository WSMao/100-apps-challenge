import XCTest

/// 多選批次修改、刪除與復原。需要在系統允許 UI 自動化的 Mac 上執行。
final class MacBatchEditUITests: XCTestCase {
    private func launch() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-sampleData"]
        app.launch()
        XCTAssertTrue(app.staticTexts.matching(identifier: "recordTitle").firstMatch.waitForExistence(timeout: 10))
        return app
    }

    /// 點第一列，再按住 Shift 點第二列。
    private func selectTwoRows(_ app: XCUIApplication) {
        app.staticTexts["蛋餅豆漿"].click()
        XCUIElement.perform(withKeyModifiers: .shift) { app.staticTexts["大眾運輸"].click() }
        XCTAssertTrue(app.staticTexts["已選取 3 筆"].waitForExistence(timeout: 5))
    }

    func testDeletingTheSelectionAndUndoing() {
        let app = launch()
        selectTwoRows(app)
        app.typeKey(.delete, modifierFlags: [])
        XCTAssertTrue(app.staticTexts["蛋餅豆漿"].waitForNonExistence(timeout: 5))

        app.typeKey("z", modifierFlags: .command)
        XCTAssertTrue(app.staticTexts["蛋餅豆漿"].waitForExistence(timeout: 5))
    }

    func testMovingTheSelectionToAnotherProjectAndUndoing() {
        let app = launch()
        selectTwoRows(app)
        app.menuButtons["batch-project"].click()
        app.menuItems["旅行"].click()
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "value == '旅行'")).count, 3)

        app.typeKey("z", modifierFlags: .command)
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "value == '旅行'")).count, 0)
    }
}
