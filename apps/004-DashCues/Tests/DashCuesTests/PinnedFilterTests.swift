import XCTest
@testable import DashCuesCore

/// 釘選視窗的純邏輯:PinnedFilter(canPin、標題、鍵值)與即時結果計算。
final class PinnedFilterTests: XCTestCase {
    private func apps(extraEntry: Bool = false) -> [ShortcutApplication] {
        var entries = [
            KeyValueEntry(id: "e1", key: "worktree add", value: "git worktree add ../x", tags: ["branch"]),
            KeyValueEntry(id: "e2", key: "status", value: "git status -sb"),
        ]
        if extraEntry { entries.append(KeyValueEntry(id: "e3", key: "worktree list", value: "git worktree list")) }
        return [
            ShortcutApplication(id: "git", name: "Git", sheets: [
                .keyValue(KeyValueCheatsheet(id: "git-kv", name: "常用指令", entries: entries)),
                .shortcuts(ShortcutSheet(id: "git-keys", name: "快捷鍵", shortcuts: [
                    ShortcutItem(id: "s1", title: "Commit", keys: ["⌘", "K"]),
                ])),
            ]),
            ShortcutApplication(id: "vim", name: "Vim", sheets: [
                .keyValue(KeyValueCheatsheet(id: "vim-kv", name: "Motions", entries: [
                    KeyValueEntry(id: "v1", key: "dd", value: "delete line"),
                ])),
            ]),
        ]
    }

    // MARK: canPin / construction

    func testNoChipsCannotBePinned() {
        XCTAssertFalse(PinnedFilter.canPin(chips: []))
        XCTAssertNil(PinnedFilter(chips: []))
    }

    func testAnyChipCanBePinned() {
        XCTAssertTrue(PinnedFilter.canPin(chips: [.app("git")]))
        XCTAssertNotNil(PinnedFilter(chips: [.keyword("worktree")]))
    }

    func testPinnedAppIsAnAppChipOnlyFilter() {
        XCTAssertEqual(PinnedFilter(applicationID: "git").chips, [.app("git")])
    }

    // MARK: identity

    func testSameChipsAreTheSameKeyAndKeywordWhitespaceIsNormalized() {
        let a = PinnedFilter(chips: [.app("git"), .sheet("git-kv"), .keyword("worktree")])
        let b = PinnedFilter(chips: [.app("git"), .sheet("git-kv"), .keyword("  worktree ")])
        XCTAssertEqual(a, b)
        XCTAssertEqual(Set([a!, b!]).count, 1)
        XCTAssertNotEqual(a, PinnedFilter(chips: [.app("git"), .keyword("worktree")]))
    }

    // MARK: title

    func testTitleShowsAppSheetAndQuotedKeywords() {
        let filter = PinnedFilter(chips: [.app("git"), .sheet("git-kv"), .keyword("worktree")])!
        XCTAssertEqual(filter.title(applications: apps()), "Git › 常用指令 › \"worktree\"")
    }

    func testTitleOfAppOnlyAndKeywordOnlyAndMultipleKeywords() {
        XCTAssertEqual(PinnedFilter(applicationID: "vim").title(applications: apps()), "Vim")
        XCTAssertEqual(PinnedFilter(chips: [.keyword("a"), .keyword("b")])!.title(applications: apps()), "\"a\" › \"b\"")
    }

    func testTitleFallsBackToIDsForDeletedAppsAndSheets() {
        XCTAssertEqual(PinnedFilter(chips: [.app("gone"), .sheet("s")])!.title(applications: apps()), "gone › s")
    }

    // MARK: live results

    private func ids(_ r: PanelSearchResults) -> [String] { r.items.map(\.itemID) }

    func testAppOnlyFilterShowsEveryItemOfTheApp() {
        XCTAssertEqual(ids(PinnedFilter(applicationID: "git").results(applications: apps())), ["e1", "e2", "s1"])
    }

    func testSheetChipScopesAndKeywordsNarrow() {
        let sheet = PinnedFilter(chips: [.app("git"), .sheet("git-keys")])!
        XCTAssertEqual(ids(sheet.results(applications: apps())), ["s1"])
        let kw = PinnedFilter(chips: [.app("git"), .sheet("git-kv"), .keyword("worktree")])!
        XCTAssertEqual(ids(kw.results(applications: apps())), ["e1"])
    }

    func testKeywordOnlyFilterSearchesEverywhere() {
        let f = PinnedFilter(chips: [.keyword("line")])!
        XCTAssertEqual(ids(f.results(applications: apps())), ["v1"])
    }

    func testResultsAreRecomputedFromCurrentDataNotASnapshot() {
        let f = PinnedFilter(chips: [.app("git"), .sheet("git-kv"), .keyword("worktree")])!
        XCTAssertEqual(ids(f.results(applications: apps())), ["e1"])
        XCTAssertEqual(ids(f.results(applications: apps(extraEntry: true))), ["e1", "e3"])
        XCTAssertTrue(f.results(applications: []).isEmpty)
    }
}
