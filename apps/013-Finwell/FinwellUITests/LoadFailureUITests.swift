import XCTest

/// 模擬器上的 App 讀得到主機路徑，所以由測試準備帳本檔，再用 `-ledgerFile` 交給 App。
final class LoadFailureUITests: XCTestCase {
    private func ledgerFile(_ contents: String) throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).json")
        try Data(contents.utf8).write(to: url)
        addTeardownBlock { try? FileManager.default.removeItem(at: url) }
        return url
    }

    private func launch(reading file: URL) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-ledgerFile", file.path]
        app.launch()
        return app
    }

    private func assertNothingCanBeRecorded(_ app: XCUIApplication) {
        for label in ["addButton", "帳戶", "專案", "報表", "設定"] {
            XCTAssertFalse(app.buttons[label].exists, "不該出現 \(label)")
        }
    }

    func testDamagedLedgerShowsAnExplanationAndKeepsTheFile() throws {
        let contents = "{\"accounts\": [ 損壞"
        let file = try ledgerFile(contents)
        let app = launch(reading: file)

        XCTAssertTrue(app.staticTexts["帳本讀不出來"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["帳本檔案已損壞，內容無法解讀。"].exists)
        assertNothingCanBeRecorded(app)

        app.terminate()
        XCTAssertEqual(try Data(contentsOf: file), Data(contents.utf8))
    }

    func testLedgerFromANewerVersionSaysToUpdateAndKeepsTheFile() throws {
        let contents = "{\"version\":999}"
        let file = try ledgerFile(contents)
        let app = launch(reading: file)

        XCTAssertTrue(app.staticTexts["帳本讀不出來"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["帳本是較新版本的 App 存的（格式 999），請先更新 App。"].exists)
        assertNothingCanBeRecorded(app)

        app.terminate()
        XCTAssertEqual(try Data(contentsOf: file), Data(contents.utf8))
    }

    func testNormalLaunchStillRecordsAndKeepsTheRecordAfterRelaunch() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).json")
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        let app = launch(reading: file)

        XCTAssertTrue(app.buttons["addButton"].waitForExistence(timeout: 10))
        app.buttons["addButton"].tap()
        XCTAssertTrue(app.buttons["saveButton"].waitForExistence(timeout: 5))
        app.buttons["key-5"].tap()
        app.buttons["saveButton"].tap()
        XCTAssertTrue(app.buttons["recordRow"].waitForExistence(timeout: 5))

        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["recordRow"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["帳本讀不出來"].exists)
    }
}
