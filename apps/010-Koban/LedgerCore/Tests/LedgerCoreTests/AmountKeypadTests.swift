import XCTest
@testable import LedgerCore

final class AmountKeypadTests: XCTestCase {
    private func type(_ keys: String) -> AmountKeypad {
        var pad = AmountKeypad()
        for c in keys {
            switch c {
            case "+": pad.press(.operation(.add))
            case "-": pad.press(.operation(.subtract))
            case "*": pad.press(.operation(.multiply))
            case "/": pad.press(.operation(.divide))
            case ".": pad.press(.decimalPoint)
            case "<": pad.press(.delete)
            case "C": pad.press(.clear)
            case "=": pad.press(.equals)
            default: pad.press(.digit(c.wholeNumberValue!))
            }
        }
        return pad
    }

    func testMultiplicationBindsTighterThanAddition() {
        XCTAssertEqual(type("120+35*2").value, 190)
    }
    func testDecimalsStayExact() {
        XCTAssertEqual(type("0.1+0.2").value, Decimal(string: "0.3"))
    }
    func testTrailingOperatorIsIgnoredAndCanBeReplaced() {
        XCTAssertEqual(type("50+").value, 50)
        XCTAssertEqual(type("50+-8").value, 42)
    }
    func testDivisionByZeroHasNoValue() {
        XCTAssertNil(type("9/0").value)
    }
    func testDeleteClearAndEquals() {
        XCTAssertEqual(type("123<").value, 12)
        XCTAssertEqual(type("123C").value, 0)
        XCTAssertEqual(type("10/4=").expression, "2.5")
    }
    func testLeadingZerosAndSecondDecimalPointAreDropped() {
        XCTAssertEqual(type("007.5.1").expression, "7.51")
    }
    func testDoubleZeroAppendsTwoZerosButNeverLeadsANumber() {
        var pad = type("5")
        pad.press(.doubleZero)
        XCTAssertEqual(pad.value, 500)
        var empty = AmountKeypad()
        empty.press(.doubleZero)
        XCTAssertEqual(empty.expression, "0")
    }
}
