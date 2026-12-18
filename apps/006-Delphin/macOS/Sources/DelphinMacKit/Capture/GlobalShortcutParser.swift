import AppKit
import Foundation

/// Modifier flags normalized for global keyboard shortcut matching.
public struct ShortcutModifiers: OptionSet, Equatable, Hashable, Sendable {
    public let rawValue: UInt

    public init(rawValue: UInt) {
        self.rawValue = rawValue
    }

    public static let command = ShortcutModifiers(rawValue: 1 << 0)
    public static let option = ShortcutModifiers(rawValue: 1 << 1)
    public static let control = ShortcutModifiers(rawValue: 1 << 2)
    public static let shift = ShortcutModifiers(rawValue: 1 << 3)

    public init(eventFlags: NSEvent.ModifierFlags) {
        var result: ShortcutModifiers = []
        if eventFlags.contains(.command) { result.insert(.command) }
        if eventFlags.contains(.option) { result.insert(.option) }
        if eventFlags.contains(.control) { result.insert(.control) }
        if eventFlags.contains(.shift) { result.insert(.shift) }
        self = result
    }
}

/// Parsed keyboard shortcut specification (e.g., Option+Command+D).
public struct GlobalShortcut: Equatable, Hashable, Sendable {
    public let key: String
    public let modifiers: ShortcutModifiers

    public init(key: String, modifiers: ShortcutModifiers) {
        self.key = key.lowercased()
        self.modifiers = modifiers
    }

    public func matches(key: String, modifiers: ShortcutModifiers) -> Bool {
        self.key == key.lowercased() && self.modifiers == modifiers
    }
}

/// Parses human-readable shortcut strings stored in `DelphinSettingsStore`
/// (such as `"⌥ + Hover / ⌥⌘D"`, `"⌘⇧L"`, or `"Ctrl+Opt+K"`).
public enum GlobalShortcutParser {
    public static func parse(_ raw: String) -> GlobalShortcut? {
        let segments = raw
            .split(separator: "/")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        // Evaluate segments from right to left so combined labels like "⌥ + Hover / ⌥⌘D"
        // resolve the explicit keyboard shortcut segment cleanly.
        for segment in segments.reversed() {
            if let parsed = parseSingleSegment(segment) {
                return parsed
            }
        }
        return nil
    }

    private static func parseSingleSegment(_ segment: String) -> GlobalShortcut? {
        let trimmed = segment.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }

        // Ignore mouse-only descriptions like "⌥ + Hover".
        if trimmed.lowercased().contains("hover") {
            return nil
        }

        var modifiers: ShortcutModifiers = []
        var keyCandidate: String?

        // Word-based form (e.g., "Ctrl+Opt+K", "Cmd + Shift + D")
        if trimmed.contains("+") || trimmed.contains(" ") {
            let tokens = trimmed
                .replacingOccurrences(of: "+", with: " ")
                .split(whereSeparator: { $0.isWhitespace })
                .map { String($0) }

            for token in tokens {
                let lower = token.lowercased()
                switch lower {
                case "cmd", "command", "⌘":
                    modifiers.insert(.command)
                case "opt", "option", "alt", "⌥":
                    modifiers.insert(.option)
                case "ctrl", "control", "⌃":
                    modifiers.insert(.control)
                case "shift", "⇧":
                    modifiers.insert(.shift)
                default:
                    if token.count == 1 {
                        keyCandidate = lower
                    } else {
                        // Also handle inline symbols in a token, e.g. "⌥⌘D"
                        extractSymbolsAndKey(from: token, modifiers: &modifiers, key: &keyCandidate)
                    }
                }
            }
        } else {
            extractSymbolsAndKey(from: trimmed, modifiers: &modifiers, key: &keyCandidate)
        }

        guard !modifiers.isEmpty, let key = keyCandidate, !key.isEmpty else {
            return nil
        }
        return GlobalShortcut(key: key, modifiers: modifiers)
    }

    private static func extractSymbolsAndKey(
        from token: String,
        modifiers: inout ShortcutModifiers,
        key: inout String?
    ) {
        var remaining = ""
        for ch in token {
            switch ch {
            case "⌘":
                modifiers.insert(.command)
            case "⌥":
                modifiers.insert(.option)
            case "⌃":
                modifiers.insert(.control)
            case "⇧":
                modifiers.insert(.shift)
            default:
                remaining.append(ch)
            }
        }
        let cleaned = remaining.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if cleaned.count == 1 {
            key = cleaned
        }
    }
}
