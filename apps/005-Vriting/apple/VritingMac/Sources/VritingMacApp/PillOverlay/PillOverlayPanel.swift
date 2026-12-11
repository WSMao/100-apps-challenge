import AppKit
import Foundation

public enum PillOverlayLayout {
    public static func bottomCenterFrame(
        panelSize: NSSize,
        inVisibleFrame visibleFrame: NSRect,
        bottomMargin: CGFloat = 28
    ) -> NSRect {
        let originX = visibleFrame.origin.x + floor((visibleFrame.width - panelSize.width) / 2.0)
        let originY = visibleFrame.origin.y + bottomMargin
        return NSRect(origin: NSPoint(x: originX, y: originY), size: panelSize)
    }

    @MainActor
    public static func activeScreenVisibleFrame() -> NSRect {
        let mouseLocation = NSEvent.mouseLocation
        let screen = NSScreen.screens.first(where: { NSMouseInRect(mouseLocation, $0.frame, false) })
            ?? NSScreen.main
            ?? NSScreen.screens.first
        return screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    }
}

@MainActor
public final class PillOverlayPanel: NSPanel {
    public init(contentRect: NSRect) {
        super.init(
            contentRect: contentRect,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )

        isFloatingPanel = true
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        hidesOnDeactivate = false
        isMovableByWindowBackground = false
        becomesKeyOnlyIfNeeded = true
        acceptsMouseMovedEvents = true
    }

    public override var canBecomeKey: Bool { false }
    public override var canBecomeMain: Bool { false }
}
