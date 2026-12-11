import CoreGraphics
import Foundation

/// One scoping step of the Panel's search box: `[App]`, `[Sheet]` or a committed keyword.
/// Chips are always ordered app, sheet, then keywords (innermost last).
enum FilterChip: Hashable {
    case app(String)
    case sheet(String)
    case keyword(String)
}

/// Where keyboard focus is inside the Panel.
enum PanelFocusArea: Equatable {
    case searchField
    case list
}

enum PanelEscapeOutcome: Equatable {
    /// Nothing to clear: the caller steps back through the layers (item, Sheet tab, search field) instead.
    case none
    case clearedText
}

/// Detects two Esc presses in quick succession (ADR 0003). The time source is passed in by the caller.
struct DoubleEscapeDetector {
    /// Maximum gap between two presses for them to count as a double press.
    static let defaultWindow: TimeInterval = 0.3

    let window: TimeInterval
    private var lastPress: TimeInterval?

    init(window: TimeInterval = DoubleEscapeDetector.defaultWindow) { self.window = window }

    /// Registers a press at `time`; true when it completes a double press (which then starts over).
    mutating func register(at time: TimeInterval) -> Bool {
        if let lastPress, time - lastPress <= window {
            self.lastPress = nil
            return true
        }
        lastPress = time
        return false
    }
}

/// View-independent state of the Panel's search box: chips, uncommitted text and focus area.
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

    /// True when the typed text (not a slash command) or a committed keyword chip is a search query.
    var isSearching: Bool { !searchChips.filter { if case .keyword = $0 { true } else { false } }.isEmpty }

    /// The chips results are generated from: the committed chips plus the live typed text as a trailing keyword.
    var searchChips: [FilterChip] {
        let text = pendingText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !text.hasPrefix("/") else { return chips }
        return chips + [.keyword(text)]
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

    /// Esc in the search field: clears the pending text; with none it can go no further back.
    mutating func escape() -> PanelEscapeOutcome {
        guard !pendingText.isEmpty else { return .none }
        pendingText = ""
        return .clearedText
    }

    /// Esc on an item: back to the Sheet tabs (drops the `[Sheet]` chip, focus stays in the list).
    mutating func leaveSheet() {
        chips.removeAll { if case .sheet = $0 { true } else { false } }
    }

    /// Double Esc: back to the initial screen.
    mutating func reset() { self = PanelFilterState() }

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

    /// Bottom-left origin: horizontally centered on the visible frame, top edge just under the menu bar
    /// (`belowMenuBarY` is the status item's bottom edge), and kept inside the padded visible frame.
    static func origin(size: CGSize, in visible: CGRect, belowMenuBarY: CGFloat, padding: CGFloat = 8) -> CGPoint {
        let inner = visible.insetBy(dx: padding, dy: padding)
        let x = visible.midX - size.width / 2
        let y = belowMenuBarY - size.height - padding
        return CGPoint(x: min(max(x, inner.minX), max(inner.maxX - size.width, inner.minX)),
                       y: min(max(y, inner.minY), max(inner.maxY - size.height, inner.minY)))
    }
}
