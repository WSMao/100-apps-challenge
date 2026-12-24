import XCTest

/// 紀錄表格的搜尋、篩選、排序。需要在系統允許 UI 自動化的 Mac 上執行。
final class MacRecordTableUITests: XCTestCase {
    private func launch() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-sampleData"]
        app.launch()
        XCTAssertTrue(app.staticTexts.matching(identifier: "recordTitle").firstMatch.waitForExistence(timeout: 10))
        return app
    }

    private func titles(_ app: XCUIApplication) -> [String] {
        app.staticTexts.matching(identifier: "recordTitle").allElementsBoundByIndex.compactMap { $0.value as? String }
    }

    func testSearchingByMerchant() {
        let app = launch()
        let search = app.searchFields.firstMatch
        search.click()
        search.typeText("美芝城")
        XCTAssertTrue(app.staticTexts["超市採買"].waitForNonExistence(timeout: 5))
        XCTAssertEqual(titles(app), ["蛋餅豆漿"])
    }

    func testFilteringByAccountAndClearingIt() {
        let app = launch()
        app.popUpButtons["filter-account"].click()
        app.menuItems["銀行帳戶"].click()
        XCTAssertTrue(app.staticTexts["超市採買"].waitForNonExistence(timeout: 5))
        XCTAssertEqual(titles(app), ["網路", "十二月薪水", "房租"])

        app.buttons["清除篩選"].click()
        XCTAssertTrue(app.staticTexts["超市採買"].waitForExistence(timeout: 5))
    }

    func testClickingTheAmountHeaderSortsByAmount() {
        let app = launch()
        app.tables.buttons["金額"].click()
        XCTAssertEqual(titles(app).first, "大眾運輸")
        app.tables.buttons["金額"].click()
        XCTAssertEqual(titles(app).first, "十二月薪水")
    }
}
