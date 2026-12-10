import AppKit
import Foundation

/// State of one pinned filter window: the remembered filter, the live results and the keyboard cursor.
/// Results are recomputed from the store on every read, so data changes show up immediately.
@MainActor
final class PinnedFilterModel: ObservableObject {
    let filter: PinnedFilter
    let store: ShortcutStore
    @Published private(set) var cursor = PanelResultCursor()
    @Published private(set) var copyFeedback: String?
    private let clipboard: FieldClipboard

    init(filter: PinnedFilter, store: ShortcutStore, clipboardWriter: @escaping (String) -> Bool = SystemClipboardWriter.write) {
        self.filter = filter
        self.store = store
        self.clipboard = FieldClipboard(write: clipboardWriter)
    }

    var results: PanelSearchResults {
        filter.results(applications: store.pinnedApplications + store.otherApplications)
    }

    var title: String { filter.title(applications: store.applications) }

    /// ⌘C: copies the focused field of the focused item. False when nothing is focused.
    func copyFocusedField() -> Bool {
        guard let field = cursor.focusedField(in: results.items) else { return false }
        if let message = clipboard.copy(field) { copyFeedback = message }
        return true
    }

    func clearCopyFeedback() { copyFeedback = nil }

    /// Returns true when the key was handled.
    func handle(keyCode: UInt16) -> Bool {
        let items = results.items
        switch keyCode {
        case PanelKey.downArrow: cursor.moveDown(in: items)
        case PanelKey.upArrow: if !cursor.moveUp(in: items) { cursor.reset() }
        case PanelKey.leftArrow: cursor.moveField(by: -1, in: items)
        case PanelKey.rightArrow: cursor.moveField(by: 1, in: items)
        case PanelKey.returnKey, PanelKey.keypadEnter: cursor.toggleExpanded()
        case PanelKey.escape:
            guard cursor.expanded else { return false }
            cursor.collapse()
        default: return false
        }
        return true
    }
}
