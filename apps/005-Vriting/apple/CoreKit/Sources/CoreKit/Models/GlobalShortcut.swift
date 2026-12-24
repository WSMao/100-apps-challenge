import Foundation

public struct ShortcutModifiers: OptionSet, Codable, Equatable, Hashable, Sendable {
    public let rawValue: UInt

    public init(rawValue: UInt) {
        self.rawValue = rawValue
    }

    public static let command = ShortcutModifiers(rawValue: 1 << 0)
    public static let option = ShortcutModifiers(rawValue: 1 << 1)
    public static let control = ShortcutModifiers(rawValue: 1 << 2)
    public static let shift = ShortcutModifiers(rawValue: 1 << 3)
    public static let fn = ShortcutModifiers(rawValue: 1 << 4)

    public var symbols: String {
        var result = ""
        if contains(.control) { result += "⌃" }
        if contains(.option) { result += "⌥" }
        if contains(.shift) { result += "⇧" }
        if contains(.command) { result += "⌘" }
        if contains(.fn) { result += "Fn+" }
        return result
    }
    public var chordComponents: [String] {
        var parts: [String] = []
        if contains(.fn) { parts.append("Fn") }
        if contains(.control) { parts.append("Control") }
        if contains(.option) { parts.append("Option") }
        if contains(.shift) { parts.append("Shift") }
        if contains(.command) { parts.append("Command") }
        return parts
    }
}

public enum GlobalShortcut: Codable, Equatable, Hashable, Sendable {
    case fnKey
    case modifierChord(modifiers: ShortcutModifiers)
    case keyCombo(keyCode: UInt16, modifiers: ShortcutModifiers, keyLabel: String)

    public static let fnShift = GlobalShortcut.modifierChord(modifiers: [.fn, .shift])
    public static let fnSpace = GlobalShortcut.keyCombo(keyCode: 49, modifiers: [.fn], keyLabel: "Space")

    public static func defaultShortcut(for mode: SessionMode) -> GlobalShortcut {
        switch mode {
        case .dictate:
            return .fnKey
        case .translate:
            return .fnShift
        case .askAI:
            return .fnSpace
        }
    }

    public var displayLabel: String {
        switch self {
        case .fnKey:
            return "Fn"
        case let .modifierChord(modifiers):
            return modifiers.chordComponents.joined(separator: " + ")
        case let .keyCombo(_, modifiers, keyLabel):
            if modifiers == [.fn] {
                return "Fn + \(keyLabel)"
            }
            return "\(modifiers.symbols)\(keyLabel)"
        }
    }
}
