import Foundation

/// Commands of the menu panel's command mode (typing `/` into an empty search box).
/// `sort`, `view` and `pin` are registered so later tickets slot in, but stay hidden until implemented.
enum SlashCommand: String, CaseIterable, Equatable {
    case window, apps, sort, view, pin

    var name: String { rawValue }

    var isAvailable: Bool {
        switch self {
        case .window, .apps: return true
        case .sort, .view, .pin: return false
        }
    }

    var title: String {
        switch self {
        case .window: return "開啟主視窗"
        case .apps: return "選擇 App"
        case .sort: return "排序"
        case .view: return "檢視"
        case .pin: return "釘選"
        }
    }

    var symbolName: String {
        switch self {
        case .window: return "macwindow"
        case .apps: return "square.grid.2x2"
        case .sort: return "arrow.up.arrow.down"
        case .view: return "rectangle.grid.1x2"
        case .pin: return "pin"
        }
    }
}

enum SlashCommandParser {
    /// Command mode is active while the pending text starts with `/` (it can only get there from empty text).
    static func isCommandMode(_ text: String) -> Bool { text.hasPrefix("/") }

    /// Available commands whose name starts with what was typed after the `/`.
    static func matches(for text: String) -> [SlashCommand] {
        guard isCommandMode(text) else { return [] }
        let query = String(text.dropFirst()).trimmingCharacters(in: .whitespaces)
        return SlashCommand.allCases.filter {
            $0.isAvailable && (query.isEmpty || $0.name.lowercased().hasPrefix(query.lowercased()))
        }
    }

    static func clampedIndex(_ index: Int, count: Int) -> Int {
        min(max(index, 0), max(count - 1, 0))
    }
}
