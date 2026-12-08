import XCTest
@testable import DashCuesCore

/// 在標籤選擇器直接輸入文字即可建立並套用標籤;儲存時一併加入 App 標籤庫(與快捷鍵共用)。
final class KeyValueTagInputTests: XCTestCase {
    @MainActor
    private func makeFixture(showsTagColumn: Bool = true) throws -> (ShortcutStore, KeyValueEditSession, String, String, URL) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-taginput-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let appID = try store.addApplication(name: "A", bundleIdentifier: "com.example.a", symbolName: "terminal")
        let sheetID = try store.createSheet(kind: .keyValue, name: "KV", applicationID: appID)
        if showsTagColumn {
            try store.updateKeyValueLayout(cheatsheetID: sheetID, applicationID: appID, showsTagColumn: true)
        }
        let entry = KeyValueEntry(id: "e1", key: "k", value: "v")
        try store.saveKeyValueEntry(entry, cheatsheetID: sheetID, applicationID: appID)
        let session = KeyValueEditSession(store: store)
        session.begin(entry: entry, column: .tag, cheatsheetID: sheetID, applicationID: appID)
        return (store, session, appID, sheetID, dir)
    }

    @MainActor
    func testTypingANewTagAppliesItAndSavingAddsItToTheAppLibrary() throws {
        let (store, session, appID, sheetID, dir) = try makeFixture()
        defer { try? FileManager.default.removeItem(at: dir) }
        XCTAssertFalse(store.application(id: appID)?.tags.contains("Docker") ?? true)

        XCTAssertTrue(session.addOrCreateTag("  Docker "))
        XCTAssertEqual(session.draftTags, ["Docker"])
        XCTAssertTrue(session.save())

        let app = try XCTUnwrap(store.application(id: appID))
        XCTAssertEqual(app.keyValueCheatsheets.first { $0.id == sheetID }?.entries.first?.tags, ["Docker"])
        XCTAssertTrue(app.tags.contains("Docker"), "The shared library (also used by shortcut sheets) gains the new tag.")
    }

    @MainActor
    func testTypingAnExistingTagIgnoringCaseReusesTheLibrarySpelling() throws {
        let (store, session, appID, _, dir) = try makeFixture()
        defer { try? FileManager.default.removeItem(at: dir) }
        try store.saveShortcut(ShortcutItem(title: "s", keys: ["⌘A"], tags: ["Git"]), applicationID: appID)
        XCTAssertTrue(session.addOrCreateTag("git"))
        XCTAssertEqual(session.draftTags, ["Git"])
        XCTAssertTrue(session.save())
        XCTAssertEqual(store.application(id: appID)?.tags.filter { TagList.key($0) == "git" }.count, 1)
    }

    @MainActor
    func testBlankDuplicateAndHiddenColumnInputsAreRejected() throws {
        let (_, session, _, _, dir) = try makeFixture()
        defer { try? FileManager.default.removeItem(at: dir) }
        XCTAssertFalse(session.addOrCreateTag("   "))
        XCTAssertTrue(session.addOrCreateTag("Work"))
        XCTAssertFalse(session.addOrCreateTag("work"), "A tag already on the entry is not added twice.")
        XCTAssertEqual(session.draftTags, ["Work"])

        let (_, hidden, _, _, dir2) = try makeFixture(showsTagColumn: false)
        defer { try? FileManager.default.removeItem(at: dir2) }
        XCTAssertFalse(hidden.addOrCreateTag("Nope"), "Tags can only be edited while the tag column is shown.")
    }
}
