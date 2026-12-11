import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// /settings overlay: keyboard behaviour in a real hosted MenuPanel.
final class MenuPanelThemeOverlayTests: XCTestCase {
    private final class Counter { var value = 0 }

    @MainActor
    private func run(_ body: (MenuPanel, MenuPanelModel, Counter) throws -> Void) throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-theme-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let suite = "DashCues.SelfTest.\(UUID())"
        let defaults = UserDefaults(suiteName: suite)!
        let closed = Counter()
        let model = MenuPanelModel(store: store, settings: PanelSettingsStore(defaults: defaults), onClose: { closed.value += 1 })
        let panel = MenuPanel.make(model: model, rootView: MenuPanelView(store: store, model: model), size: NSSize(width: 900, height: 600))
        panel.makeKeyAndOrderFront(nil)
        XCTAssertTrue(HostedWindow.waitUntil { panel.firstResponder is NSText })
        defer {
            panel.makeFirstResponder(nil)
            panel.contentViewController = nil
            panel.orderOut(nil); panel.close(); HostedWindow.drain()
            defaults.removePersistentDomain(forName: suite)
            try? FileManager.default.removeItem(at: dir)
        }
        try body(panel, model, closed)
    }

    @MainActor
    private func send(_ panel: MenuPanel, _ keyCode: UInt16, _ characters: String = "") {
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber, context: nil,
            characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: keyCode
        ) else { return }
        NSApp.postEvent(event, atStart: false)
        HostedWindow.drain()
    }

    @MainActor
    func testSettingsOverlayPicksTheThemeByKeyboardAndEscClosesOnlyTheOverlay() throws {
        try run { panel, model, closed in
            send(panel, 44, "/")
            for ch in "settings" { send(panel, 0, String(ch)) }
            XCTAssertTrue(HostedWindow.waitUntil { model.filter.pendingText == "/settings" })
            send(panel, 36)
            XCTAssertTrue(HostedWindow.waitUntil { model.overlay.isOpen })
            XCTAssertEqual(model.overlay.kind, .settings)
            XCTAssertEqual(model.overlay.highlight, 0, "Opens on the current value (system).")
            send(panel, 125)                       // light
            XCTAssertEqual(model.settings.settings.theme, .system, "Moving does not apply.")
            send(panel, 125)                       // dark
            send(panel, 36)
            XCTAssertEqual(model.settings.settings.theme, .dark)
            send(panel, 126); send(panel, 126)
            send(panel, 36)
            XCTAssertEqual(model.settings.settings.theme, .system)
            send(panel, 53)
            XCTAssertFalse(model.overlay.isOpen)
            XCTAssertEqual(closed.value, 0)
        }
    }

    @MainActor
    func testReopeningStartsOnTheCurrentTheme() throws {
        try run { _, model, _ in
            model.settings.update { $0.theme = .dark }
            model.runCommand(.settings)
            XCTAssertEqual(model.overlay.kind, .settings)
            XCTAssertEqual(model.overlay.highlight, 2)
        }
    }
}
