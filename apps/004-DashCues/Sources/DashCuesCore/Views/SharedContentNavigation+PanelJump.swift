import Foundation

extension SharedContentNavigation {
    /// Asks the main window to show a menu-panel search result: its App, Sheet and the matching entry / shortcut.
    /// Returns false (and posts nothing) when the App or Sheet no longer exists.
    @discardableResult
    func requestJump(to item: PanelResultItem, store: ShortcutStore) -> Bool {
        guard let application = store.application(id: item.appID),
              let sheet = application.sheets.first(where: { $0.id == item.sheetID }) else { return false }
        requestOpen(applicationID: application.id, sheetID: sheet.id)
        switch sheet {
        case .keyValue(let cheatsheet):
            if let entry = cheatsheet.entries.first(where: { $0.id == item.itemID }) {
                requestJump(
                    applicationID: application.id,
                    result: KeyValueSearchResult(cheatsheetID: cheatsheet.id, cheatsheetName: cheatsheet.name, entry: entry)
                )
            }
        case .shortcuts(let shortcutSheet):
            if shortcutSheet.shortcuts.contains(where: { $0.id == item.itemID }) {
                requestShortcutJump(applicationID: application.id, sheetID: shortcutSheet.id, shortcutID: item.itemID)
            }
        }
        return true
    }
}
