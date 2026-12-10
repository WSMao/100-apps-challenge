import Foundation

public enum HotkeyInputEvent: Equatable, Sendable {
    case flagsChanged(modifiers: ShortcutModifiers)
    case keyDown(keyCode: UInt16, modifiers: ShortcutModifiers, isRepeat: Bool)
}

public enum HotkeyAction: Equatable, Sendable {
    case ignore
    case toggleDictation
    case cancelDictation
}

public struct GlobalShortcutMatcher: Sendable {
    public static let escapeKeyCode: UInt16 = 53

    public var shortcut: GlobalShortcut {
        didSet {
            resetFnTracking()
        }
    }

    public var isSuspended: Bool = false {
        didSet {
            if isSuspended {
                resetFnTracking()
            }
        }
    }

    private var fnPressedAlone: Bool = false
    private var fnChordInvalidated: Bool = false

    public init(shortcut: GlobalShortcut = .fnKey) {
        self.shortcut = shortcut
    }

    public mutating func handle(_ event: HotkeyInputEvent, isRecording: Bool) -> HotkeyAction {
        guard !isSuspended else {
            return .ignore
        }

        switch event {
        case let .flagsChanged(modifiers):
            return handleFlagsChanged(modifiers)

        case let .keyDown(keyCode, modifiers, isRepeat):
            if fnPressedAlone {
                fnChordInvalidated = true
            }

            if keyCode == Self.escapeKeyCode && isRecording && modifiers.isEmpty {
                resetFnTracking()
                return .cancelDictation
            }

            guard !isRepeat else {
                return .ignore
            }

            if case let .keyCombo(expectedKeyCode, expectedModifiers, _) = shortcut,
               keyCode == expectedKeyCode,
               modifiers.subtracting(.fn) == expectedModifiers.subtracting(.fn) {
                return .toggleDictation
            }

            return .ignore
        }
    }

    private mutating func handleFlagsChanged(_ modifiers: ShortcutModifiers) -> HotkeyAction {
        guard case .fnKey = shortcut else {
            return .ignore
        }

        let hasFn = modifiers.contains(.fn)
        let hasOtherModifiers = !modifiers.subtracting(.fn).isEmpty

        if hasFn && !hasOtherModifiers {
            if !fnPressedAlone && !fnChordInvalidated {
                fnPressedAlone = true
            }
            return .ignore
        }

        if hasFn && hasOtherModifiers {
            fnChordInvalidated = true
            fnPressedAlone = false
            return .ignore
        }

        // Fn is now released
        let shouldToggle = fnPressedAlone && !fnChordInvalidated && !hasOtherModifiers
        resetFnTracking()
        return shouldToggle ? .toggleDictation : .ignore
    }

    private mutating func resetFnTracking() {
        fnPressedAlone = false
        fnChordInvalidated = false
    }
}
