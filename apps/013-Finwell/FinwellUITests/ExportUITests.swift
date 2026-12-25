import XCTest

final class ExportUITests: XCTestCase {
    func testExportingTheLedgerSavesAFileThroughTheSystemSaveScreen() {
        let app = XCUIApplication()
        app.launchArguments = ["-sampleData", "-screen", "settings"]
        app.launch()

        let export = app.buttons["exportCSV"]
        XCTAssertTrue(export.waitForExistence(timeout: 10))
        export.tap()

        // 系統的儲存畫面不提供檔名給測試讀取，檔名與內容由 LedgerCore 測試。
        let save = app.buttons["DOCPicker.actionButton"]
        let shown = save.waitForExistence(timeout: 20)
        XCTAssertTrue(shown, "按鈕：" + app.buttons.allElementsBoundByIndex.map { "\($0.identifier)|\($0.label)" }.joined(separator: ", "))
        save.tap()
        // 同一天匯出過就會問是否取代。
        let replace = app.buttons["Replace"]
        if replace.waitForExistence(timeout: 3) { replace.tap() }
        XCTAssertTrue(save.waitForNonExistence(timeout: 10))
        XCTAssertFalse(app.alerts["注意"].exists)
    }
}
