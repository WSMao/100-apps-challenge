import AppKit
import SwiftUI

/// The borderless floating panel hosting `MenuPanelView`. Keys without ⌘/⌃/⌥ go to the model first;
/// the panel closes itself when focus really leaves it (another window or app), but not when focus moves to
/// a window it owns: an alert or sheet it presented, or a child window.
final class MenuPanel: NSPanel {
    var model: MenuPanelModel?
    var onResignKey: (() -> Void)?
    private var deactivationObserver: NSObjectProtocol?

    deinit {
        if let deactivationObserver { NotificationCenter.default.removeObserver(deactivationObserver) }
    }

    /// True while the panel presents its own sheet / alert, has a visible child window or the app runs a modal
    /// window: key status moving there is not a loss of focus.
    private var ownsFocusedWindow: Bool {
        attachedSheet != nil || NSApp.modalWindow != nil || (childWindows ?? []).contains { $0.isVisible }
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown,
           event.modifierFlags.intersection([.command, .control, .option]).isEmpty,
           MainActor.assumeIsolated({ model?.handle(keyCode: event.keyCode) }) == true {
            return
        }
        super.sendEvent(event)
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.type == .keyDown,
           event.modifierFlags.intersection([.command, .control, .option, .shift]) == .command,
           event.charactersIgnoringModifiers == "c",
           MainActor.assumeIsolated({ model?.copyFocusedField() }) == true {
            return true
        }
        if event.type == .keyDown,
           event.modifierFlags.intersection([.command, .control, .option, .shift]) == .command,
           PanelKey.isEnter(event.keyCode),
           MainActor.assumeIsolated({ model?.jumpToFocusedResult() }) == true {
            return true
        }
        if event.type == .keyDown,
           event.modifierFlags.intersection([.command, .control, .option, .shift]) == .command,
           event.charactersIgnoringModifiers == "f",
           MainActor.assumeIsolated({ model?.focusSearchFieldFromShortcut() }) == true {
            return true
        }
        if event.type == .keyDown,
           event.modifierFlags.intersection([.command, .control, .option, .shift]) == .command,
           event.charactersIgnoringModifiers == "p" {
            MainActor.assumeIsolated { _ = model?.pinCurrentFilter() }
            return true
        }
        return super.performKeyEquivalent(with: event)
    }

    override func resignKey() {
        super.resignKey()
        if isVisible, !ownsFocusedWindow { onResignKey?() }
    }

    @MainActor
    static func make<Content: View>(model: MenuPanelModel, rootView: Content, size: NSSize) -> MenuPanel {
        let panel = MenuPanel(
            contentRect: NSRect(origin: .zero, size: size),
            styleMask: [.borderless], backing: .buffered, defer: false
        )
        panel.isReleasedWhenClosed = false
        // Transparent window: the themed root view draws the rounded, bordered panel itself.
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.hidesOnDeactivate = false
        panel.isMovable = false
        panel.level = .statusBar
        panel.collectionBehavior = [.moveToActiveSpace]
        panel.model = model
        panel.onResignKey = { [weak model] in model?.close() }
        // Switching to another app is a real focus loss even while an own sheet keeps key status inside the app.
        panel.deactivationObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didResignActiveNotification, object: nil, queue: .main
        ) { [weak panel] _ in
            guard let panel, panel.isVisible else { return }
            MainActor.assumeIsolated { panel.onResignKey?() }
        }
        panel.contentViewController = NSHostingController(rootView: rootView)
        panel.setContentSize(size)
        return panel
    }
}
