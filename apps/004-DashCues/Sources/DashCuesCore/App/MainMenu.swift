import AppKit

/// Target of the "關閉視窗" (⌘W) menu item: closes only the main dashboard window, through `performClose`
/// so the window's own "unsaved edits" prompt still applies. The menu panel, pinned windows and the app
/// itself (which stays in the menu bar) are not affected.
@MainActor
final class WindowMenuActions: NSObject {
    private let dashboardWindow: () -> NSWindow?
    private let keyWindow: () -> NSWindow?

    init(dashboardWindow: @escaping () -> NSWindow?, keyWindow: @escaping () -> NSWindow? = { NSApp.keyWindow }) {
        self.dashboardWindow = dashboardWindow
        self.keyWindow = keyWindow
    }

    @objc func closeDashboardWindow(_ sender: Any?) {
        guard let window = dashboardWindow() else { return }
        // ⌘W typed while the menu panel or a pinned window has focus must leave the dashboard alone.
        if let key = keyWindow(), key !== window, key is MenuPanel || key is PinnedFilterPanel { return }
        window.performClose(sender)
    }
}

enum MainMenu {
    static let windowMenuTitle = "視窗"
    static let closeWindowTitle = "關閉視窗"

    @MainActor
    static func make(windowActions: WindowMenuActions) -> NSMenu {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "結束 DashCues", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu
        mainMenu.addItem(appMenuItem)

        let editMenuItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu
        mainMenu.addItem(editMenuItem)

        let windowMenuItem = NSMenuItem()
        let windowMenu = NSMenu(title: windowMenuTitle)
        let close = NSMenuItem(title: closeWindowTitle, action: #selector(WindowMenuActions.closeDashboardWindow(_:)), keyEquivalent: "w")
        close.target = windowActions
        windowMenu.addItem(close)
        windowMenuItem.submenu = windowMenu
        mainMenu.addItem(windowMenuItem)
        return mainMenu
    }
}
