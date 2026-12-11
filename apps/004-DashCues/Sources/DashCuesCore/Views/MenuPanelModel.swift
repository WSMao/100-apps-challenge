import Combine
import AppKit
import Foundation

/// Drives the status-bar menu panel: owns the pure `PanelFilterState` plus list/tab highlighting,
/// and is the single keyboard router for the panel. Browsing state (highlighted App, browsed tab)
/// is panel-local and never written to `SharedContentNavigation`.
@MainActor
final class MenuPanelModel: ObservableObject {
    @Published private(set) var filter = PanelFilterState()
    @Published private(set) var highlightedAppID: String?
    @Published private(set) var browsedSheetID: String?
    /// Selection and layout of the content area (grid navigation, Value expansion).
    let content = PanelContentNavigation()
    @Published private(set) var resultCursor = PanelResultCursor()
    @Published private(set) var copyFeedback: String?
    /// Focus is inside the content grid although no `[Sheet]` chip was confirmed (Down from a Sheet tab).
    @Published private(set) var contentEntered = false
    private var escapeDetector: DoubleEscapeDetector
    private let now: () -> TimeInterval
    /// Visible refusal when `/pin` or ⌘P is used without any chip.
    @Published var pinHint: String?
    private let clipboard: FieldClipboard
    /// Set by an embedded Key-Value search field that wants the keys for itself.
    var keyValueSearchFocused = false
    // Slash-command state (logic lives in MenuPanelModel+Commands.swift).
    @Published var commandHighlight = 0
    @Published var isAppsPickerActive = false
    @Published var pickerHighlightID: String?
    /// Columns of the /apps grid as laid out by the view; used for up/down movement.
    var pickerColumns = 3

    /// The panel's own global display settings (/sort, /view); never the per-Sheet settings of the data store.
    let settings: PanelSettingsStore
    let overlay: PanelOverlayController
    private var settingsObservation: AnyCancellable?

    let store: ShortcutStore
    let onClose: () -> Void
    let onOpenDashboard: () -> Void
    /// `/window`: open the main window at an App (and Sheet) — never carries keywords.
    let onOpenWindow: (String?, String?) -> Void
    /// ⌘Enter / jump button on a search result: show that entry in the main window.
    let onJumpToEntry: (PanelResultItem) -> Void
    /// `/pin` and ⌘P: pin the current chips as a floating window.
    let onPin: (PinnedFilter) -> Void

    init(
        store: ShortcutStore,
        settings: PanelSettingsStore? = nil,
        onOpenDashboard: @escaping () -> Void = {},
        onOpenWindow: @escaping (String?, String?) -> Void = { _, _ in },
        onPin: @escaping (PinnedFilter) -> Void = { _ in },
        onJumpToEntry: @escaping (PanelResultItem) -> Void = { _ in },
        clipboardWriter: @escaping (String) -> Bool = SystemClipboardWriter.write,
        doubleEscapeWindow: TimeInterval = DoubleEscapeDetector.defaultWindow,
        now: @escaping () -> TimeInterval = { ProcessInfo.processInfo.systemUptime },
        onClose: @escaping () -> Void
    ) {
        self.store = store
        let settings = settings ?? PanelSettingsStore(defaults: nil)
        self.settings = settings
        let overlay = PanelOverlayController(settings: settings)
        self.overlay = overlay
        self.onOpenDashboard = onOpenDashboard
        self.onOpenWindow = onOpenWindow
        self.onPin = onPin
        self.onJumpToEntry = onJumpToEntry
        self.clipboard = FieldClipboard(write: clipboardWriter)
        self.onClose = onClose
        self.escapeDetector = DoubleEscapeDetector(window: doubleEscapeWindow)
        self.now = now
        settingsObservation = Publishers.Merge(
            settings.objectWillChange.map { _ in () }, overlay.objectWillChange.map { _ in () }
        ).sink { [weak self] in self?.objectWillChange.send() }
    }

    // MARK: Derived state

    /// Apps matching the typed text, pinned first. Empty once an App chip is set (the list is replaced by its Sheets).
    var visibleApplications: [ShortcutApplication] {
        guard filter.appID == nil else { return [] }
        let text = filter.pendingText.trimmingCharacters(in: .whitespacesAndNewlines)
        func matches(_ app: ShortcutApplication) -> Bool {
            text.isEmpty || app.name.localizedCaseInsensitiveContains(text)
                || app.bundleIdentifier.localizedCaseInsensitiveContains(text)
        }
        return (store.pinnedApplications + store.otherApplications).filter(matches)
    }

    /// True while a keyword chip is committed or text is being typed: the content area shows hierarchical
    /// results (live) instead of browsing.
    var isSearching: Bool { !isAppsPickerActive && filter.isSearching }

    var searchResults: PanelSearchResults {
        guard isSearching else { return PanelSearchResults() }
        let applications = store.pinnedApplications + store.otherApplications
        let results = PanelResultGenerator.results(chips: filter.searchChips, applications: applications)
        return PanelOrdering.arrange(
            results, libraries: Dictionary(applications.map { ($0.id, $0.tags) }, uniquingKeysWith: { first, _ in first }),
            settings: settings.settings
        )
    }

    var chipApplication: ShortcutApplication? { filter.appID.flatMap { store.application(id: $0) } }

    /// The Sheet whose content is shown: the confirmed `[Sheet]` chip, else the browsed tab.
    var displayedSheet: AppSheet? {
        guard let application = chipApplication else { return nil }
        let id = filter.sheetID ?? browsedSheetID
        return application.sheets.first { $0.id == id } ?? application.sheets.first
    }

    func chipTitle(_ chip: FilterChip) -> String {
        switch chip {
        case .app(let id): return store.application(id: id)?.name ?? id
        case .sheet(let id): return chipApplication?.sheets.first { $0.id == id }?.name ?? id
        case .keyword(let text): return "\"\(text)\""
        }
    }

    // MARK: Actions

    func setPendingText(_ text: String) {
        guard text != filter.pendingText else { return }
        pinHint = nil
        filter.setPendingText(text)
        content.clearSelection()
        contentEntered = false
        resultCursor.reset()
        highlightedAppID = visibleApplications.first?.id
        textChangedForCommands()
    }

    /// Turns the typed text into a keyword chip (Enter in the search field).
    func commitKeyword(_ text: String) {
        setPendingText(text)
        filter.commit()
    }

    func focusSearchField() { filter.focusSearchField() }

    func selectApp(_ id: String) {
        guard let application = store.application(id: id) else { return }
        isAppsPickerActive = false
        contentEntered = false
        filter.selectApp(id)
        browsedSheetID = application.sheets.first?.id
        highlightedAppID = nil
    }

    func browseSheet(_ id: String) { browsedSheetID = id }

    func confirmSheet(_ id: String) {
        contentEntered = false
        browsedSheetID = id
        filter.selectSheet(id)
    }

    func close() { onClose() }

    /// ⌘F: moves the cursor to the search field from any focus area (chips and typed text are kept).
    @discardableResult
    func focusSearchFieldFromShortcut() -> Bool {
        guard !overlay.isOpen else { return false }
        resultCursor.reset()
        content.clearSelection()
        contentEntered = false
        filter.focusSearchField()
        return true
    }

    /// Double Esc: back to the initial screen (App list, empty field, no chips).
    func resetToInitialScreen() {
        filter.reset()
        content.clearSelection()
        resultCursor.reset()
        contentEntered = false
        browsedSheetID = nil
        highlightedAppID = nil
        isAppsPickerActive = false
        pinHint = nil
        commandHighlight = 0
    }

    /// Single Esc: one layer back (preview, item, Sheet tab, search field); in the field it clears text, and on the initial screen it closes the panel.
    private func stepBack() {
        if resultCursor.expanded { return resultCursor.collapse() }
        if contentActive, filter.focus == .list, content.expandedIndex != nil { return content.collapse() }
        if filter.focus == .searchField {
            if !filter.pendingText.isEmpty {
                setPendingText("")
            } else if filter.chips.isEmpty {
                onClose()  // Already on the initial screen: nowhere further back, so Esc leaves the panel.
            }
            return
        }
        if isSearching {
            resultCursor.reset()
        } else if contentActive {
            content.clearSelection()
            if filter.sheetID != nil {
                filter.leaveSheet()
                return
            }
            contentEntered = false
            return
        }
        filter.focusSearchField()
    }

    /// Items of the displayed Sheet in display order (the browse content grid).
    var contentItems: [PanelContentItem] {
        guard let application = chipApplication, let sheet = displayedSheet else { return [] }
        return PanelContentItems.items(application: application, sheet: sheet, display: settings.settings)
    }

    /// ⌘C: copies the focused field of the focused search result, or of the selected cell of a confirmed Sheet.
    func copyFocusedField() -> Bool {
        guard filter.focus == .list else { return false }
        let field = isSearching
            ? resultCursor.focusedField(in: searchResults.items)
            : (contentActive ? content.focusedField(in: contentItems) : nil)
        guard let field else { return false }
        if let message = clipboard.copy(field) { copyFeedback = message }
        return true
    }

    /// Mouse click on a content cell. While only browsing tabs this confirms the Sheet first.
    func clickContentCell(index: Int, field: Int?) {
        guard !isSearching, let sheetID = displayedSheet?.id else { return }
        if filter.sheetID == nil { confirmSheet(sheetID) }
        contentEntered = false
        if filter.focus != .list {
            content.clearSelection()
            filter.focusList()
        }
        content.click(index: index, field: field)
    }

    /// Mouse click on a search-result row (and optionally one of its fields).
    func clickResult(itemID: String, field: Int?) {
        guard isSearching else { return }
        let alreadySelected = filter.focus == .list && resultCursor.itemID == itemID
        filter.focusList()
        resultCursor.click(itemID: itemID, field: field, alreadySelected: alreadySelected, in: searchResults.items)
    }

    /// ⌘Enter: opens the main window at the focused search result's App, Sheet and entry, then closes the panel.
    @discardableResult
    func jumpToFocusedResult() -> Bool {
        guard isSearching, filter.focus == .list, !overlay.isOpen,
              let id = resultCursor.itemID, let item = searchResults.items.first(where: { $0.id == id }) else { return false }
        jump(to: item)
        return true
    }

    /// Jump button on a result row.
    func jump(to item: PanelResultItem) {
        onClose()
        onJumpToEntry(item)
    }

    func clearCopyFeedback() { copyFeedback = nil }
    func clearPinHint() { pinHint = nil }

    // MARK: Keyboard

    /// Returns true when the key was handled (and must not reach the text field).
    func handle(keyCode: UInt16) -> Bool {
        if keyValueSearchFocused { return false }
        if overlay.isOpen { return overlay.handle(keyCode: keyCode) }
        if keyCode == PanelKey.escape, escapeDetector.register(at: now()) {
            resetToInitialScreen()
            return true
        }
        if handleCommandKey(keyCode) == .handled { return true }
        switch keyCode {
        case PanelKey.escape:
            stepBack()
            return true
        case PanelKey.delete:
            guard filter.focus == .searchField, filter.pendingText.isEmpty, !filter.chips.isEmpty else { return false }
            filter.backspace()
            if filter.sheetID == nil { content.clearSelection() }
            contentEntered = false
            resultCursor.reset()
            highlightedAppID = visibleApplications.first?.id
            if filter.appID == nil { browsedSheetID = nil }
            return true
        case PanelKey.downArrow: return moveDown()
        case PanelKey.upArrow: return moveUp()
        case PanelKey.leftArrow: return moveContent(.left) || moveTab(by: -1)
        case PanelKey.rightArrow: return moveContent(.right) || moveTab(by: 1)
        case PanelKey.returnKey, PanelKey.keypadEnter: return toggleContentValue() || confirm()
        default: return false
        }
    }

    private var isBrowsingTabs: Bool { filter.appID != nil && filter.sheetID == nil }

    /// The content grid is navigable once a `[Sheet]` chip is confirmed.
    /// Also true while the content was entered from a Sheet tab with Down (no chip).
    private var contentActive: Bool { (filter.sheetID != nil || contentEntered) && !isSearching }

    /// Keyboard focus is on a content item (highlight it).
    var isContentFocused: Bool { contentActive && filter.focus == .list }

    private func moveContent(_ direction: PanelGridDirection) -> Bool {
        guard contentActive, filter.focus == .list else { return false }
        if direction == .left || direction == .right {
            content.moveHorizontally(direction)
        } else {
            _ = content.move(direction)
        }
        return true
    }

    private func toggleContentValue() -> Bool {
        guard contentActive, filter.focus == .list else { return false }
        content.toggleExpanded()
        return true
    }

    private func moveDown() -> Bool {
        if isSearching { return moveDownInResults() }
        if contentActive {
            if filter.focus == .searchField {
                if content.enter() { filter.focusList() }
            } else {
                _ = content.move(.down)
            }
            return true
        }
        if filter.focus == .searchField {
            if filter.appID == nil {
                guard let first = visibleApplications.first else { return true }
                highlightedAppID = first.id
                filter.focusList()
            } else if isBrowsingTabs {
                filter.focusList()
            }
            return true
        }
        if isBrowsingTabs {
            if content.enter() { contentEntered = true }
            return true
        }
        guard filter.appID == nil else { return true }
        let ids = visibleApplications.map(\.id)
        if let current = highlightedAppID.flatMap({ ids.firstIndex(of: $0) }), current + 1 < ids.count {
            highlightedAppID = ids[current + 1]
        }
        return true
    }

    private func moveDownInResults() -> Bool {
        let items = searchResults.items
        if filter.focus == .searchField {
            guard !items.isEmpty else { return true }
            resultCursor.selectFirst(in: items)
            filter.focusList()
        } else {
            resultCursor.moveDown(in: items)
        }
        return true
    }

    private func moveUp() -> Bool {
        guard filter.focus == .list else { return false }
        if isSearching {
            if !resultCursor.moveUp(in: searchResults.items) {
                resultCursor.reset()
                filter.focusSearchField()
            }
            return true
        }
        if contentActive, content.move(.up) { return true }
        if contentActive {
            content.clearSelection()
            if filter.sheetID == nil {
                contentEntered = false
                return true
            }
        }
        if filter.appID == nil {
            let ids = visibleApplications.map(\.id)
            if let current = highlightedAppID.flatMap({ ids.firstIndex(of: $0) }), current > 0 {
                highlightedAppID = ids[current - 1]
                return true
            }
        }
        filter.focusSearchField()
        return true
    }

    private func moveTab(by delta: Int) -> Bool {
        if isSearching {
            guard filter.focus == .list else { return false }
            resultCursor.moveField(by: delta, in: searchResults.items)
            return true
        }
        guard filter.focus == .list, isBrowsingTabs, let sheets = chipApplication?.sheets, !sheets.isEmpty else { return false }
        let current = sheets.firstIndex { $0.id == browsedSheetID } ?? 0
        browsedSheetID = sheets[min(max(current + delta, 0), sheets.count - 1)].id
        return true
    }

    private func confirm() -> Bool {
        if filter.focus == .searchField {
            guard !filter.pendingText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
            filter.commit()
            resultCursor.reset()
            highlightedAppID = nil
            return true
        }
        if isSearching {
            resultCursor.toggleExpanded()
            return true
        }
        guard filter.focus == .list else { return false }
        if filter.appID == nil {
            if let id = highlightedAppID { selectApp(id) }
        } else if isBrowsingTabs, let id = displayedSheet?.id {
            confirmSheet(id)
        }
        return true
    }
}
