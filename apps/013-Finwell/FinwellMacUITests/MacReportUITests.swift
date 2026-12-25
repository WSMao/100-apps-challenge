import XCTest

/// 報表的期間、分析依據與跨期比較。需要在系統允許 UI 自動化的 Mac 上執行。
final class MacReportUITests: XCTestCase {
    private func launch() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-sampleData"]
        app.launch()
        let reports = app.descendants(matching: .any).matching(identifier: "sidebar-reports").firstMatch
        XCTAssertTrue(reports.waitForExistence(timeout: 10))
        reports.click()
        return app
    }

    private func sliceNames(_ app: XCUIApplication) -> [String] {
        app.staticTexts.matching(identifier: "report-slice-name").allElementsBoundByIndex.compactMap { $0.value as? String }
    }

    func testAnalysingAllTimeByAccount() {
        let app = launch()
        app.radioButtons["全部"].click()
        app.radioButtons["帳戶"].click()
        XCTAssertEqual(Set(sliceNames(app)), ["現金", "銀行帳戶", "信用卡"])
    }

    func testComparingByYear() {
        let app = launch()
        app.radioButtons["比較"].click()
        XCTAssertTrue(app.staticTexts["較去年同月"].waitForExistence(timeout: 5))
        app.radioButtons["按年"].click()
        XCTAssertTrue(app.staticTexts["較上年"].waitForExistence(timeout: 5))
    }
}
