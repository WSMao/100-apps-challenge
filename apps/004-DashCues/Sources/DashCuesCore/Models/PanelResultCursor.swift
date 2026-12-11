import Foundation

/// Keyboard position inside the panel's search results: the focused item, which of its fields is
/// focused (⌘C copies it) and whether its preview is expanded.
struct PanelResultCursor: Equatable {
    private(set) var itemID: String?
    private(set) var fieldIndex = 1
    private(set) var expanded = false

    private func index(in items: [PanelResultItem]) -> Int? {
        itemID.flatMap { id in items.firstIndex { $0.id == id } }
    }

    private mutating func select(_ id: String?) {
        guard id != itemID else { return }
        itemID = id
        fieldIndex = 1
        expanded = false
    }

    mutating func reset() { self = PanelResultCursor() }

    mutating func selectFirst(in items: [PanelResultItem]) { select(items.first?.id) }

    mutating func moveDown(in items: [PanelResultItem]) {
        guard let current = index(in: items) else { return selectFirst(in: items) }
        if current + 1 < items.count { select(items[current + 1].id) }
    }

    /// Returns false when already on the first item (the caller leaves the list).
    mutating func moveUp(in items: [PanelResultItem]) -> Bool {
        guard let current = index(in: items), current > 0 else { return false }
        select(items[current - 1].id)
        return true
    }

    mutating func moveField(by delta: Int, in items: [PanelResultItem]) {
        guard let current = index(in: items) else { return }
        fieldIndex = min(max(fieldIndex + delta, 0), items[current].fields.count - 1)
    }

    /// Mouse click on a row (and optionally one of its fields). Clicking the already-selected row toggles its preview.
    mutating func click(itemID: String, field: Int?, alreadySelected: Bool, in items: [PanelResultItem]) {
        guard let item = items.first(where: { $0.id == itemID }) else { return }
        if alreadySelected && self.itemID == itemID {
            expanded.toggle()
        } else {
            select(itemID)
            expanded = false
        }
        if let field { fieldIndex = min(max(field, 0), item.fields.count - 1) }
    }

    mutating func toggleExpanded() { if itemID != nil { expanded.toggle() } }
    mutating func collapse() { expanded = false }

    func focusedField(in items: [PanelResultItem]) -> PanelResultField? {
        guard let current = index(in: items) else { return nil }
        let fields = items[current].fields
        return fields[min(fieldIndex, fields.count - 1)]
    }
}
