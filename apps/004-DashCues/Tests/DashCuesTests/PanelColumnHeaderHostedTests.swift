import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// The pinned Key-Value column header in a real hosted window (#232). A simulated mouse drag of the handle was tried
/// but SwiftUI gestures ignore synthetic NSEvents in a non-active test app; the drag maths is covered by `PanelColumnWidthsTests`.
final class PanelColumnHeaderHostedTests: XCTestCase {
    private struct Host: View {
        let application: ShortcutApplication
        let sheet: AppSheet
        @ObservedObject var settings: PanelSettingsStore
        @ObservedObject var content: PanelContentNavigation

        var body: some View {
            PanelSheetContentView(
                application: application, sheet: sheet,
                settings: settings.settings.viewSettings, display: settings.settings,
                content: content, isFocused: false,
                onColumnWidthsChange: { widths in settings.update { $0.setColumnWidths(widths, for: sheet.id) } }
            )
            .panelThemed(settings)
            .frame(width: 900, height: 400)
        }
    }

    private struct Fixture {
        let window: HostedWindow
        let settings: PanelSettingsStore
        let content: PanelContentNavigation
        let kvID: String
        let dir: URL
        @MainActor func teardown() { window.teardown(); try? FileManager.default.removeItem(at: dir) }
    }

    @MainActor
    private func makeFixture(kind: SheetKind = .keyValue, configure: (inout PanelSettings) -> Void = { _ in }) throws -> Fixture {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-colhdr-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let appID = try store.addApplication(name: "Git", bundleIdentifier: "com.example.git", symbolName: "terminal")
        let sheetID = try store.createSheet(kind: kind, name: "S", applicationID: appID)
        if kind == .keyValue {
            for (id, key) in [("e1", "alpha"), ("e2", "beta")] {
                try store.saveKeyValueItem(KeyValueItem(id: id, key: key, value: "v \(key)"), cheatsheetID: sheetID, applicationID: appID)
            }
        } else {
            try store.saveShortcut(ShortcutItem(id: "s1", title: "Commit", keys: ["⌘", "K"]), applicationID: appID, sheetID: sheetID)
        }
        let application = try XCTUnwrap(store.applications.first { $0.id == appID })
        let sheet = try XCTUnwrap(application.sheets.first { $0.id == sheetID })
        let settings = PanelSettingsStore(defaults: nil)
        settings.update(configure)
        let content = PanelContentNavigation()
        let window = HostedWindow(rootView: Host(application: application, sheet: sheet, settings: settings, content: content),
                                  size: NSSize(width: 900, height: 400))
        HostedWindow.drain(0.2)
        return Fixture(window: window, settings: settings, content: content, kvID: sheetID, dir: dir)
    }

    @MainActor
    func testKeyValueSheetShowsThePinnedHeaderWithTagHandleOnlyWhenTheTagColumnShows() throws {
        let plain = try makeFixture(); defer { plain.teardown() }
        XCTAssertTrue(HostedWindow.waitUntil { plain.content.columnHeaderLabels == ["KEY", "VALUE"] })
        XCTAssertEqual(plain.content.columnHeaderLabels, ["KEY", "VALUE"])
        XCTAssertEqual(plain.content.columnHandleLines, [.keyValue])

        let tagged = try makeFixture { $0.showTagColumn = true }; defer { tagged.teardown() }
        XCTAssertTrue(HostedWindow.waitUntil { tagged.content.columnHeaderLabels == ["KEY", "VALUE", "標籤"] })
        XCTAssertEqual(tagged.content.columnHeaderLabels, ["KEY", "VALUE", "標籤"])
        XCTAssertEqual(tagged.content.columnHandleLines, [.keyValue, .valueTag])
        tagged.settings.update { $0.showTagColumn = false }
        XCTAssertTrue(HostedWindow.waitUntil { tagged.content.columnHandleLines == [.keyValue] })
    }

    @MainActor
    func testKeyOnlyAndShortcutSheetsHaveNoDraggableHeader() throws {
        let keyOnly = try makeFixture { $0.keyOnly = true }; defer { keyOnly.teardown() }
        XCTAssertTrue(HostedWindow.waitUntil { keyOnly.content.itemCount == 2 })
        XCTAssertEqual(keyOnly.content.columnHeaderLabels, ["KEY"])
        XCTAssertEqual(keyOnly.content.columnHandleLines, [])

        let shortcuts = try makeFixture(kind: .shortcuts); defer { shortcuts.teardown() }
        XCTAssertTrue(HostedWindow.waitUntil { shortcuts.content.itemCount == 1 })
        XCTAssertNil(shortcuts.content.columnHeaderLabels)
    }
}
