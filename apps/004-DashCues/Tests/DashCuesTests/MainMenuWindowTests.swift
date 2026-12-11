import AppKit
import XCTest
@testable import DashCuesCore

/// Main-menu "視窗 > 關閉視窗" (⌘W) closes the dashboard window only (#213).
@MainActor
final class MainMenuWindowTests: XCTestCase {
    private final class Delegate: NSObject, NSWindowDelegate {
        var shouldClose = true
        var asked = 0
        func windowShouldClose(_ sender: NSWindow) -> Bool { asked += 1; return shouldClose }
    }

    /// NSMenuItem.target is weak: keep the actions alive for the test.
    private var actions: WindowMenuActions?

    private func menu(dashboard: NSWindow?, key: NSWindow? = nil) -> NSMenu {
        let actions = WindowMenuActions(dashboardWindow: { dashboard }, keyWindow: { key })
        self.actions = actions
        return MainMenu.make(windowActions: actions)
    }

    private func makeWindow() -> NSWindow {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 300, height: 200),
                              styleMask: [.titled, .closable], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.makeKeyAndOrderFront(nil)
        return window
    }

    private func closeItem(_ menu: NSMenu) throws -> NSMenuItem {
        let windowMenu = try XCTUnwrap(menu.items.first { $0.submenu?.title == MainMenu.windowMenuTitle }?.submenu)
        return try XCTUnwrap(windowMenu.items.first { $0.title == MainMenu.closeWindowTitle })
    }

    func testWindowMenuHasCloseWindowWithCommandW() throws {
        let mainMenu = menu(dashboard: nil)
        let item = try closeItem(mainMenu)
        XCTAssertEqual(item.keyEquivalent, "w")
        XCTAssertEqual(item.keyEquivalentModifierMask, .command)
    }

    func testCloseWindowClosesTheDashboardThroughPerformClose() throws {
        let dashboard = makeWindow()
        let delegate = Delegate()
        dashboard.delegate = delegate
        defer { dashboard.delegate = nil; dashboard.close() }
        let item = try closeItem(menu(dashboard: dashboard, key: dashboard))
        _ = item.target?.perform(item.action, with: item)
        XCTAssertEqual(delegate.asked, 1, "performClose asks the window delegate (unsaved-edit prompt).")
        XCTAssertFalse(dashboard.isVisible)
    }

    func testDelegateCanVetoTheClose() throws {
        let dashboard = makeWindow()
        let delegate = Delegate()
        delegate.shouldClose = false
        dashboard.delegate = delegate
        defer { dashboard.delegate = nil; dashboard.close() }
        let item = try closeItem(menu(dashboard: dashboard, key: dashboard))
        _ = item.target?.perform(item.action, with: item)
        XCTAssertTrue(dashboard.isVisible, "An unsaved-edit prompt that cancels keeps the window.")
    }

    func testCloseWindowLeavesMenuPanelAndPinnedWindowsAlone() throws {
        let dashboard = makeWindow()
        let pinned = PinnedFilterPanel(contentRect: NSRect(x: 0, y: 0, width: 200, height: 200),
                                       styleMask: [.titled, .closable], backing: .buffered, defer: false)
        pinned.isReleasedWhenClosed = false
        pinned.makeKeyAndOrderFront(nil)
        let panel = MenuPanel(contentRect: NSRect(x: 0, y: 0, width: 200, height: 200),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        panel.isReleasedWhenClosed = false
        panel.makeKeyAndOrderFront(nil)
        defer { dashboard.close(); pinned.close(); panel.close() }

        for key in [pinned as NSWindow, panel] {
            let item = try closeItem(menu(dashboard: dashboard, key: key))
            _ = item.target?.perform(item.action, with: item)
            XCTAssertTrue(dashboard.isVisible, "⌘W while another DashCues window has focus does nothing.")
            XCTAssertTrue(pinned.isVisible)
            XCTAssertTrue(panel.isVisible)
        }
    }

    func testCloseWindowWithoutDashboardIsANoOp() throws {
        let item = try closeItem(menu(dashboard: nil))
        _ = item.target?.perform(item.action, with: item)
    }
}
