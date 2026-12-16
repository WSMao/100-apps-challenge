import AppKit
import CoreGraphics
import Foundation

/// High-level global input events emitted by `GlobalEventMonitoring`.
public enum GlobalCaptureEvent: Equatable, Sendable {
    /// Cursor moved while the `Option` modifier key is held down.
    case optionHover(point: CGPoint)
    /// User pressed `Option` (used for Highlight + `Option` selection lookup).
    case optionPressed(point: CGPoint)
    /// User pressed a key combination with modifiers (used for customizable global lookup shortcut).
    case keyDown(key: String, modifiers: ShortcutModifiers, point: CGPoint)
}

/// System seam wrapping macOS global event monitoring (`NSEvent.addGlobalMonitorForEvents`).
@MainActor
public protocol GlobalEventMonitoring: AnyObject {
    var isMonitoring: Bool { get }
    func start(handler: @escaping @MainActor (GlobalCaptureEvent) -> Void)
    func stop()
}

/// Live AppKit global event monitor listening for `Option` + Hover, `Option` press,
/// and customizable global keyboard shortcuts across macOS applications.
@MainActor
public final class LiveGlobalEventMonitor: GlobalEventMonitoring {
    private var globalMonitorToken: Any?
    private var localMonitorToken: Any?
    private var wasOptionDown = false

    public var isMonitoring: Bool {
        globalMonitorToken != nil
    }

    public init() {}

    public func start(handler: @escaping @MainActor (GlobalCaptureEvent) -> Void) {
        guard globalMonitorToken == nil else { return }

        let mask: NSEvent.EventTypeMask = [.mouseMoved, .flagsChanged, .keyDown]
        globalMonitorToken = NSEvent.addGlobalMonitorForEvents(matching: mask) { [weak self] event in
            Task { @MainActor [weak self] in
                self?.process(event: event, handler: handler)
            }
        }

        // Also monitor local keyDown/flagsChanged so shortcuts work when Delphin itself is active.
        localMonitorToken = NSEvent.addLocalMonitorForEvents(matching: [.flagsChanged, .keyDown]) { [weak self] event in
            Task { @MainActor [weak self] in
                self?.process(event: event, handler: handler)
            }
            return event
        }
    }

    public func stop() {
        if let token = globalMonitorToken {
            NSEvent.removeMonitor(token)
            globalMonitorToken = nil
        }
        if let token = localMonitorToken {
            NSEvent.removeMonitor(token)
            localMonitorToken = nil
        }
        wasOptionDown = false
    }

    private func process(
        event: NSEvent,
        handler: @escaping @MainActor (GlobalCaptureEvent) -> Void
    ) {
        let point = NSEvent.mouseLocation
        let modifiers = ShortcutModifiers(eventFlags: event.modifierFlags)

        switch event.type {
        case .mouseMoved:
            if modifiers == [.option] {
                handler(.optionHover(point: point))
            }

        case .flagsChanged:
            let isOnlyOptionDown = (modifiers == [.option])
            if isOnlyOptionDown && !wasOptionDown {
                wasOptionDown = true
                handler(.optionPressed(point: point))
            } else if !modifiers.contains(.option) {
                wasOptionDown = false
            }

        case .keyDown:
            guard !modifiers.isEmpty,
                  let key = event.charactersIgnoringModifiers?.lowercased(),
                  key.count == 1 else {
                return
            }
            handler(.keyDown(key: key, modifiers: modifiers, point: point))

        default:
            break
        }
    }
}
