import XCTest
@testable import DashCuesCore

/// 選單面板的結果產生器:chips + Apps → App → Sheet → 項目階層。
final class PanelResultGeneratorTests: XCTestCase {
    private let gitSheet = KeyValueCheatsheet(id: "git-kv", name: "常用指令", entries: [
        KeyValueEntry(id: "e1", key: "worktree add", value: "git worktree add ../x", tags: ["branch"]),
        KeyValueEntry(id: "e2", key: "status", value: "git status -sb", tags: ["inspect"]),
    ])
    private let gitKeys = ShortcutSheet(id: "git-keys", name: "快捷鍵", shortcuts: [
        ShortcutItem(id: "s1", title: "Commit", keys: ["⌘", "K"], tags: ["save"]),
    ])
    private func apps() -> [ShortcutApplication] {
        [
            ShortcutApplication(id: "git", name: "Git", sheets: [.keyValue(gitSheet), .shortcuts(gitKeys)]),
            ShortcutApplication(id: "vim", name: "Vim", sheets: [
                .keyValue(KeyValueCheatsheet(id: "vim-kv", name: "Motions", entries: [
                    KeyValueEntry(id: "v1", key: "dd", value: "delete line"),
                    KeyValueEntry(id: "v2", key: "yy", value: "yank worktree line"),
                ])),
            ]),
        ]
    }
    private func ids(_ r: PanelSearchResults) -> [String] { r.items.map(\.itemID) }

    func testNoKeywordsYieldsNoResults() {
        XCTAssertTrue(PanelResultGenerator.results(chips: [], applications: apps()).isEmpty)
        XCTAssertTrue(PanelResultGenerator.results(chips: [.app("git")], applications: apps()).isEmpty)
    }

    func testGlobalSearchGroupsByAppAndSheet() {
        let r = PanelResultGenerator.results(chips: [.keyword("worktree")], applications: apps())
        XCTAssertEqual(r.apps.map(\.id), ["git", "vim"])
        XCTAssertEqual(r.apps[0].sheets.map(\.id), ["git-kv"])
        XCTAssertEqual(ids(r), ["e1", "v2"])
    }

    func testAppChipScopesAndSheetChipScopesFurther() {
        let scoped = PanelResultGenerator.results(chips: [.app("vim"), .keyword("worktree")], applications: apps())
        XCTAssertEqual(ids(scoped), ["v2"])
        let sheet = PanelResultGenerator.results(chips: [.app("git"), .sheet("git-keys"), .keyword("o")], applications: apps())
        XCTAssertEqual(ids(sheet), ["s1"])
    }

    func testKeywordsNarrowWithAnd() {
        let r = PanelResultGenerator.results(chips: [.keyword("git"), .keyword("status")], applications: apps())
        XCTAssertEqual(ids(r), ["e2"])
    }

    func testMatchesTitleKeysTagsAndIsCaseInsensitive() {
        XCTAssertEqual(ids(PanelResultGenerator.results(chips: [.keyword("COMMIT")], applications: apps())), ["s1"])
        XCTAssertEqual(ids(PanelResultGenerator.results(chips: [.keyword("⌘K")], applications: apps())), ["s1"])
        XCTAssertEqual(ids(PanelResultGenerator.results(chips: [.keyword("inspect")], applications: apps())), ["e2"])
    }

    func testAppNameAndSheetNameMatchEveryItemBeneath() {
        XCTAssertEqual(ids(PanelResultGenerator.results(chips: [.keyword("vim")], applications: apps())), ["v1", "v2"])
        let sheet = PanelResultGenerator.results(chips: [.keyword("常用")], applications: apps())
        XCTAssertEqual(ids(sheet), ["e1", "e2"])
    }

    func testTagIsReportedOnlyWhenItMatches() {
        let tagHit = PanelResultGenerator.results(chips: [.keyword("branch")], applications: apps())
        XCTAssertEqual(tagHit.items.first?.matchedTags, ["branch"])
        let textHit = PanelResultGenerator.results(chips: [.keyword("status")], applications: apps())
        XCTAssertEqual(textHit.items.first?.matchedTags, [])
    }

    func testItemsCarryCopyableFields() {
        let r = PanelResultGenerator.results(chips: [.keyword("status")], applications: apps())
        XCTAssertEqual(r.items.first?.fields.map(\.text), ["status", "git status -sb"])
    }

    func testHighlightRangesMarkEveryOccurrence() {
        let ranges = SearchHighlight.ranges(of: ["a"], in: "banana")
        XCTAssertEqual(ranges.count, 3)
        XCTAssertTrue(SearchHighlight.tagMatches("Branch", terms: ["ran"]))
        XCTAssertFalse(SearchHighlight.tagMatches("Branch", terms: []))
    }
}
