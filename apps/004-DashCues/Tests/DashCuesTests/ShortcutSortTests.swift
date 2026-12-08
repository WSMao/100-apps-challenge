import XCTest
@testable import DashCuesCore

/// 快捷鍵 sheet 的「依標籤排序」:與 Key-Value 一致的衍生檢視,不改變儲存順序。
final class ShortcutSortTests: XCTestCase {
    private func item(_ id: String, _ tags: [String] = []) -> ShortcutItem {
        ShortcutItem(id: id, title: id, keys: ["⌘A"], tags: tags)
    }

    @MainActor
    private func makeStore() throws -> (ShortcutStore, URL, URL) {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-scsort-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let url = directory.appendingPathComponent("shortcuts.json")
        return (try ShortcutStore(storageURL: url), url, directory)
    }

    func testGroupsFollowLibraryOrderUseFirstTagAndPutUntaggedLast() {
        let items = [item("a", ["Docker", "Git"]), item("b"), item("c", ["Git"]), item("d", ["Docker"])]
        let groups = ShortcutGrouping.groups(items: items, library: ["Git", "Docker"])
        XCTAssertEqual(groups.map(\.title), ["Git", "Docker", "未分類"])
        XCTAssertEqual(groups.map { $0.items.map(\.id) }, [["c"], ["a", "d"], ["b"]])
    }

    func testNewItemInheritsAnchorsFirstTag() {
        let items = [item("a", ["Git", "Docker"]), item("b")]
        XCTAssertEqual(ShortcutGrouping.tagsForNewItem(after: "a", in: items), ["Git"])
        XCTAssertEqual(ShortcutGrouping.tagsForNewItem(after: "b", in: items), [])
        XCTAssertEqual(ShortcutGrouping.tagsForNewItem(after: nil, in: items), [])
    }

    func testLegacyShortcutSheetDecodesWithSortNone() throws {
        let json = #"{"type":"shortcuts","id":"s","name":"快捷鍵","shortcuts":[]}"#
        let sheet = try JSONDecoder().decode(AppSheet.self, from: Data(json.utf8))
        guard case .shortcuts(let decoded) = sheet else { return XCTFail("expected shortcuts sheet") }
        XCTAssertEqual(decoded.sort, .none)
    }

    @MainActor
    func testSortIsStoredPerShortcutSheetAndSurvivesReopenWithoutReorderingItems() throws {
        let (store, url, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "A", bundleIdentifier: "com.example.a", symbolName: "terminal")
        let sheetID = try XCTUnwrap(store.application(id: appID)?.sheets.first?.id)
        try store.saveShortcut(item("x", ["Git"]), applicationID: appID, sheetID: sheetID)
        try store.saveShortcut(item("y"), applicationID: appID, sheetID: sheetID)

        try store.updateShortcutSheetSort(.tag, sheetID: sheetID, applicationID: appID)

        let reopened = try ShortcutStore(storageURL: url)
        guard case .shortcuts(let sheet) = try XCTUnwrap(reopened.application(id: appID)?.sheets.first) else {
            return XCTFail("expected shortcuts sheet")
        }
        XCTAssertEqual(sheet.sort, .tag)
        XCTAssertEqual(sheet.shortcuts.map(\.id), ["x", "y"], "Sorting is a view only; storage order is unchanged.")
    }

    @MainActor
    func testListModelShowsGroupedOrderAndNewRowInheritsAnchorsTag() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }
        let appID = try store.addApplication(name: "A", bundleIdentifier: "com.example.a", symbolName: "terminal")
        let sheetID = try XCTUnwrap(store.application(id: appID)?.sheets.first?.id)
        for shortcut in [item("a", ["Docker"]), item("b"), item("c", ["Git"]), item("d", ["Docker"])] {
            try store.saveShortcut(shortcut, applicationID: appID, sheetID: sheetID)
        }
        // Library order decides group order: Git before Docker.
        let app = try XCTUnwrap(store.application(id: appID))
        try store.updateApplicationDetails(
            id: appID, name: app.name, bundleIdentifier: app.bundleIdentifier, symbolName: app.symbolName,
            tagEdits: [TagEdit(original: "Git", name: "Git"), TagEdit(original: "Docker", name: "Docker")]
        )
        let model = ShortcutListModel(store: store, applicationID: appID, sheetID: sheetID)
        XCTAssertEqual(model.rows.map(\.id), ["a", "b", "c", "d"], "Without sorting, rows keep the stored order.")
        XCTAssertNil(model.groups)

        try store.updateShortcutSheetSort(.tag, sheetID: sheetID, applicationID: appID)
        XCTAssertEqual(model.rows.map(\.id), ["c", "a", "d", "b"])
        XCTAssertEqual(model.groups?.map(\.title), ["Git", "Docker", "未分類"])

        model.selectAndScroll(to: "a")
        model.addNew()
        let pending = try XCTUnwrap(model.rows.first { $0.title.isEmpty })
        XCTAssertEqual(pending.tags, ["Docker"], "A new row takes the anchor's first tag so it lands in the anchor's group.")
        let order = model.rows.map(\.id)
        XCTAssertEqual(order.firstIndex(of: pending.id), order.firstIndex(of: "a").map { $0 + 1 })
    }
}
