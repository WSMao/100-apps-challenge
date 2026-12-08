import XCTest
@testable import DashCuesCore

final class KeyValuePreviewTests: XCTestCase {
    func testNewlinesCollapseIntoSingleLinePreview() {
        XCTAssertEqual(KeyValuePreview.singleLine("first\nsecond\nthird"), "first second third")
    }

    func testCRLFAndBlankLinesCollapseWithoutDoubleSpaces() {
        XCTAssertEqual(KeyValuePreview.singleLine("a\r\n\r\nb"), "a b")
    }

    func testSingleLineTextIsUnchanged() {
        XCTAssertEqual(KeyValuePreview.singleLine("swift test"), "swift test")
    }

    func testEmptyTextStaysEmpty() {
        XCTAssertEqual(KeyValuePreview.singleLine(""), "")
    }
}
