@testable import DashCuesCore
import Foundation

/// Behavior checks for inline Key-Value table editing, exercised only through `KeyValueEditSession`'s public API.
enum KeyValueEditSessionSelfTest {
    @MainActor
    static func run(store: ShortcutStore) throws {
        let appID = try store.addApplication(name: "Edit Session App", bundleIdentifier: "com.example.edit-session", symbolName: "app")
        let sheetID = try store.createKeyValueCheatsheet(name: "Commands", applicationID: appID)
        let build = KeyValueItem(id: "build", key: "Build", value: "swift build")
        let test = KeyValueItem(id: "test", key: "Test", value: "swift test")
        try store.saveKeyValueItem(build, cheatsheetID: sheetID, applicationID: appID)
        try store.saveKeyValueItem(test, cheatsheetID: sheetID, applicationID: appID)

        func items() -> [KeyValueItem] {
            store.application(id: appID)?.keyValueCheatsheets.first { $0.id == sheetID }?.items ?? []
        }
        let session = KeyValueEditSession(store: store)

        // Editing starts in the clicked column and untouched drafts are not unsaved.
        let initialFocusToken = session.focusRequestToken
        session.begin(item: build, column: .value, cheatsheetID: sheetID, applicationID: appID)
        try check(session.editingItemID == "build" && session.focusColumn == .value, "Edit did not focus the clicked column.")
        try check(session.focusRequestToken > initialFocusToken, "Starting edit did not increment focusRequestToken.")
        let tokenAfterBegin = session.focusRequestToken
        session.focus(.key)
        try check(session.focusColumn == .key && session.focusRequestToken > tokenAfterBegin, "Programmatic column focus did not increment focusRequestToken.")
        let tokenAfterFocus = session.focusRequestToken
        session.syncFocusColumnFromUserInteraction(.value)
        try check(session.focusColumn == .value && session.focusRequestToken == tokenAfterFocus, "User interaction focus sync should not increment focusRequestToken.")
        try check(!session.hasUnsavedChanges, "Untouched draft counted as unsaved.")

        // Saving persists multiline text exactly.
        session.draftValue = "line one\nline two"
        try check(session.hasUnsavedChanges, "Changed draft was not unsaved.")
        try check(session.save(), "Valid edit did not save.")
        try check(items().first?.value == "line one\nline two", "Saved multiline value changed.")
        try check(session.editingItemID == nil, "Saving did not end editing.")

        // Cancel restores the saved value.
        session.begin(item: items()[0], column: .key, cheatsheetID: sheetID, applicationID: appID)
        session.draftKey = "Changed"
        session.cancel()
        try check(items()[0].key == "Build" && session.editingItemID == nil, "Cancel did not restore the saved value.")

        // Both fields blank is rejected and keeps editing; one blank field is allowed.
        session.begin(item: items()[1], column: .key, cheatsheetID: sheetID, applicationID: appID)
        session.draftKey = "  "
        session.draftValue = "\n"
        try check(!session.save(), "Fully blank item saved.")
        try check(session.validationMessage != nil && session.editingItemID == "test", "Blank item did not report validation.")
        session.draftKey = ""
        session.draftValue = "only value"
        try check(session.save() && items()[1].key.isEmpty, "Blank Key with Value was rejected.")

        // Duplicate keys warn (trimmed, case-sensitive) but never block saving.
        session.begin(item: items()[1], column: .key, cheatsheetID: sheetID, applicationID: appID)
        session.draftKey = " Build "
        try check(session.hasDuplicateKeyWarning, "Duplicate key did not warn.")
        session.draftKey = " build "
        try check(!session.hasDuplicateKeyWarning, "Different case should not trigger duplicate warning.")
        session.draftKey = "Unique"
        try check(!session.hasDuplicateKeyWarning, "Unique key warned.")
        session.draftKey = "BUILD"
        try check(session.save() && items()[1].key == "BUILD", "Duplicate key blocked saving.")

        // New items only exist once saved.
        let newID = session.beginNew(cheatsheetID: sheetID, applicationID: appID)
        try check(session.isNewItem && session.editingItemID == newID, "New item did not start editing.")
        try check(items().count == 2, "Unsaved new item was persisted.")
        session.draftKey = "Deploy"
        try check(session.save() && items().count == 3 && items()[2].key == "Deploy", "New item did not append on save.")
        _ = session.beginNew(cheatsheetID: sheetID, applicationID: appID)
        session.cancel()
        try check(items().count == 3, "Cancelled new item was persisted.")

        // Leaving without unsaved edits proceeds immediately.
        var left = 0
        session.requestLeave { left += 1 }
        try check(left == 1 && !session.isPromptingToLeave, "Leave without edits was interrupted.")

        // Leaving with unsaved edits asks first; each resolution behaves as offered.
        session.begin(item: items()[0], column: .key, cheatsheetID: sheetID, applicationID: appID)
        session.draftKey = "Dirty"
        session.requestLeave { left += 1 }
        try check(left == 1 && session.isPromptingToLeave, "Unsaved leave did not prompt.")
        let tokenBeforeContinue = session.focusRequestToken
        session.resolveLeave(.continueEditing)
        try check(left == 1 && !session.isPromptingToLeave && session.editingItemID == "build", "Continue editing lost the edit.")
        try check(session.focusRequestToken > tokenBeforeContinue, "Continue editing should increment focusRequestToken to restore field focus.")
        session.requestLeave { left += 1 }
        session.resolveLeave(.discard)
        try check(left == 2 && items()[0].key == "Build" && session.editingItemID == nil, "Discard did not restore and leave.")
        session.begin(item: items()[0], column: .key, cheatsheetID: sheetID, applicationID: appID)
        session.draftKey = "Saved on leave"
        session.requestLeave { left += 1 }
        session.resolveLeave(.save)
        try check(left == 3 && items()[0].key == "Saved on leave", "Save did not persist and leave.")
        session.begin(item: items()[0], column: .key, cheatsheetID: sheetID, applicationID: appID)
        session.draftKey = ""
        session.draftValue = ""
        session.requestLeave { left += 1 }
        session.resolveLeave(.save)
        try check(left == 3 && session.editingItemID != nil && !session.isPromptingToLeave, "Invalid save on leave did not keep editing.")
        session.cancel()

        try store.deleteApplication(id: appID)
    }

    @MainActor
    private static func check(_ condition: Bool, _ message: String) throws {
        guard condition else { throw EditSessionSelfTestError.failed(message) }
    }
}

private enum EditSessionSelfTestError: LocalizedError {
    case failed(String)

    var errorDescription: String? {
        switch self {
        case .failed(let message): "Key-Value edit session: \(message)"
        }
    }
}
