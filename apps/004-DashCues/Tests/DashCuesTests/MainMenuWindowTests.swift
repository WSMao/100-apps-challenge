import AppKit
import XCTest
@testable import DashCuesCore

/// Main-menu "視窗 > 關閉視窗" (⌘W) closes the Editor only (#213).
@MainActor
final class MainMenuWindowTests: XCTestCase {
    private final class Delegate: NSObject, NSWindowDelegate {
        var shouldClose = true
        var asked = 0
        func windowShouldClose(_ sender: NSWindow) -> Bool { asked += 1; return shouldClose }
    }

    /// NSMenuItem.target is weak: keep the actions alive for the test.
    private var actions: WindowMenuActions?

    private func menu(editor: NSWindow?, key: NSWindow? = nil) -> NSMenu {
        let actions = WindowMenuActions(editorWindow: { editor }, keyWindow: { key })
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
        let mainMenu = menu(editor: nil)
        let item = try closeItem(mainMenu)
        XCTAssertEqual(item.keyEquivalent, "w")
        XCTAssertEqual(item.keyEquivalentModifierMask, .command)
    }

    func testCloseWindowClosesTheEditorThroughPerformClose() throws {
        let editor = makeWindow()
        let delegate = Delegate()
        editor.delegate = delegate
        defer { editor.delegate = nil; editor.close() }
        let item = try closeItem(menu(editor: editor, key: editor))
        _ = item.target?.perform(item.action, with: item)
        XCTAssertEqual(delegate.asked, 1, "performClose asks the window delegate (unsaved-edit prompt).")
        XCTAssertFalse(editor.isVisible)
    }

    func testDelegateCanVetoTheClose() throws {
        let editor = makeWindow()
        let delegate = Delegate()
        delegate.shouldClose = false
        editor.delegate = delegate
        defer { editor.delegate = nil; editor.close() }
        let item = try closeItem(menu(editor: editor, key: editor))
        _ = item.target?.perform(item.action, with: item)
        XCTAssertTrue(editor.isVisible, "An unsaved-edit prompt that cancels keeps the window.")
    }

    func testCloseWindowLeavesMenuPanelAndPinnedWindowsAlone() throws {
        let editor = makeWindow()
        let pinned = PinnedFilterPanel(contentRect: NSRect(x: 0, y: 0, width: 200, height: 200),
                                       styleMask: [.titled, .closable], backing: .buffered, defer: false)
        pinned.isReleasedWhenClosed = false
        pinned.makeKeyAndOrderFront(nil)
        let panel = MenuPanel(contentRect: NSRect(x: 0, y: 0, width: 200, height: 200),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        panel.isReleasedWhenClosed = false
        panel.makeKeyAndOrderFront(nil)
        defer { editor.close(); pinned.close(); panel.close() }

        for key in [pinned as NSWindow, panel] {
            let item = try closeItem(menu(editor: editor, key: key))
            _ = item.target?.perform(item.action, with: item)
            XCTAssertTrue(editor.isVisible, "⌘W while another DashCues window has focus does nothing.")
            XCTAssertTrue(pinned.isVisible)
            XCTAssertTrue(panel.isVisible)
        }
    }

    func testCloseWindowWithoutEditorIsANoOp() throws {
        let item = try closeItem(menu(editor: nil))
        _ = item.target?.perform(item.action, with: item)
    }
}
