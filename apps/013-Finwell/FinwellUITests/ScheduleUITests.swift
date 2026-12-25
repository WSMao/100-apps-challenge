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
        tapWhenItExists(app.buttons["週期與分期"])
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

    func testAnInstallmentPostsOnePeriodAndCanBePaidOffEarly() {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).json")
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        let app = XCUIApplication()
        app.launchArguments = ["-ledgerFile", file.path]
        app.launch()

        tapWhenItExists(app.buttons["設定"])
        tapWhenItExists(app.buttons["週期與分期"])
        tapWhenItExists(app.buttons["新增分期"])
        tapWhenItExists(app.textFields["scheduleAmount"])
        app.textFields["scheduleAmount"].typeText("10000")
        app.textFields["scheduleName"].tap()
        app.textFields["scheduleName"].typeText("Laptop")
        // 預設 3 期，除不盡的尾差在第一期。
        app.swipeUp()
        let preview = app.staticTexts["installmentPreview"]
        XCTAssertTrue(preview.waitForExistence(timeout: 5))
        XCTAssertTrue(preview.label.contains("3,334") && preview.label.contains("3,333"), preview.label)
        app.buttons["儲存"].tap()

        let listed = app.buttons["scheduleRow"]
        XCTAssertTrue(listed.waitForExistence(timeout: 5))
        XCTAssertTrue(listed.label.contains("已入 1/3 期"), listed.label)

        listed.tap()
        XCTAssertTrue(app.textFields["scheduleAmount"].waitForExistence(timeout: 5))
        app.swipeUp()
        tapWhenItExists(app.buttons["提前結清"])
        tapWhenItExists(app.alerts.buttons["結清"])
        let settled = expectation(for: NSPredicate(format: "label CONTAINS %@", "已結清"), evaluatedWith: listed)
        if XCTWaiter().wait(for: [settled], timeout: 10) != .completed {
            XCTFail("沒有結清。按鈕：" + app.buttons.allElementsBoundByIndex.map { "\($0.identifier)|\($0.label)" }.joined(separator: ", "))
        }

        // 今天有第一期和結清兩筆。
        tapWhenItExists(app.buttons["回首頁"])
        let rows = app.buttons.matching(identifier: "recordRow")
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 5))
        XCTAssertEqual(rows.count, 2)
    }

    func testAScheduleAmountTypedWithAThousandsSeparatorKeepsItsValue() {
        let app = XCUIApplication()
        app.launchArguments = ["-emptyData"]
        app.launch()

        tapWhenItExists(app.buttons["設定"])
        tapWhenItExists(app.buttons["週期與分期"])
        tapWhenItExists(app.buttons["新增排程"])
        tapWhenItExists(app.textFields["scheduleAmount"])
        app.textFields["scheduleAmount"].typeText("1,200")
        app.buttons["儲存"].tap()

        let listed = app.buttons["scheduleRow"]
        XCTAssertTrue(listed.waitForExistence(timeout: 5))
        XCTAssertTrue(listed.label.contains("1,200"), listed.label)
    }
}
