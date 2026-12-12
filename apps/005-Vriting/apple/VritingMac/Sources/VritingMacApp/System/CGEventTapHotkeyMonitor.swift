import AppKit
import ApplicationServices
import CoreKit
import Foundation

public enum KeyCodeDisplayMapper {
    private static let knownKeys: [UInt16: String] = [
        0: "A", 1: "S", 2: "D", 3: "F", 4: "H", 5: "G", 6: "Z", 7: "X", 8: "C", 9: "V",
        11: "B", 12: "Q", 13: "W", 14: "E", 15: "R", 16: "Y", 17: "T", 18: "1", 19: "2",
        20: "3", 21: "4", 22: "6", 23: "5", 24: "=", 25: "9", 26: "7", 27: "-", 28: "8",
        29: "0", 30: "]", 31: "O", 32: "U", 33: "[", 34: "I", 35: "P", 36: "Return",
        37: "L", 38: "J", 39: "'", 40: "K", 41: ";", 42: "\\", 43: ",", 44: "/", 45: "N",
        46: "M", 47: ".", 48: "Tab", 49: "Space", 50: "`", 51: "Delete", 53: "Esc",
        96: "F5", 97: "F6", 98: "F7", 99: "F3", 100: "F8", 101: "F9", 103: "F11",
        109: "F10", 111: "F12", 118: "F4", 120: "F2", 122: "F1"
    ]

    public static let functionKeyCodes: Set<UInt16> = [
        122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111
    ]

    public static func isFunctionKey(_ keyCode: UInt16) -> Bool {
        functionKeyCodes.contains(keyCode)
    }

    public static func label(for keyCode: UInt16, fallbackCharacters: String? = nil) -> String {
        if let mapped = knownKeys[keyCode] {
            return mapped
        }
        if let chars = fallbackCharacters?.trimmingCharacters(in: .whitespacesAndNewlines), !chars.isEmpty {
            return chars.uppercased()
        }
        return "Key(\(keyCode))"
    }

    public static func modifiers(from flags: NSEvent.ModifierFlags) -> ShortcutModifiers {
        var result: ShortcutModifiers = []
        if flags.contains(.command) { result.insert(.command) }
        if flags.contains(.option) { result.insert(.option) }
        if flags.contains(.control) { result.insert(.control) }
        if flags.contains(.shift) { result.insert(.shift) }
        if flags.contains(.function) { result.insert(.fn) }
        return result
    }

    public static func modifiers(from flags: CGEventFlags) -> ShortcutModifiers {
        var result: ShortcutModifiers = []
        if flags.contains(.maskCommand) { result.insert(.command) }
        if flags.contains(.maskAlternate) { result.insert(.option) }
        if flags.contains(.maskControl) { result.insert(.control) }
        if flags.contains(.maskShift) { result.insert(.shift) }
        if flags.contains(.maskSecondaryFn) { result.insert(.fn) }
        return result
    }
}

@MainActor
public final class CGEventTapHotkeyMonitor {
    private var matcher: GlobalShortcutMatcher
    private var activeRecordingModeProvider: () -> SessionMode?
    private var onToggleMode: @MainActor (SessionMode) -> Void
    private var onStopActive: @MainActor () -> Void
    private var onCancel: @MainActor () -> Void

    private var eventTap: CFMachPort?
    private var runLoopSource: CFRunLoopSource?

    public init(
        shortcuts: ModeShortcuts,
        activeRecordingModeProvider: @escaping () -> SessionMode?,
        onToggleMode: @escaping @MainActor (SessionMode) -> Void,
        onStopActive: @escaping @MainActor () -> Void,
        onCancel: @escaping @MainActor () -> Void
    ) {
        self.matcher = GlobalShortcutMatcher(shortcuts: shortcuts)
        self.activeRecordingModeProvider = activeRecordingModeProvider
        self.onToggleMode = onToggleMode
        self.onStopActive = onStopActive
        self.onCancel = onCancel
    }

    public convenience init(
        shortcut: GlobalShortcut,
        isRecordingProvider: @escaping () -> Bool,
        onToggle: @escaping @MainActor () -> Void,
        onCancel: @escaping @MainActor () -> Void
    ) {
        self.init(
            shortcuts: ModeShortcuts(dictate: shortcut),
            activeRecordingModeProvider: { isRecordingProvider() ? .dictate : nil },
            onToggleMode: { _ in onToggle() },
            onStopActive: onToggle,
            onCancel: onCancel
        )
    }

    deinit {
        if let source = runLoopSource {
            CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes)
        }
        if let tap = eventTap {
            CGEvent.tapEnable(tap: tap, enable: false)
        }
    }

    public var isRunning: Bool {
        eventTap != nil
    }

    public func updateShortcuts(_ shortcuts: ModeShortcuts) {
        matcher.shortcuts = shortcuts
    }

    public func updateShortcut(_ shortcut: GlobalShortcut) {
        matcher.shortcuts.dictate = shortcut
    }

    public func setSuspended(_ suspended: Bool) {
        matcher.isSuspended = suspended
    }

    @discardableResult
    public func start() -> Bool {
        guard eventTap == nil else { return true }

        let mask: CGEventMask =
            (1 << CGEventType.flagsChanged.rawValue) |
            (1 << CGEventType.keyDown.rawValue)

        let userInfo = Unmanaged.passUnretained(self).toOpaque()
        guard let tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap,
            place: .headInsertEventTap,
            options: .defaultTap,
            eventsOfInterest: mask,
            callback: { _, type, event, refcon in
                guard let refcon else { return Unmanaged.passUnretained(event) }
                let monitor = Unmanaged<CGEventTapHotkeyMonitor>.fromOpaque(refcon).takeUnretainedValue()
                return MainActor.assumeIsolated {
                    monitor.handleTapEvent(type: type, event: event)
                }
            },
            userInfo: userInfo
        ) else {
            return false
        }

        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)

        self.eventTap = tap
        self.runLoopSource = source
        return true
    }

    public func stop() {
        if let source = runLoopSource {
            CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes)
            runLoopSource = nil
        }
        if let tap = eventTap {
            CGEvent.tapEnable(tap: tap, enable: false)
            eventTap = nil
        }
    }

    private func handleTapEvent(type: CGEventType, event: CGEvent) -> Unmanaged<CGEvent>? {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let tap = eventTap {
                CGEvent.tapEnable(tap: tap, enable: true)
            }
            return Unmanaged.passUnretained(event)
        }

        let modifiers = KeyCodeDisplayMapper.modifiers(from: event.flags)
        let inputEvent: HotkeyInputEvent
        switch type {
        case .flagsChanged:
            inputEvent = .flagsChanged(modifiers: modifiers)
        case .keyDown:
            let keyCode = UInt16(event.getIntegerValueField(.keyboardEventKeycode))
            let isRepeat = event.getIntegerValueField(.keyboardEventAutorepeat) != 0
            inputEvent = .keyDown(keyCode: keyCode, modifiers: modifiers, isRepeat: isRepeat)
        default:
            return Unmanaged.passUnretained(event)
        }

        let activeMode = activeRecordingModeProvider()
        let action = matcher.handle(inputEvent, activeRecordingMode: activeMode)

        switch action {
        case .ignore:
            return Unmanaged.passUnretained(event)
        case let .toggle(mode):
            Task { @MainActor [weak self] in
                self?.onToggleMode(mode)
            }
            // Swallow custom key-combo keyDown so foreground apps don't type stray characters;
            // allow flagsChanged through so macOS tracks Fn/Shift modifier state cleanly.
            return type == .keyDown ? nil : Unmanaged.passUnretained(event)
        case .stopActive:
            Task { @MainActor [weak self] in
                self?.onStopActive()
            }
            return type == .keyDown ? nil : Unmanaged.passUnretained(event)
        case .cancel:
            Task { @MainActor [weak self] in
                self?.onCancel()
            }
            return nil
        }
    }
}
