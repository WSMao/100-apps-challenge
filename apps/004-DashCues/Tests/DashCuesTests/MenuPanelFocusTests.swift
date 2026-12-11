import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// 面板失去焦點時關閉;但焦點移到面板自己的警示/sheet/子視窗時不關閉。
final class MenuPanelFocusTests: XCTestCase {
    private final class Counter { var value = 0 }

    @MainActor
    private func makePanel(closed: Counter) throws -> (MenuPanel, MenuPanelModel, URL) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-focus-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let store = try ShortcutStore(storageURL: dir.appendingPathComponent("shortcuts.json"))
        let model = MenuPanelModel(store: store, onClose: { closed.value += 1 })
        let panel = MenuPanel.make(model: model, rootView: MenuPanelView(store: store, model: model),
                                   size: NSSize(width: 700, height: 500))
        panel.makeKeyAndOrderFront(nil)
        XCTAssertTrue(HostedWindow.waitUntil { panel.firstResponder is NSText })
        return (panel, model, dir)
    }

    @MainActor
    private func teardown(_ panel: MenuPanel, _ dir: URL) {
        if let sheet = panel.attachedSheet { panel.endSheet(sheet) }
        for child in panel.childWindows ?? [] { panel.removeChildWindow(child); child.close() }
        panel.makeFirstResponder(nil)
        panel.contentViewController = nil
        panel.orderOut(nil)
        panel.close()
        HostedWindow.drain()
        try? FileManager.default.removeItem(at: dir)
    }

    private func plainWindow() -> NSWindow {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 200, height: 100),
                              styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        return window
    }

    @MainActor
    func testRealFocusLossClosesThePanel() throws {
        let closed = Counter()
        let (panel, _, dir) = try makePanel(closed: closed)
        defer { teardown(panel, dir) }
        panel.resignKey()
        XCTAssertEqual(closed.value, 1)
    }

    @MainActor
    func testFocusLossWithSettingsOverlayOpenStillClosesThePanel() throws {
        let closed = Counter()
        let (panel, model, dir) = try makePanel(closed: closed)
        defer { teardown(panel, dir) }
        model.runCommand(.sort)
        XCTAssertTrue(model.overlay.isOpen)
        panel.resignKey()
        XCTAssertEqual(closed.value, 1, "The in-panel overlay is not a separate window: losing focus still closes.")
    }

    @MainActor
    func testFocusMovingToAnAttachedSheetDoesNotClosePanel() throws {
        let closed = Counter()
        let (panel, _, dir) = try makePanel(closed: closed)
        defer { teardown(panel, dir) }
        let sheet = plainWindow()
        panel.beginSheet(sheet)
        HostedWindow.drain(0.1)
        XCTAssertNotNil(panel.attachedSheet)
        panel.resignKey()
        XCTAssertEqual(closed.value, 0, "An alert/sheet raised by the panel must not close it.")
        panel.endSheet(sheet)
        HostedWindow.drain()
        panel.resignKey()
        XCTAssertEqual(closed.value, 1, "Once the sheet is gone, losing focus closes again.")
    }

    @MainActor
    func testFocusMovingToAChildWindowDoesNotClosePanel() throws {
        let closed = Counter()
        let (panel, _, dir) = try makePanel(closed: closed)
        defer { teardown(panel, dir) }
        let child = plainWindow()
        panel.addChildWindow(child, ordered: .above)
        child.makeKeyAndOrderFront(nil)
        HostedWindow.drain(0.1)
        panel.resignKey()
        XCTAssertEqual(closed.value, 0)
    }

    @MainActor
    func testApplicationDeactivationClosesEvenWithASheetAttached() throws {
        let closed = Counter()
        let (panel, _, dir) = try makePanel(closed: closed)
        defer { teardown(panel, dir) }
        let sheet = plainWindow()
        panel.beginSheet(sheet)
        HostedWindow.drain(0.1)
        NotificationCenter.default.post(name: NSApplication.didResignActiveNotification, object: NSApp)
        XCTAssertEqual(closed.value, 1, "Switching to another app is real focus loss, sheet or not.")
    }
}
