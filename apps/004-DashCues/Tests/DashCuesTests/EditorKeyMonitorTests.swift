import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// The Editor's local key monitor must not outlive its window, otherwise it keeps consuming
/// keys for stale state and makes later hosted tests flaky.
final class EditorKeyMonitorTests: XCTestCase {
    @MainActor
    private func makeEditor() throws -> (EditorView, URL, UserDefaults, String) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-mon-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let suite = "DashCues.Monitor.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        let view = EditorView(
            store: store, contentNavigation: SharedContentNavigation(defaults: defaults),
            editSession: KeyValueEditSession(store: store),
            onHotKeyChanged: { _ in }, clipboardWriter: { _ in true }
        )
        return (view, dir, defaults, suite)
    }

    @MainActor
    func testTeardownRemovesEditorKeyMonitor() throws {
        let (view, dir, defaults, suite) = try makeEditor()
        defer { try? FileManager.default.removeItem(at: dir); defaults.removePersistentDomain(forName: suite) }
        let before = EditorKeyMonitor.liveCount

        let hosted = HostedWindow(rootView: view)
        XCTAssertTrue(HostedWindow.waitUntil { EditorKeyMonitor.liveCount == before + 1 },
                      "Showing the editor installs exactly one key monitor.")
        hosted.teardown()
        XCTAssertTrue(HostedWindow.waitUntil { EditorKeyMonitor.liveCount == before },
                      "Tearing the window down must remove the key monitor (live: \(EditorKeyMonitor.liveCount), expected \(before)).")
    }
}
