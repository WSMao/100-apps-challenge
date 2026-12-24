import XCTest

/// 需要在系統允許 UI 自動化的 Mac 上執行。
final class MacReconcileUITests: XCTestCase {
    func testTickingAnEntryChangesTheDifference() {
        let app = XCUIApplication()
        app.launchArguments = ["-sampleData"]
        app.launch()
        XCTAssertTrue(app.windows.firstMatch.waitForExistence(timeout: 10))
        app.staticTexts["sidebar-reconcile"].click()

        // 範例的消費是最近幾天的，在進行中的這一期。
        let next = app.buttons["下一期"]
        XCTAssertTrue(next.waitForExistence(timeout: 5))
        next.click()
        let amount = app.textFields["statementAmount"]
        amount.click()
        amount.typeText("1000")

        let difference = app.staticTexts["difference"]
        let untouched = difference.value as? String
        app.checkBoxes["reconcile"].firstMatch.click()
        XCTAssertNotEqual(difference.value as? String, untouched)
    }
}
