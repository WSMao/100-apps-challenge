import XCTest

/// 需要在系統允許 UI 自動化的 Mac 上執行。
final class MacRateUITests: XCTestCase {
    func testUpdatingAnExchangeRateChangesTheNetWorth() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).json")
        let rates = file.deletingPathExtension().appendingPathExtension("rates.json")
        addTeardownBlock {
            try? FileManager.default.removeItem(at: file)
            try? FileManager.default.removeItem(at: rates)
        }
        let account = #"{"id":"11111111-1111-1111-1111-111111111111","name":"Dollar","kind":"bank","initialBalance":100,"currencyCode":"USD","openingRate":32,"openingRateDate":0}"#
        try #"{"version":2,"items":[{"kind":"account","id":"11111111-1111-1111-1111-111111111111","modifiedAt":0,"value":\#(account)}]}"#
            .write(to: file, atomically: true, encoding: .utf8)

        let app = XCUIApplication()
        app.launchArguments = ["-ledgerFile", file.path]
        app.launch()
        XCTAssertTrue(app.windows.firstMatch.waitForExistence(timeout: 10))
        app.staticTexts["sidebar-accounts"].click()

        let update = app.buttons["rate-USD"]
        XCTAssertTrue(update.waitForExistence(timeout: 5))
        update.click()
        let field = app.sheets.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.click()
        field.typeKey("a", modifierFlags: .command)
        field.typeText("33")
        app.sheets.buttons["更新"].click()

        let net = app.staticTexts.matching(NSPredicate(format: "value CONTAINS '3,300' OR label CONTAINS '3,300'")).firstMatch
        XCTAssertTrue(net.waitForExistence(timeout: 5))
    }
}
