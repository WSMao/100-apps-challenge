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
}

public enum GlobalShortcut: Codable, Equatable, Hashable, Sendable {
    case fnKey
    case keyCombo(keyCode: UInt16, modifiers: ShortcutModifiers, keyLabel: String)

    public var displayLabel: String {
        switch self {
        case .fnKey:
            return "Fn"
        case let .keyCombo(_, modifiers, keyLabel):
            return "\(modifiers.symbols)\(keyLabel)"
        }
    }
}
