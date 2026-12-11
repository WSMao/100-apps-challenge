import XCTest
@testable import DashCuesCore

/// 指令(slash command)解析與篩選:純值型別。
final class SlashCommandTests: XCTestCase {
    func testCommandModeOnlyWhenTextStartsWithSlash() {
        XCTAssertTrue(SlashCommandParser.isCommandMode("/"))
        XCTAssertTrue(SlashCommandParser.isCommandMode("/wi"))
        XCTAssertFalse(SlashCommandParser.isCommandMode(""))
        XCTAssertFalse(SlashCommandParser.isCommandMode("git/"))
        XCTAssertFalse(SlashCommandParser.isCommandMode(" /window"))
    }

    func testBareSlashListsAllAvailableCommands() {
        XCTAssertEqual(SlashCommandParser.matches(for: "/"), [.window, .apps, .sort, .view, .pin, .settings])
    }

    func testTypingFiltersByPrefixCaseInsensitively() {
        XCTAssertEqual(SlashCommandParser.matches(for: "/wi"), [.window])
        XCTAssertEqual(SlashCommandParser.matches(for: "/AP"), [.apps])
        XCTAssertEqual(SlashCommandParser.matches(for: "/zzz"), [])
    }

    func testNonCommandTextHasNoMatches() {
        XCTAssertEqual(SlashCommandParser.matches(for: "window"), [])
    }

    func testCommandNamesAreRegisteredForLaterTickets() {
        XCTAssertEqual(Set(SlashCommand.allCases.map(\.name)), ["window", "apps", "sort", "view", "pin", "settings"])
        XCTAssertTrue(SlashCommand.sort.isAvailable, "#206 enables /sort and /view.")
        XCTAssertTrue(SlashCommand.pin.isAvailable, "#207 enables /pin.")
        XCTAssertEqual(SlashCommandParser.matches(for: "/sort"), [.sort])
    }

    func testHighlightIndexIsClamped() {
        XCTAssertEqual(SlashCommandParser.clampedIndex(5, count: 2), 1)
        XCTAssertEqual(SlashCommandParser.clampedIndex(-1, count: 2), 0)
        XCTAssertEqual(SlashCommandParser.clampedIndex(0, count: 0), 0)
    }
}
