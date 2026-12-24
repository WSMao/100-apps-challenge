import XCTest

final class ScheduleUITests: XCTestCase {
    private func tapWhenItExists(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 10), "\(element) 沒有出現", file: file, line: line)
        element.tap()
    }

    func testANewScheduleIsPostedAndADeletedPeriodStaysDeleted() {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).json")
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        let app = XCUIApplication()
        app.launchArguments = ["-ledgerFile", file.path]
        app.launch()

        tapWhenItExists(app.buttons["設定"])
        tapWhenItExists(app.buttons["週期收支"])
        tapWhenItExists(app.buttons["新增排程"])
        tapWhenItExists(app.textFields["scheduleAmount"])
        app.textFields["scheduleAmount"].typeText("390")
        app.textFields["scheduleName"].tap()
        app.textFields["scheduleName"].typeText("Netflix")
        app.buttons["儲存"].tap()

        // 暫停與繼續。
        let listed = app.buttons["scheduleRow"]
        tapWhenItExists(listed)
        // 操作按鈕在表單最下方。
        XCTAssertTrue(app.textFields["scheduleAmount"].waitForExistence(timeout: 5))
        app.swipeUp()
        tapWhenItExists(app.buttons["暫停"])
        XCTAssertTrue(listed.waitForExistence(timeout: 5))
        XCTAssertTrue(listed.label.contains("暫停中"), listed.label)
        listed.tap()
        XCTAssertTrue(app.textFields["scheduleAmount"].waitForExistence(timeout: 5))
        app.swipeUp()
        tapWhenItExists(app.buttons["繼續"])

        // 今天到期的第一期已經入帳。
        tapWhenItExists(app.buttons["回首頁"])
        let row = app.buttons["recordRow"]
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        XCTAssertTrue(row.label.contains("Netflix"), row.label)

        row.tap()
        tapWhenItExists(app.buttons["刪除紀錄"])
        tapWhenItExists(app.alerts.buttons["刪除"])
        XCTAssertTrue(app.staticTexts["這天還沒有紀錄"].waitForExistence(timeout: 5))

        app.terminate()
        app.launch()
        XCTAssertTrue(app.staticTexts["這天還沒有紀錄"].waitForExistence(timeout: 10))
    }
}
