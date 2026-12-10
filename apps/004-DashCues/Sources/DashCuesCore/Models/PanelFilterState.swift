import CoreGraphics
import Foundation

/// One scoping step of the menu panel's search box: `[App]`, `[Sheet]` or a committed keyword.
/// Chips are always ordered app, sheet, then keywords (innermost last).
enum FilterChip: Hashable {
    case app(String)
    case sheet(String)
    case keyword(String)
}

/// Where keyboard focus is inside the menu panel.
enum PanelFocusArea: Equatable {
    case searchField
    case list
}

enum PanelEscapeOutcome: Equatable {
    case none
    case close
}

/// View-independent state of the menu panel's search box: chips, uncommitted text and focus area.
struct PanelFilterState: Equatable {
    private(set) var chips: [FilterChip] = []
    private(set) var pendingText = ""
    private(set) var focus: PanelFocusArea = .searchField

    var appID: String? {
        for case .app(let id) in chips { return id }
        return nil
    }

    var sheetID: String? {
        for case .sheet(let id) in chips { return id }
        return nil
    }

    mutating func setPendingText(_ text: String) {
        pendingText = text
        focus = .searchField
    }

    /// Enter in the search field: turns the pending text into a keyword chip.
    mutating func commit() {
        let text = pendingText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        chips.append(.keyword(text))
        pendingText = ""
    }

    mutating func selectApp(_ id: String) {
        guard appID == nil else { return }
        chips.insert(.app(id), at: 0)
        pendingText = ""
        focus = .searchField
    }

    mutating func selectSheet(_ id: String) {
        guard sheetID == nil, appID != nil else { return }
        chips.insert(.sheet(id), at: 1)
        pendingText = ""
        focus = .searchField
    }

    /// Deletes the last typed character, or the innermost chip once no text is pending.
    mutating func backspace() {
        if !pendingText.isEmpty {
            pendingText.removeLast()
        } else if !chips.isEmpty {
            chips.removeLast()
        }
    }

    mutating func escape() -> PanelEscapeOutcome {
        guard pendingText.isEmpty else {
            pendingText = ""
            return .none
        }
        return .close
    }

    mutating func focusList() { focus = .list }
    mutating func focusSearchField() { focus = .searchField }
}

enum MenuPanelGeometry {
    static let fraction: CGFloat = 0.7
    static let minimum = CGSize(width: 640, height: 420)
    static let maximum = CGSize(width: 1600, height: 1100)

    /// About 70% x 70% of the screen's visible area, clamped, and never larger than the (padded) visible area.
    static func panelSize(in visible: CGSize, padding: CGFloat = 8) -> CGSize {
        func axis(_ available: CGFloat, _ low: CGFloat, _ high: CGFloat) -> CGFloat {
            let cap = max(available - padding * 2, 0)
            return min(max(available * fraction, low), high, cap)
        }
        return CGSize(width: axis(visible.width, minimum.width, maximum.width),
                      height: axis(visible.height, minimum.height, maximum.height))
    }
}
