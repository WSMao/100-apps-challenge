import Foundation

public enum HotkeyInputEvent: Equatable, Sendable {
    case flagsChanged(modifiers: ShortcutModifiers)
    case keyDown(keyCode: UInt16, modifiers: ShortcutModifiers, isRepeat: Bool)
}

public enum HotkeyAction: Equatable, Sendable {
    case ignore
    case toggle(SessionMode)
    case stopActive
    case cancel
}

public struct ModeShortcuts: Equatable, Hashable, Sendable {
    public var dictate: GlobalShortcut
    public var translate: GlobalShortcut
    public var askAI: GlobalShortcut

    public init(
        dictate: GlobalShortcut = .fnKey,
        translate: GlobalShortcut = .fnShift,
        askAI: GlobalShortcut = .fnSpace
    ) {
        self.dictate = dictate
        self.translate = translate
        self.askAI = askAI
    }

    public init(from preferences: UserPreferences) {
        self.dictate = preferences.globalShortcut
        self.translate = preferences.translateShortcut
        self.askAI = preferences.askAIShortcut
    }

    public subscript(mode: SessionMode) -> GlobalShortcut {
        get {
            switch mode {
            case .dictate: return dictate
            case .translate: return translate
            case .askAI: return askAI
            }
        }
        set {
            switch mode {
            case .dictate: dictate = newValue
            case .translate: translate = newValue
            case .askAI: askAI = newValue
            }
        }
    }
}

public struct GlobalShortcutMatcher: Sendable {
    public static let escapeKeyCode: UInt16 = 53
    private static let functionKeyCodes: Set<UInt16> = [
        122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111
    ]

    public var shortcuts: ModeShortcuts {
        didSet {
            resetModifierTracking()
        }
    }

    public var isSuspended: Bool = false {
        didSet {
            if isSuspended {
                resetModifierTracking()
            }
        }
    }

    private var peakModifiers: ShortcutModifiers = []
    private var modifierGestureSawKeyDown: Bool = false

    public init(shortcuts: ModeShortcuts = ModeShortcuts()) {
        self.shortcuts = shortcuts
    }

    public init(shortcut: GlobalShortcut) {
        self.shortcuts = ModeShortcuts(dictate: shortcut)
    }

    public mutating func handle(_ event: HotkeyInputEvent, activeRecordingMode: SessionMode?) -> HotkeyAction {
        guard !isSuspended else {
            return .ignore
        }

        switch event {
        case let .flagsChanged(modifiers):
            return handleFlagsChanged(modifiers, activeRecordingMode: activeRecordingMode)

        case let .keyDown(keyCode, modifiers, isRepeat):
            if !peakModifiers.isEmpty || !modifiers.isEmpty {
                modifierGestureSawKeyDown = true
            }

            if keyCode == Self.escapeKeyCode && activeRecordingMode != nil && modifiers.isEmpty {
                resetModifierTracking()
                return .cancel
            }

            guard !isRepeat else {
                return .ignore
            }

            if let activeMode = activeRecordingMode {
                if matchesKeyCombo(shortcuts[activeMode], keyCode: keyCode, modifiers: modifiers) {
                    return .stopActive
                }
                return .ignore
            }

            for mode in SessionMode.allCases {
                if matchesKeyCombo(shortcuts[mode], keyCode: keyCode, modifiers: modifiers) {
                    return .toggle(mode)
                }
            }

            return .ignore
        }
    }

    private mutating func handleFlagsChanged(
        _ modifiers: ShortcutModifiers,
        activeRecordingMode: SessionMode?
    ) -> HotkeyAction {
        if !modifiers.isEmpty {
            peakModifiers.formUnion(modifiers)
            return .ignore
        }

        // All modifiers are now released.
        let completedPeak = peakModifiers
        let sawKeyDown = modifierGestureSawKeyDown
        resetModifierTracking()

        guard !sawKeyDown, !completedPeak.isEmpty else {
            return .ignore
        }

        if let activeMode = activeRecordingMode {
            // Standalone Fn stops any active recording session, as does the active mode's modifier shortcut.
            if completedPeak == [.fn] {
                return .stopActive
            }
            if matchesModifierOnly(shortcuts[activeMode], peakModifiers: completedPeak) {
                return .stopActive
            }
            return .ignore
        }

        for mode in SessionMode.allCases {
            if matchesModifierOnly(shortcuts[mode], peakModifiers: completedPeak) {
                return .toggle(mode)
            }
        }

        return .ignore
    }

    private func matchesModifierOnly(_ shortcut: GlobalShortcut, peakModifiers: ShortcutModifiers) -> Bool {
        switch shortcut {
        case .fnKey:
            return peakModifiers == [.fn]
        case let .modifierChord(expectedModifiers):
            return !expectedModifiers.isEmpty && peakModifiers == expectedModifiers
        case .keyCombo:
            return false
        }
    }

    private func matchesKeyCombo(
        _ shortcut: GlobalShortcut,
        keyCode: UInt16,
        modifiers: ShortcutModifiers
    ) -> Bool {
        guard case let .keyCombo(expectedKeyCode, expectedModifiers, _) = shortcut,
              keyCode == expectedKeyCode
        else {
            return false
        }

        if expectedModifiers.contains(.fn) {
            return modifiers == expectedModifiers
        }
        if Self.functionKeyCodes.contains(expectedKeyCode) {
            return modifiers.subtracting(.fn) == expectedModifiers
        }
        return modifiers == expectedModifiers
    }

    private mutating func resetModifierTracking() {
        peakModifiers = []
        modifierGestureSawKeyDown = false
    }
}
