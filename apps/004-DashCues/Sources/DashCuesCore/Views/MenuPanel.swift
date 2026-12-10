import AppKit
import SwiftUI

/// The borderless floating panel hosting `MenuPanelView`. Keys without ⌘/⌃/⌥ go to the model first;
/// the panel closes itself when it loses key status.
final class MenuPanel: NSPanel {
    var model: MenuPanelModel?
    var onResignKey: (() -> Void)?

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
           event.charactersIgnoringModifiers == "p" {
            MainActor.assumeIsolated { _ = model?.pinCurrentFilter() }
            return true
        }
        return super.performKeyEquivalent(with: event)
    }

    override func resignKey() {
        super.resignKey()
        if isVisible { onResignKey?() }
    }

    @MainActor
    static func make<Content: View>(model: MenuPanelModel, rootView: Content, size: NSSize) -> MenuPanel {
        let panel = MenuPanel(
            contentRect: NSRect(origin: .zero, size: size),
            styleMask: [.borderless], backing: .buffered, defer: false
        )
        panel.isReleasedWhenClosed = false
        panel.isOpaque = true
        panel.backgroundColor = .windowBackgroundColor
        panel.hasShadow = true
        panel.hidesOnDeactivate = false
        panel.isMovable = false
        panel.level = .statusBar
        panel.collectionBehavior = [.moveToActiveSpace]
        panel.model = model
        panel.onResignKey = { [weak model] in model?.close() }
        panel.contentViewController = NSHostingController(rootView: rootView)
        panel.setContentSize(size)
        return panel
    }
}
