import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// 搜尋結果要讓人看得出「因為標籤而被找到」:有標籤時顯示標籤欄,命中的標籤高亮。
final class SearchTagMatchTests: XCTestCase {
    @MainActor
    private func makeResults(query: String, entries: [KeyValueEntry]) throws -> (HostedWindow, () -> Void) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-tagsearch-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let appID = try store.addApplication(name: "Tags", bundleIdentifier: "com.example.tags", symbolName: "terminal")
        let sheetID = try store.createSheet(kind: .keyValue, name: "Sheet", applicationID: appID)
        for entry in entries {
            try store.saveKeyValueEntry(entry, cheatsheetID: sheetID, applicationID: appID)
        }
        let application = try XCTUnwrap(store.application(id: appID))
        let view = SheetSearchResultsView(
            application: application, query: query, store: store, clipboardWriter: { _ in true },
            onCopySuccess: { _ in }, onJumpToKeyValue: { _, _ in }, onJumpToShortcut: { _, _ in }
        )
        let hosted = HostedWindow(rootView: view, size: NSSize(width: 800, height: 400))
        return (hosted, { hosted.teardown(); try? FileManager.default.removeItem(at: dir) })
    }

    @MainActor
    func testTagMatchShowsTagColumnWithRowTags() throws {
        let (hosted, cleanup) = try makeResults(query: "工作", entries: [
            KeyValueEntry(id: "e1", key: "VPN 位址", value: "10.0.0.1", tags: ["工作"]),
            KeyValueEntry(id: "e2", key: "週報", value: "連結", tags: ["個人"]),
        ])
        defer { cleanup() }
        XCTAssertTrue(HostedWindow.waitUntil {
            CmdNInsertTests.hasIdentifier("sheet.search-tags.e1", in: hosted.window.contentView)
        }, "A row found through its tag must show that tag.")
    }

    @MainActor
    func testNoTagColumnWhenNoResultHasTags() throws {
        let (hosted, cleanup) = try makeResults(query: "VPN", entries: [
            KeyValueEntry(id: "e1", key: "VPN 位址", value: "10.0.0.1"),
        ])
        defer { cleanup() }
        XCTAssertTrue(HostedWindow.waitUntil {
            CmdNInsertTests.hasIdentifier("sheet.search-jump.key-value.e1", in: hosted.window.contentView)
        })
        XCTAssertFalse(CmdNInsertTests.hasIdentifier("sheet.search-tags.e1", in: hosted.window.contentView))
    }
}
