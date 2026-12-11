import Combine
import Foundation

/// Selection and layout state of the panel's content area (one Sheet). The views report the current
/// item count and layout; the model routes arrow keys / Enter here.
@MainActor
final class PanelContentNavigation: ObservableObject {
    @Published private(set) var selectedIndex: Int?
    /// Key-Value row whose Value is expanded (only used when the Value column is hidden).
    @Published private(set) var expandedIndex: Int?
    /// Which field of the selected item ⌘C copies (0 = Key / 標題, 1 = Value / 按鍵).
    @Published private(set) var fieldIndex = PanelContentNavigation.defaultField
    @Published private(set) var layout = PanelContentLayout(columns: 1, showValueColumn: false)
    static let defaultField = 1
    private(set) var itemCount = 0
    private var sheetID: String?

    /// What the Key-Value column header currently shows (nil = no header); reported by the content view, read by tests.
    private(set) var columnHeaderLabels: [String]?
    private(set) var columnHandleLines: [PanelColumnLine] = []

    func reportColumnHeader(labels: [String]?, lines: [PanelColumnLine]) {
        columnHeaderLabels = labels
        columnHandleLines = lines
    }

    private var grid: PanelGrid { PanelGrid(itemCount: itemCount, columns: layout.columns) }

    /// Called by the content views whenever the Sheet, its item count or the layout changes.
    func configure(sheetID: String?, itemCount: Int, layout: PanelContentLayout) {
        if sheetID != self.sheetID {
            self.sheetID = sheetID
            selectedIndex = nil
            expandedIndex = nil
            fieldIndex = PanelContentNavigation.defaultField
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
        fieldIndex = PanelContentNavigation.defaultField
    }

    /// ←/→: moves between columns; where the grid has nowhere to go (one column, an edge) it switches the focused field.
    func moveHorizontally(_ direction: PanelGridDirection) {
        let before = selectedIndex
        _ = move(direction)
        guard selectedIndex == before else { return }
        fieldIndex = min(max(fieldIndex + (direction == .right ? 1 : -1), 0), 1)
    }

    /// Mouse click on cell `index` (and optionally one of its fields). Clicking the selected cell toggles its preview.
    func click(index: Int, field: Int?) {
        guard index >= 0, index < itemCount else { return }
        if selectedIndex == index {
            expandedIndex = expandedIndex == index ? nil : index
        } else {
            selectedIndex = index
            expandedIndex = nil
        }
        if let field { fieldIndex = min(max(field, 0), 1) }
    }

    func focusedField(in items: [PanelContentItem]) -> PanelResultField? {
        guard let selected = selectedIndex, items.indices.contains(selected) else { return nil }
        let fields = items[selected].fields
        return fields[min(fieldIndex, fields.count - 1)]
    }

    /// Returns false when `.up` was pressed on the top row (focus should return to the search field).
    func move(_ direction: PanelGridDirection) -> Bool {
        guard itemCount > 0 else { return direction != .up }
        guard let moved = grid.move(from: selectedIndex ?? 0, direction) else { return false }
        selectedIndex = moved
        return true
    }

    func collapse() { expandedIndex = nil }

    /// Enter on a cell: expand / collapse its preview (full Value, or a shortcut's notes, tags and keys).
    func toggleExpanded() {
        guard let selected = selectedIndex else { return }
        expandedIndex = expandedIndex == selected ? nil : selected
    }
}
