import Combine
import Foundation

/// Selection and layout state of the panel's content area (one Sheet). The views report the current
/// item count and layout; the model routes arrow keys / Enter here.
@MainActor
final class PanelContentNavigation: ObservableObject {
    @Published private(set) var selectedIndex: Int?
    /// Key-Value row whose Value is expanded (only used when the Value column is hidden).
    @Published private(set) var expandedIndex: Int?
    @Published private(set) var layout = PanelContentLayout(columns: 1, showValueColumn: false)
    private(set) var itemCount = 0
    private var sheetID: String?

    private var grid: PanelGrid { PanelGrid(itemCount: itemCount, columns: layout.columns) }

    /// Called by the content views whenever the Sheet, its item count or the layout changes.
    func configure(sheetID: String?, itemCount: Int, layout: PanelContentLayout) {
        if sheetID != self.sheetID {
            self.sheetID = sheetID
            selectedIndex = nil
            expandedIndex = nil
        }
        self.itemCount = itemCount
        if self.layout != layout { self.layout = layout }
        if let selected = selectedIndex { selectedIndex = itemCount == 0 ? nil : min(selected, itemCount - 1) }
        if let expanded = expandedIndex, expanded >= itemCount { expandedIndex = nil }
    }

    /// Moves focus into the content: selects the first item. Returns false when there is nothing to select.
    func enter() -> Bool {
        guard itemCount > 0 else { return false }
        selectedIndex = 0
        return true
    }

    func clearSelection() {
        selectedIndex = nil
        expandedIndex = nil
    }

    /// Returns false when `.up` was pressed on the top row (focus should return to the search field).
    func move(_ direction: PanelGridDirection) -> Bool {
        guard itemCount > 0 else { return direction != .up }
        guard let moved = grid.move(from: selectedIndex ?? 0, direction) else { return false }
        selectedIndex = moved
        return true
    }

    /// Enter on a Key-Value row without a Value column: expand / collapse its Value preview.
    func toggleExpanded() {
        guard let selected = selectedIndex else { return }
        expandedIndex = expandedIndex == selected ? nil : selected
    }
}
