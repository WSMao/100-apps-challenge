import AppKit
import Combine
import Foundation

/// State of one pinned filter window. Content is recomputed from the store and the panel's own
/// settings (/sort, /view) on every read, so data and setting changes show up immediately.
/// With a keyword chip the window lists hierarchical results; without one it shows the App's / Sheet's
/// content with the same adaptive layout as the menu panel.
@MainActor
final class PinnedFilterModel: ObservableObject {
    let filter: PinnedFilter
    let store: ShortcutStore
    let settings: PanelSettingsStore
    /// Selection and layout of the content area (no-keyword pins).
    let content = PanelContentNavigation()
    @Published private(set) var cursor = PanelResultCursor()
    @Published private(set) var copyFeedback: String?
    @Published private(set) var browsedSheetID: String?
    private let clipboard: FieldClipboard
    private var settingsObservation: AnyCancellable?

    init(
        filter: PinnedFilter,
        store: ShortcutStore,
        settings: PanelSettingsStore? = nil,
        clipboardWriter: @escaping (String) -> Bool = SystemClipboardWriter.write
    ) {
        self.filter = filter
        self.store = store
        let settings = settings ?? PanelSettingsStore(defaults: nil)
        self.settings = settings
        self.clipboard = FieldClipboard(write: clipboardWriter)
        settingsObservation = settings.objectWillChange.sink { [weak self] _ in self?.objectWillChange.send() }
    }

    private var applications: [ShortcutApplication] { store.pinnedApplications + store.otherApplications }

    /// Keyword pins list results; App / Sheet pins show content.
    var showsResults: Bool { filter.chips.contains { if case .keyword = $0 { true } else { false } } }

    var results: PanelSearchResults {
        PanelOrdering.arrange(
            filter.results(applications: applications),
            libraries: Dictionary(applications.map { ($0.id, $0.tags) }, uniquingKeysWith: { first, _ in first }),
            settings: settings.settings
        )
    }

    var title: String { filter.title(applications: store.applications) }

    // MARK: Content mode

    private var sheetChipID: String? {
        for case .sheet(let id) in filter.chips { return id }
        return nil
    }

    var application: ShortcutApplication? {
        for case .app(let id) in filter.chips { return store.application(id: id) }
        if let sheetID = sheetChipID { return applications.first { $0.sheets.contains { $0.id == sheetID } } }
        return nil
    }

    /// The Sheet shown: the `[Sheet]` chip, else the clicked tab, else the App's first Sheet.
    var displayedSheet: AppSheet? {
        guard let application else { return nil }
        let id = sheetChipID ?? browsedSheetID
        return application.sheets.first { $0.id == id } ?? application.sheets.first
    }

    /// A tab strip is needed when the pin covers an App with several Sheets.
    var tabSheets: [AppSheet] {
        guard sheetChipID == nil, let sheets = application?.sheets, sheets.count > 1 else { return [] }
        return sheets
    }

    var contentItems: [PanelContentItem] {
        guard let application, let sheet = displayedSheet else { return [] }
        return PanelContentItems.items(application: application, sheet: sheet, display: settings.settings)
    }

    func browseSheet(_ id: String) { browsedSheetID = id }

    /// Keeps the content navigation's item count current even before the view has reported it
    /// (keys and clicks can arrive right after the window opens).
    private func syncContent() {
        content.configure(sheetID: displayedSheet?.id, itemCount: contentItems.count, layout: content.layout)
    }

    // MARK: Mouse

    func clickContentCell(index: Int, field: Int?) {
        syncContent()
        content.click(index: index, field: field)
    }

    func clickResult(itemID: String, field: Int?) {
        let alreadySelected = cursor.itemID == itemID
        cursor.click(itemID: itemID, field: field, alreadySelected: alreadySelected, in: results.items)
    }

    // MARK: Keyboard

    /// ⌘C: copies the focused field of the focused item. False when nothing is focused.
    func copyFocusedField() -> Bool {
        syncContent()
        guard let field = showsResults ? cursor.focusedField(in: results.items) : content.focusedField(in: contentItems) else {
            return false
        }
        if let message = clipboard.copy(field) { copyFeedback = message }
        return true
    }

    func clearCopyFeedback() { copyFeedback = nil }

    /// Returns true when the key was handled.
    func handle(keyCode: UInt16) -> Bool {
        showsResults ? handleResultKey(keyCode) : handleContentKey(keyCode)
    }

    private func handleResultKey(_ keyCode: UInt16) -> Bool {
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

    private func handleContentKey(_ keyCode: UInt16) -> Bool {
        syncContent()
        switch keyCode {
        case PanelKey.downArrow:
            if content.selectedIndex == nil { _ = content.enter() } else { _ = content.move(.down) }
        case PanelKey.upArrow:
            if !content.move(.up) { content.clearSelection() }
        case PanelKey.leftArrow:
            if content.selectedIndex != nil { content.moveHorizontally(.left) }
        case PanelKey.rightArrow:
            if content.selectedIndex != nil { content.moveHorizontally(.right) }
        case PanelKey.returnKey, PanelKey.keypadEnter: content.toggleExpanded()
        case PanelKey.escape:
            guard content.expandedIndex != nil else { return false }
            content.toggleExpanded()
        default: return false
        }
        return true
    }
}
