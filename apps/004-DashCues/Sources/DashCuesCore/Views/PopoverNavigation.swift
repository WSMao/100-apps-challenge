import Combine
import Foundation

enum DashboardContentType: String {
    case shortcuts
    case keyValue
}

struct KeyValueJump: Equatable {
    let applicationID: String
    let cheatsheetID: String
    let entryID: String
}

/// Request to show an App in the main window (from the menu panel's /window).
struct DashboardOpenRequest: Equatable {
    let id = UUID()
    let applicationID: String
}

struct ShortcutJump: Equatable {
    let applicationID: String
    let sheetID: String
    let shortcutID: String
}

@MainActor
final class SharedContentNavigation: ObservableObject {
    private static let selectedContentKey = "DashCues.selectedContentType"
    private static let selectedCheatsheetsKey = "DashCues.selectedCheatsheetIDs"

    @Published private(set) var selectedContentType: DashboardContentType
    @Published private(set) var lastSelectedCheatsheetIDs: [String: String]
    @Published private(set) var pendingJump: KeyValueJump?
    @Published private(set) var pendingShortcutJump: ShortcutJump?
    @Published private(set) var pendingOpen: DashboardOpenRequest?

    private let defaults: UserDefaults
    private var notificationObserver: NSObjectProtocol?

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        selectedContentType = defaults.string(forKey: Self.selectedContentKey)
            .flatMap(DashboardContentType.init(rawValue:)) ?? .shortcuts
        lastSelectedCheatsheetIDs = defaults.dictionary(forKey: Self.selectedCheatsheetsKey) as? [String: String] ?? [:]

        notificationObserver = NotificationCenter.default.addObserver(
            forName: UserDefaults.didChangeNotification,
            object: defaults,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.reloadFromDefaultsIfNeeded()
            }
        }
    }

    private func reloadFromDefaultsIfNeeded() {
        if let newIDs = defaults.dictionary(forKey: Self.selectedCheatsheetsKey) as? [String: String],
           newIDs != lastSelectedCheatsheetIDs {
            lastSelectedCheatsheetIDs = newIDs
        }
        if let newTypeRaw = defaults.string(forKey: Self.selectedContentKey),
           let newType = DashboardContentType(rawValue: newTypeRaw),
           newType != selectedContentType {
            selectedContentType = newType
        }
    }

    func selectContentType(_ contentType: DashboardContentType) {
        guard selectedContentType != contentType else { return }
        selectedContentType = contentType
        defaults.set(contentType.rawValue, forKey: Self.selectedContentKey)
        NotificationCenter.default.post(name: UserDefaults.didChangeNotification, object: defaults)
    }

    func selectedCheatsheetID(for applicationID: String, availableIDs: [String]) -> String? {
        reloadFromDefaultsIfNeeded()
        if let selectedID = lastSelectedCheatsheetIDs[applicationID], availableIDs.contains(selectedID) {
            return selectedID
        }
        return availableIDs.first
    }

    /// The sheet shown in the dashboard: the stored selection, else the first sheet of the current content type, else the first sheet.
    func selectedSheet(for applicationID: String, in sheets: [AppSheet]) -> AppSheet? {
        reloadFromDefaultsIfNeeded()
        if let id = lastSelectedCheatsheetIDs[applicationID], let sheet = sheets.first(where: { $0.id == id }) {
            return sheet
        }
        let type = selectedContentType
        return sheets.first { $0.kind == (type == .shortcuts ? .shortcuts : .keyValue) } ?? sheets.first
    }

    func selectSheet(_ sheet: AppSheet?, for applicationID: String) {
        selectCheatsheet(sheet?.id, for: applicationID)
        if let sheet { selectContentType(sheet.kind == .shortcuts ? .shortcuts : .keyValue) }
    }

    func selectCheatsheet(_ cheatsheetID: String?, for applicationID: String) {
        guard lastSelectedCheatsheetIDs[applicationID] != cheatsheetID else { return }
        if let cheatsheetID {
            lastSelectedCheatsheetIDs[applicationID] = cheatsheetID
        } else {
            lastSelectedCheatsheetIDs.removeValue(forKey: applicationID)
        }
        defaults.set(lastSelectedCheatsheetIDs, forKey: Self.selectedCheatsheetsKey)
        NotificationCenter.default.post(name: UserDefaults.didChangeNotification, object: defaults)
    }

    func requestJump(applicationID: String, result: KeyValueSearchResult) {
        selectCheatsheet(result.cheatsheetID, for: applicationID)
        selectContentType(.keyValue)
        pendingJump = KeyValueJump(
            applicationID: applicationID,
            cheatsheetID: result.cheatsheetID,
            entryID: result.entry.id
        )
    }

    /// Asks the main window to show `applicationID`; the Sheet (if any) becomes that App's selected Sheet.
    func requestOpen(applicationID: String, sheetID: String?) {
        if let sheetID {
            selectCheatsheet(sheetID, for: applicationID)
        }
        pendingOpen = DashboardOpenRequest(applicationID: applicationID)
    }

    func completeOpen(_ request: DashboardOpenRequest) {
        if pendingOpen == request { pendingOpen = nil }
    }

    func completeJump(_ jump: KeyValueJump) {
        if pendingJump == jump { pendingJump = nil }
    }

    func requestShortcutJump(applicationID: String, sheetID: String, shortcutID: String) {
        selectCheatsheet(sheetID, for: applicationID)
        selectContentType(.shortcuts)
        pendingShortcutJump = ShortcutJump(
            applicationID: applicationID,
            sheetID: sheetID,
            shortcutID: shortcutID
        )
    }

    func completeShortcutJump(_ jump: ShortcutJump) {
        if pendingShortcutJump == jump { pendingShortcutJump = nil }
    }

    func resetForTesting() {
        defaults.removeObject(forKey: Self.selectedContentKey)
        defaults.removeObject(forKey: Self.selectedCheatsheetsKey)
        selectedContentType = .shortcuts
        lastSelectedCheatsheetIDs = [:]
        pendingJump = nil
        pendingShortcutJump = nil
        pendingOpen = nil
    }
}

/// Keyboard focus for the menu-bar popover: the "open DashCues" button first, then every app in list order.
@MainActor
final class PopoverNavigation: ObservableObject {
    enum FocusArea { case applications, shortcuts }

    @Published private(set) var focusArea: FocusArea = .applications
    @Published private(set) var selectedShortcutID: String?
    @Published private(set) var focusOnOpenButton = false
    @Published private(set) var selectedApplicationID: String?
    @Published var searchFocused = true
    var keyValueSearchFocused = false
    @Published var searchText = "" {
        didSet {
            guard searchText != oldValue else { return }
            if let id = selectedApplicationID, orderedIDs.contains(id) { return }
            selectedApplicationID = orderedIDs.first
            leaveShortcuts()
        }
    }

    private let store: ShortcutStore
    let contentNavigation: SharedContentNavigation
    private let onOpenDashboard: () -> Void
    private let onClose: () -> Void

    init(
        store: ShortcutStore,
        contentNavigation: SharedContentNavigation,
        onOpenDashboard: @escaping () -> Void,
        onClose: @escaping () -> Void
    ) {
        self.store = store
        self.contentNavigation = contentNavigation
        self.onOpenDashboard = onOpenDashboard
        self.onClose = onClose
        selectedApplicationID = orderedIDs.first
    }

    private func matchesSearch(_ application: ShortcutApplication) -> Bool {
        let text = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty
            || application.name.localizedCaseInsensitiveContains(text)
            || application.bundleIdentifier.localizedCaseInsensitiveContains(text)
    }

    var pinnedApplications: [ShortcutApplication] { store.pinnedApplications.filter(matchesSearch) }
    var otherApplications: [ShortcutApplication] { store.otherApplications.filter(matchesSearch) }

    private var orderedIDs: [String] {
        (pinnedApplications + otherApplications).map(\.id)
    }

    func openDashboard() {
        onOpenDashboard()
    }

    func focusOpenButton() {
        focusOnOpenButton = true
        leaveShortcuts()
    }

    func focusApplication(_ id: String) {
        focusOnOpenButton = false
        if selectedApplicationID != id { leaveShortcuts() }
        focusArea = .applications
        selectedApplicationID = id
    }

    private func leaveShortcuts() {
        focusArea = .applications
        selectedShortcutID = nil
    }

    private var currentShortcutIDs: [String] {
        guard contentNavigation.selectedContentType == .shortcuts else { return [] }
        guard let application = selectedApplicationID.flatMap({ store.application(id: $0) }) else { return [] }
        let sheetID = contentNavigation.selectedSheet(for: application.id, in: application.sheets)?.id
        return application.displayShortcuts(sheetID: sheetID).map(\.id)
    }

    /// Returns true when the key was handled.
    func handle(keyCode: UInt16) -> Bool {
        if keyValueSearchFocused { return false }
        if searchFocused { return handleSearchKey(keyCode: keyCode) }
        switch keyCode {
        case 53:
            onClose()
        case 36, 76:
            guard focusOnOpenButton else { return false }
            onOpenDashboard()
        case 124:
            guard !focusOnOpenButton, focusArea == .applications, let first = currentShortcutIDs.first else { return true }
            focusArea = .shortcuts
            selectedShortcutID = first
        case 123:
            guard focusArea == .shortcuts else { return true }
            leaveShortcuts()
        case 125:
            move(by: 1)
        case 126:
            move(by: -1)
        default:
            return false
        }
        return true
    }

    /// While the search field has focus only Esc and the down arrow are intercepted; everything else is typing.
    private func handleSearchKey(keyCode: UInt16) -> Bool {
        switch keyCode {
        case 53:
            if searchText.isEmpty { onClose() } else { searchText = "" }
            return true
        case 125:
            searchFocused = false
            if let first = orderedIDs.first { focusApplication(first) }
            return true
        case 126:
            searchFocused = false
            focusOpenButton()
            return true
        default:
            return false
        }
    }

    private func move(by delta: Int) {
        if focusArea == .shortcuts {
            let ids = currentShortcutIDs
            guard let current = selectedShortcutID.flatMap({ ids.firstIndex(of: $0) }) else { return }
            selectedShortcutID = ids[min(max(current + delta, 0), ids.count - 1)]
            return
        }
        let ids = orderedIDs
        if focusOnOpenButton {
            if delta > 0 {
                focusOnOpenButton = false
                searchFocused = true
            }
            return
        }
        guard let current = selectedApplicationID.flatMap({ ids.firstIndex(of: $0) }) else {
            searchFocused = true
            return
        }
        let target = current + delta
        if target < 0 {
            searchFocused = true
        } else if target < ids.count {
            selectedApplicationID = ids[target]
        }
    }
}
