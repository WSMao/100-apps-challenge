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
    var clipboardWriter: (String) -> Bool

    init(filter: PinnedFilter, store: ShortcutStore, clipboardWriter: @escaping (String) -> Bool = SystemClipboardWriter.write) {
        self.filter = filter
        self.store = store
        self.clipboardWriter = clipboardWriter
    }

    var results: PanelSearchResults {
        filter.results(applications: store.pinnedApplications + store.otherApplications)
    }

    var title: String { filter.title(applications: store.applications) }

    /// ⌘C: copies the focused field of the focused item. False when nothing is focused.
    func copyFocusedField() -> Bool {
        guard let field = cursor.focusedField(in: results.items) else { return false }
        if clipboardWriter(field.text) { copyFeedback = "已複製 \(field.name)" }
        return true
    }

    func clearCopyFeedback() { copyFeedback = nil }

    /// Returns true when the key was handled.
    func handle(keyCode: UInt16) -> Bool {
        let items = results.items
        switch keyCode {
        case 125: cursor.moveDown(in: items)
        case 126: if !cursor.moveUp(in: items) { cursor.reset() }
        case 123: cursor.moveField(by: -1, in: items)
        case 124: cursor.moveField(by: 1, in: items)
        case 36, 76: cursor.toggleExpanded()
        case 53:
            guard cursor.expanded else { return false }
            cursor.collapse()
        default: return false
        }
        return true
    }
}
