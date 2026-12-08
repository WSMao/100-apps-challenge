import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// 以鍵盤在 Key-Value 表格中移動時,聚焦的欄位要自動捲進可視範圍(與滑鼠點擊一致)。
final class KeyboardScrollRevealTests: XCTestCase {
    @MainActor
    private func focusedCell(in root: NSView?) -> NSView? {
        guard let root else { return nil }
        if root.accessibilityIdentifier() == "key-value.cell-focused" { return root }
        for sub in root.subviews { if let found = focusedCell(in: sub) { return found } }
        return nil
    }

    @MainActor
    private func tableScrollView(in root: NSView?) -> NSScrollView? {
        guard let root else { return nil }
        if let scroll = root as? NSScrollView, scroll.documentView.map({ $0.frame.width > scroll.contentView.bounds.width }) == true {
            return scroll
        }
        for sub in root.subviews { if let found = tableScrollView(in: sub) { return found } }
        return nil
    }

    /// Whether `cell` lies fully inside the visible rect of `scroll` (small tolerance for borders).
    @MainActor
    private func isFullyVisible(_ cell: NSView, in scroll: NSScrollView) -> Bool {
        let cellRect = cell.convert(cell.bounds, to: nil)
        let visible = scroll.contentView.convert(scroll.contentView.bounds, to: nil)
        let tolerance: CGFloat = 4
        return cellRect.minX >= visible.minX - tolerance && cellRect.maxX <= visible.maxX + tolerance
            && cellRect.minY >= visible.minY - tolerance && cellRect.maxY <= visible.maxY + tolerance
    }

    @MainActor
    func testArrowKeysScrollTheFocusedCellFullyIntoView() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-scroll-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let suite = "DashCues.Scroll.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let contentNav = SharedContentNavigation(defaults: defaults)
        let session = KeyValueEditSession(store: store)

        let appID = try store.addApplication(name: "Scroll", bundleIdentifier: "com.example.scroll", symbolName: "terminal")
        try store.setPinned(true, applicationID: appID)
        let sheetID = try store.createSheet(kind: .keyValue, name: "Wide", applicationID: appID)
        for i in 0..<30 {
            try store.saveKeyValueEntry(
                KeyValueEntry(id: "e\(i)", key: "key \(i)", value: "value \(i)"),
                cheatsheetID: sheetID, applicationID: appID
            )
        }
        // Columns are wider than the window, so the table scrolls horizontally as well as vertically.
        try store.updateKeyValueLayout(
            cheatsheetID: sheetID, applicationID: appID,
            keyWidth: 300, valueWidth: 300, tagWidth: 240, showsTagColumn: true
        )
        contentNav.selectSheet(try XCTUnwrap(store.application(id: appID)?.sheets.first { $0.id == sheetID }), for: appID)

        let dashboard = DashboardView(
            store: store, contentNavigation: contentNav, editSession: session,
            onHotKeyChanged: { _ in }, clipboardWriter: { _ in true }
        )
        let hosted = HostedWindow(rootView: dashboard, size: NSSize(width: 760, height: 420))
        defer { hosted.teardown() }
        XCTAssertTrue(hosted.waitUntilDashboardReady())
        let window = hosted.window

        hosted.sendKeyDown(keyCode: 124) // sidebar -> tabs
        XCTAssertTrue(HostedWindow.waitUntil { CmdNInsertTests.hasIdentifier("dashboard.tab-focused", in: window.contentView) })
        hosted.sendKeyDown(keyCode: 125) // tabs -> first row
        XCTAssertTrue(HostedWindow.waitUntil { self.focusedCell(in: window.contentView) != nil })
        let scroll = try XCTUnwrap(tableScrollView(in: window.contentView), "The table's scroll view must exist.")

        // Move right across value and tag: the focused cell must end up fully visible each time.
        for step in 1...2 {
            hosted.sendKeyDown(keyCode: 124)
            XCTAssertTrue(HostedWindow.waitUntil(timeout: 2) {
                guard let cell = self.focusedCell(in: window.contentView) else { return false }
                return self.isFullyVisible(cell, in: scroll)
            }, "After Right arrow #\(step) the focused column must be scrolled fully into view.")
        }
        // Move down far past the first screenful.
        for step in 1...20 {
            hosted.sendKeyDown(keyCode: 125)
            XCTAssertTrue(HostedWindow.waitUntil(timeout: 2) {
                guard let cell = self.focusedCell(in: window.contentView) else { return false }
                return self.isFullyVisible(cell, in: scroll)
            }, "After Down arrow #\(step) the focused row must be scrolled fully into view.")
        }
    }
}
