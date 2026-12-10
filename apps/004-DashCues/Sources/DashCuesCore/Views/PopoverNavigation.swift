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
