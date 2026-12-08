import Combine
import Foundation

/// Owns the single in-progress inline edit of a Key-Value table row, including save/cancel,
/// validation, and the save/discard/continue prompt shown before navigating away.
@MainActor
final class KeyValueEditSession: ObservableObject {
    enum Column { case key, value, tag }
    enum LeaveResolution { case save, discard, continueEditing }

    @Published private(set) var editingEntryID: String?
    @Published private(set) var focusColumn: Column = .key
    @Published private(set) var focusRequestToken = 0
    @Published private(set) var isNewEntry = false
    /// For a new entry: the row it will be inserted below (nil appends at the end).
    @Published private(set) var insertionAnchorID: String?
    @Published private(set) var validationMessage: String?
    @Published private(set) var isPromptingToLeave = false
    /// Tags being edited; only changeable while the tag column is shown.
    @Published private(set) var draftTags: [String] = []
    @Published var draftKey = "" {
        didSet {
            if validationMessage != nil { validationMessage = nil }
        }
    }
    @Published var draftValue = "" {
        didSet {
            if validationMessage != nil { validationMessage = nil }
        }
    }

    private let store: ShortcutStore
    private var original = KeyValueEntry(id: "", key: "", value: "")
    private var cheatsheetID = ""
    private var applicationID = ""
    private var pendingLeave: (() -> Void)?

    init(store: ShortcutStore) {
        self.store = store
    }

    var isEditing: Bool { editingEntryID != nil }

    var hasUnsavedChanges: Bool {
        isEditing && (draftKey != original.key || draftValue != original.value || draftTags != original.tags)
    }

    var hasDuplicateKeyWarning: Bool {
        guard isEditing else { return false }
        return store.hasDuplicateKey(
            draftKey,
            cheatsheetID: cheatsheetID,
            applicationID: applicationID,
            excludingEntryID: original.id
        )
    }

    /// Tags are editable only while the sheet's tag column is shown.
    var canEditTags: Bool {
        guard isEditing else { return false }
        return store.application(id: applicationID)?
            .keyValueCheatsheets.first { $0.id == cheatsheetID }?.showsTagColumn == true
    }

    /// Tags of the app library that the draft does not use yet.
    var availableTags: [String] {
        let used = Set(draftTags.map(TagList.key))
        return (store.application(id: applicationID)?.tags ?? []).filter { !used.contains(TagList.key($0)) }
    }

    /// Adds a tag from the app library; returns false when it is unknown, already used, or tags are not editable.
    @discardableResult
    func addTag(_ tag: String) -> Bool {
        guard canEditTags,
              let app = store.application(id: applicationID),
              let known = app.tags.first(where: { TagList.key($0) == TagList.key(tag) }),
              !draftTags.contains(where: { TagList.key($0) == TagList.key(known) }) else { return false }
        draftTags.append(known)
        return true
    }

    /// Applies typed text as a tag: the library's spelling when it already exists (ignoring case), otherwise
    /// a new tag that joins the shared app library when the entry is saved. Returns false for blank or
    /// duplicate input, or when tags are not editable.
    @discardableResult
    func addOrCreateTag(_ text: String) -> Bool {
        guard canEditTags else { return false }
        let name = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return false }
        if let known = store.application(id: applicationID)?.tags.first(where: { TagList.key($0) == TagList.key(name) }) {
            return addTag(known)
        }
        guard !draftTags.contains(where: { TagList.key($0) == TagList.key(name) }) else { return false }
        draftTags.append(name)
        return true
    }

    func removeTag(_ tag: String) {
        guard canEditTags else { return }
        draftTags.removeAll { TagList.key($0) == TagList.key(tag) }
    }

    func focus(_ column: Column) {
        focusColumn = column
        focusRequestToken &+= 1
    }

    func syncFocusColumnFromUserInteraction(_ column: Column) {
        if focusColumn != column {
            focusColumn = column
        }
    }

    func begin(entry: KeyValueEntry, column: Column, cheatsheetID: String, applicationID: String) {
        if editingEntryID == entry.id {
            focus(column)
            return
        }
        guard !hasUnsavedChanges else {
            promptToLeave { [weak self] in
                self?.begin(entry: entry, column: column, cheatsheetID: cheatsheetID, applicationID: applicationID)
            }
            return
        }
        start(entry: entry, column: column, isNew: false, cheatsheetID: cheatsheetID, applicationID: applicationID)
    }

    @discardableResult
    func beginNew(
        cheatsheetID: String,
        applicationID: String,
        insertingAfter anchorID: String? = nil,
        initialTags: [String] = []
    ) -> String? {
        let entry = KeyValueEntry(key: "", value: "", tags: initialTags)
        guard !hasUnsavedChanges else {
            promptToLeave { [weak self] in
                _ = self?.beginNew(
                    cheatsheetID: cheatsheetID, applicationID: applicationID,
                    insertingAfter: anchorID, initialTags: initialTags
                )
            }
            return nil
        }
        start(entry: entry, column: .key, isNew: true, cheatsheetID: cheatsheetID, applicationID: applicationID)
        insertionAnchorID = anchorID
        return entry.id
    }

    /// Returns true when the edit was saved (or had nothing to save); false keeps editing.
    @discardableResult
    func save() -> Bool {
        guard isEditing else { return true }
        var entry = original
        entry.key = draftKey
        entry.value = draftValue
        entry.tags = canEditTags ? draftTags : original.tags
        guard !entry.isBlank else {
            validationMessage = ShortcutStoreError.invalidKeyValueEntry.localizedDescription
            return false
        }
        guard isNewEntry || hasUnsavedChanges else {
            finish()
            return true
        }
        do {
            try store.saveKeyValueEntry(
                entry,
                cheatsheetID: cheatsheetID,
                applicationID: applicationID,
                insertingAfter: isNewEntry ? insertionAnchorID : nil
            )
        } catch {
            validationMessage = error.localizedDescription
            return false
        }
        finish()
        return true
    }

    func cancel() {
        finish()
    }

    /// Runs `proceed` now, or after the user resolves the unsaved-changes prompt.
    func requestLeave(_ proceed: @escaping () -> Void) {
        guard hasUnsavedChanges else {
            proceed()
            return
        }
        promptToLeave(proceed)
    }

    func resolveLeave(_ resolution: LeaveResolution) {
        guard isPromptingToLeave else { return }
        let proceed = pendingLeave
        isPromptingToLeave = false
        pendingLeave = nil
        switch resolution {
        case .continueEditing:
            focusRequestToken &+= 1
            return
        case .save:
            guard save() else {
                focusRequestToken &+= 1
                return
            }
        case .discard:
            finish()
        }
        proceed?()
    }

    private func promptToLeave(_ proceed: @escaping () -> Void) {
        pendingLeave = proceed
        isPromptingToLeave = true
    }

    private func start(entry: KeyValueEntry, column: Column, isNew: Bool, cheatsheetID: String, applicationID: String) {
        finish()
        original = entry
        self.cheatsheetID = cheatsheetID
        self.applicationID = applicationID
        isNewEntry = isNew
        draftKey = entry.key
        draftValue = entry.value
        draftTags = entry.tags
        focusColumn = column
        focusRequestToken &+= 1
        editingEntryID = entry.id
        validationMessage = nil
    }

    private func finish() {
        editingEntryID = nil
        isNewEntry = false
        insertionAnchorID = nil
        validationMessage = nil
        draftKey = ""
        draftValue = ""
        draftTags = []
    }
}

extension KeyValueEditSession.Column {
    init(_ column: KeyValueColumn) {
        switch column {
        case .key: self = .key
        case .value: self = .value
        case .tag: self = .tag
        }
    }

    var tableColumn: KeyValueColumn {
        switch self {
        case .key: .key
        case .value: .value
        case .tag: .tag
        }
    }
}
