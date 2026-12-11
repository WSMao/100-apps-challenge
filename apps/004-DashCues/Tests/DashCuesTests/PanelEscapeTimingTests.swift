import XCTest
@testable import DashCuesCore

/// Double-Esc detection: two presses within the window reset the panel; the clock is injected.
final class PanelEscapeTimingTests: XCTestCase {
    func testWindowIsAboutThreeHundredMilliseconds() {
        XCTAssertEqual(DoubleEscapeDetector.defaultWindow, 0.3, accuracy: 0.0001)
    }

    func testSecondPressInsideWindowIsDouble() {
        var detector = DoubleEscapeDetector(window: 0.3)
        XCTAssertFalse(detector.register(at: 10.0))
        XCTAssertTrue(detector.register(at: 10.25))
    }

    func testSlowSecondPressIsASinglePress() {
        var detector = DoubleEscapeDetector(window: 0.3)
        XCTAssertFalse(detector.register(at: 10.0))
        XCTAssertFalse(detector.register(at: 10.5))
        XCTAssertTrue(detector.register(at: 10.6), "The slow press starts a new pair.")
    }

    func testThirdQuickPressStartsANewSequence() {
        var detector = DoubleEscapeDetector(window: 0.3)
        _ = detector.register(at: 1.0)
        XCTAssertTrue(detector.register(at: 1.1))
        XCTAssertFalse(detector.register(at: 1.2), "A double is consumed; the next press is a first press.")
    }
}
