import AppKit
import Foundation

public enum AnswerPanelLayout {
    public static let defaultSize = NSSize(width: 460, height: 340)
    public static let minimumSize = NSSize(width: 360, height: 220)

    public static func centeredFrame(
        panelSize: NSSize,
        inVisibleFrame visibleFrame: NSRect
    ) -> NSRect {
        let clampedWidth = min(panelSize.width, visibleFrame.width)
        let clampedHeight = min(panelSize.height, visibleFrame.height)
        let originX = visibleFrame.origin.x + floor((visibleFrame.width - clampedWidth) / 2.0)
        let originY = visibleFrame.origin.y + floor((visibleFrame.height - clampedHeight) / 2.0)
        return NSRect(
            origin: NSPoint(x: originX, y: originY),
            size: NSSize(width: clampedWidth, height: clampedHeight)
        )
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
public final class AnswerPanel: NSPanel {
    public var onEscapePressed: (() -> Void)?

    public init(contentRect: NSRect) {
        super.init(
            contentRect: contentRect,
            styleMask: [.borderless, .resizable],
            backing: .buffered,
            defer: false
        )

        isFloatingPanel = true
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        hidesOnDeactivate = false
        isMovableByWindowBackground = true
        minSize = AnswerPanelLayout.minimumSize
        isReleasedWhenClosed = false
    }

    public override var canBecomeKey: Bool { true }
    public override var canBecomeMain: Bool { false }

    public override func cancelOperation(_ sender: Any?) {
        onEscapePressed?()
    }

    public override func keyDown(with event: NSEvent) {
        if event.keyCode == 53 {
            onEscapePressed?()
            return
        }
        super.keyDown(with: event)
    }
}
