import Combine
import Foundation

@MainActor
final class ShortcutStore: ObservableObject {
    @Published private(set) var applications: [ShortcutApplication]
    @Published private(set) var hotKey: HotKeyConfiguration

    private let storageURL: URL
    private let encoder: JSONEncoder
    private let decoder = JSONDecoder()

    var pinnedApplications: [ShortcutApplication] {
        applications.filter(\.isPinned)
    }

    var otherApplications: [ShortcutApplication] {
        applications.filter { !$0.isPinned }
    }

    private static func pinnedFirst(_ applications: [ShortcutApplication]) -> [ShortcutApplication] {
        applications.filter(\.isPinned) + applications.filter { !$0.isPinned }
    }

    init(storageURL: URL? = nil) throws {
        if let storageURL {
            self.storageURL = storageURL
        } else {
            guard let supportDirectory = FileManager.default.urls(
                for: .applicationSupportDirectory,
                in: .userDomainMask
            ).first else {
                throw ShortcutStoreError.storageUnavailable
            }
            self.storageURL = supportDirectory
                .appendingPathComponent("DashCues", isDirectory: true)
                .appendingPathComponent("shortcuts.json")
        }

        encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]

        if FileManager.default.fileExists(atPath: self.storageURL.path) {
            let snapshot = try decoder.decode(ShortcutStoreSnapshot.self, from: Data(contentsOf: self.storageURL))
            guard ShortcutStoreSnapshot.supportedSchemaVersions.contains(snapshot.schemaVersion) else {
                throw ShortcutStoreError.unsupportedSchema(snapshot.schemaVersion)
            }
            applications = Self.pinnedFirst(snapshot.applications)
            hotKey = snapshot.hotKey
            if snapshot.schemaVersion != ShortcutStoreSnapshot.currentSchemaVersion {
                try persist()
            }
        } else {
            applications = ShortcutCatalog.builtIns
            hotKey = .defaultValue
            try persist()
        }
    }

    func application(id: String) -> ShortcutApplication? {
        applications.first { $0.id == id }
    }

    func searchKeyValueItems(_ query: String, applicationID: String) -> [KeyValueSearchResult] {
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty, let application = application(id: applicationID) else { return [] }

        return application.keyValueCheatsheets.flatMap { cheatsheet in
            cheatsheet.items.compactMap { item in
                guard item.key.localizedCaseInsensitiveContains(query)
                        || item.value.localizedCaseInsensitiveContains(query)
                        || item.tags.contains(where: { $0.localizedCaseInsensitiveContains(query) })
                else {
                    return nil
                }
                return KeyValueSearchResult(
                    cheatsheetID: cheatsheet.id,
                    cheatsheetName: cheatsheet.name,
                    item: item
                )
            }
        }
    }

    func searchAllSheets(query: String, in application: ShortcutApplication) -> [SheetSearchResultSection] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }

        var sections: [SheetSearchResultSection] = []

        for sheet in application.sheets {
            switch sheet {
            case .keyValue(let cheatsheet):
                let matches = cheatsheet.items.filter { item in
                    item.key.localizedCaseInsensitiveContains(trimmed)
                        || item.value.localizedCaseInsensitiveContains(trimmed)
                        || item.tags.contains(where: { $0.localizedCaseInsensitiveContains(trimmed) })
                }
                if !matches.isEmpty {
                    sections.append(
                        SheetSearchResultSection(
                            id: cheatsheet.id,
                            sheetID: cheatsheet.id,
                            sheetName: cheatsheet.name,
                            kind: .keyValue,
                            keyValueItems: matches.map { (cheatsheet, $0) },
                            shortcuts: []
                        )
                    )
                }
            case .shortcuts(let shortcutSheet):
                let matches = shortcutSheet.shortcuts.filter { item in
                    item.title.localizedCaseInsensitiveContains(trimmed)
                        || item.keys.joined().localizedCaseInsensitiveContains(trimmed)
                        || item.tags.contains { $0.localizedCaseInsensitiveContains(trimmed) }
                }
                if !matches.isEmpty {
                    sections.append(
                        SheetSearchResultSection(
                            id: shortcutSheet.id,
                            sheetID: shortcutSheet.id,
                            sheetName: shortcutSheet.name,
                            kind: .shortcuts,
                            keyValueItems: [],
                            shortcuts: matches.map { (shortcutSheet, $0) }
                        )
                    )
                }
            }
        }

        return sections
    }

    func setPinned(_ isPinned: Bool, applicationID: String) throws {
        guard var app = application(id: applicationID) else {
            throw ShortcutStoreError.applicationNotFound
        }
        guard app.isPinned != isPinned else { return }
        app.isPinned = isPinned
        var updated = applications.filter { $0.id != applicationID }
        // Newly pinned apps go to the very top; unpinned apps go to the top of the unpinned section.
        let insertIndex = isPinned ? 0 : updated.filter(\.isPinned).count
        updated.insert(app, at: insertIndex)
        try commit(applications: updated, hotKey: hotKey)
    }

    func moveApplications(fromOffsets: IndexSet, toOffset: Int) throws {
        var updated = applications
        updated.move(fromOffsets: fromOffsets, toOffset: toOffset)
        try commit(applications: updated, hotKey: hotKey)
    }

    func addApplication(name: String, bundleIdentifier: String, symbolName: String, customIconData: Data? = nil) throws -> String {
        guard !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw ShortcutStoreError.invalidApplication
        }
        guard !applications.contains(where: {
            $0.name.localizedCaseInsensitiveCompare(name) == .orderedSame
        }) else {
            throw ShortcutStoreError.duplicateApplication
        }

        let application = ShortcutApplication(
            name: name.trimmingCharacters(in: .whitespacesAndNewlines),
            bundleIdentifier: bundleIdentifier.trimmingCharacters(in: .whitespacesAndNewlines),
            symbolName: symbolName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "app" : symbolName,
            customIconData: customIconData
        )
        try commit(applications: applications + [application], hotKey: hotKey)
        return application.id
    }

    func updateApplicationDetails(
        id: String,
        name: String,
        bundleIdentifier: String,
        symbolName: String,
        customIconData: Data?? = .none,
        tagEdits: [TagEdit]? = nil,
        sheetEdits: [SheetEdit]? = nil
    ) throws {
        guard !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw ShortcutStoreError.invalidApplication
        }
        if let tagEdits {
            let names = tagEdits.map { TagList.key($0.name) }
            guard !names.contains("") else { throw ShortcutStoreError.invalidTag }
            guard Set(names).count == names.count else { throw ShortcutStoreError.duplicateTag }
        }
        if applications.contains(where: {
            $0.id != id && $0.name.localizedCaseInsensitiveCompare(name) == .orderedSame
        }) {
            throw ShortcutStoreError.duplicateApplication
        }
        guard let existing = application(id: id) else { throw ShortcutStoreError.applicationNotFound }
        let editedSheets = try sheetEdits.map { try Self.applying($0, to: existing.sheets) }
        try updateApplication(id) {
            if let editedSheets { $0.sheets = editedSheets }
            $0.name = name.trimmingCharacters(in: .whitespacesAndNewlines)
            $0.bundleIdentifier = bundleIdentifier.trimmingCharacters(in: .whitespacesAndNewlines)
            $0.symbolName = symbolName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "app" : symbolName
            // .none leaves the icon untouched; .some(nil) removes the custom icon.
            if let customIconData { $0.customIconData = customIconData }
            if let tagEdits { $0.applyTagEdits(tagEdits) }
        }
    }

    func deleteApplication(id: String) throws {
        guard application(id: id) != nil else {
            throw ShortcutStoreError.applicationNotFound
        }
        try commit(applications: applications.filter { $0.id != id }, hotKey: hotKey)
    }

    @discardableResult
    func createSheet(kind: SheetKind, name: String, applicationID: String) throws -> String {
        let cleanedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let app = application(id: applicationID) else { throw ShortcutStoreError.applicationNotFound }
        if let error = AppSheet.nameError(cleanedName, excludingID: nil, among: app.sheets.map { ($0.id, $0.name) }) {
            throw error
        }
        let sheet: AppSheet = switch kind {
        case .shortcuts: .shortcuts(ShortcutSheet(name: cleanedName))
        case .keyValue: .keyValue(KeyValueCheatsheet(name: cleanedName))
        }
        try updateApplication(applicationID) { $0.sheets.append(sheet) }
        return sheet.id
    }

    /// Sheets missing from `edits` are deleted; the rest take the edits' order and names. Types never change.
    private static func applying(_ edits: [SheetEdit], to sheets: [AppSheet]) throws -> [AppSheet] {
        let byID = Dictionary(uniqueKeysWithValues: sheets.map { ($0.id, $0) })
        var seen = Set<String>()
        var result: [AppSheet] = []
        for edit in edits {
            guard let sheet = byID[edit.id], seen.insert(edit.id).inserted else {
                throw ShortcutStoreError.cheatsheetNotFound
            }
            let name = edit.name.trimmingCharacters(in: .whitespacesAndNewlines)
            if let error = AppSheet.nameError(name, excludingID: edit.id, among: edits.map { ($0.id, $0.name) }) {
                throw error
            }
            result.append(sheet.renamed(name))
        }
        return result
    }

    func saveShortcut(_ shortcut: ShortcutItem, applicationID: String, sheetID: String? = nil, insertingAfter anchorID: String? = nil) throws {
        guard !shortcut.isBlank,
              shortcut.keys.allSatisfy({ !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }) else {
            throw ShortcutStoreError.invalidShortcut
        }
        try updateApplication(applicationID) { app in
            var shortcut = shortcut
            shortcut.tags = app.canonicalTags(shortcut.tags)
            app.saveShortcut(shortcut, sheetID: sheetID, insertingAfter: anchorID)
            app.syncTags()
        }
    }

    func deleteShortcut(id: String, applicationID: String, sheetID: String? = nil) throws {
        try updateApplication(applicationID) { app in
            app.deleteShortcut(id: id, sheetID: sheetID)
        }
    }

    func deleteShortcuts(ids: Set<String>, applicationID: String, sheetID: String? = nil) throws {
        try updateApplication(applicationID) { app in
            app.deleteShortcuts(ids: ids, sheetID: sheetID)
        }
    }

    @discardableResult
    func createKeyValueCheatsheet(name: String, applicationID: String) throws -> String {
        let cleanedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanedName.isEmpty else { throw ShortcutStoreError.invalidCheatsheetName }
        guard let app = application(id: applicationID) else { throw ShortcutStoreError.applicationNotFound }
        guard !app.sheets.contains(where: {
            Self.cheatsheetNameKey($0.name) == Self.cheatsheetNameKey(cleanedName)
        }) else {
            throw ShortcutStoreError.duplicateCheatsheetName
        }

        let cheatsheet = KeyValueCheatsheet(name: cleanedName)
        try updateApplication(applicationID) { $0.sheets.append(.keyValue(cheatsheet)) }
        return cheatsheet.id
    }

    func renameKeyValueCheatsheet(id: String, name: String, applicationID: String) throws {
        let cleanedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanedName.isEmpty else { throw ShortcutStoreError.invalidCheatsheetName }
        guard let app = application(id: applicationID) else { throw ShortcutStoreError.applicationNotFound }
        guard app.sheets.contains(where: { $0.id == id && $0.kind == .keyValue }) else {
            throw ShortcutStoreError.cheatsheetNotFound
        }
        guard !app.sheets.contains(where: {
            $0.id != id && Self.cheatsheetNameKey($0.name) == Self.cheatsheetNameKey(cleanedName)
        }) else {
            throw ShortcutStoreError.duplicateCheatsheetName
        }

        try updateApplication(applicationID) { app in
            guard let index = app.sheets.firstIndex(where: { $0.id == id }) else { return }
            guard case .keyValue(var cheatsheet) = app.sheets[index] else { return }
            cheatsheet.name = cleanedName
            app.sheets[index] = .keyValue(cheatsheet)
        }
    }

    func deleteKeyValueCheatsheet(id: String, applicationID: String) throws {
        guard let app = application(id: applicationID) else { throw ShortcutStoreError.applicationNotFound }
        guard app.sheets.contains(where: { $0.id == id && $0.kind == .keyValue }) else {
            throw ShortcutStoreError.cheatsheetNotFound
        }
        try updateApplication(applicationID) { app in
            app.sheets.removeAll { $0.id == id }
        }
    }

    func saveKeyValueItem(
        _ item: KeyValueItem,
        cheatsheetID: String,
        applicationID: String,
        insertingAfter anchorID: String? = nil
    ) throws {
        guard !item.isBlank else { throw ShortcutStoreError.invalidKeyValueItem }
        guard let app = application(id: applicationID) else { throw ShortcutStoreError.applicationNotFound }
        var item = item
        item.tags = app.canonicalTags(item.tags)
        try updateKeyValueCheatsheet(cheatsheetID, applicationID: applicationID) { cheatsheet in
            if let index = cheatsheet.items.firstIndex(where: { $0.id == item.id }) {
                cheatsheet.items[index] = item
            } else {
                cheatsheet.items.insert(item) { $0.id == anchorID }
            }
        }
        try updateApplication(applicationID) { $0.syncTags() }
    }

    func deleteKeyValueItem(id: String, cheatsheetID: String, applicationID: String) throws {
        try deleteKeyValueItems(ids: [id], cheatsheetID: cheatsheetID, applicationID: applicationID)
    }

    func deleteKeyValueItems(ids: Set<String>, cheatsheetID: String, applicationID: String) throws {
        guard !ids.isEmpty else { return }
        try updateKeyValueCheatsheet(cheatsheetID, applicationID: applicationID) { cheatsheet in
            cheatsheet.items.removeAll { ids.contains($0.id) }
        }
    }

    func moveKeyValueItems(
        fromOffsets: IndexSet,
        toOffset: Int,
        cheatsheetID: String,
        applicationID: String
    ) throws {
        try updateKeyValueCheatsheet(cheatsheetID, applicationID: applicationID) { cheatsheet in
            cheatsheet.items.move(fromOffsets: fromOffsets, toOffset: toOffset)
        }
    }

    func updateKeyValueLayout(
        cheatsheetID: String,
        applicationID: String,
        columnOrder: [KeyValueColumn]? = nil,
        keyWidth: Double? = nil,
        valueWidth: Double? = nil,
        tagWidth: Double? = nil,
        showsTagColumn: Bool? = nil,
        sort: KeyValueSort? = nil
    ) throws {
        try updateKeyValueCheatsheet(cheatsheetID, applicationID: applicationID) { cheatsheet in
            if let columnOrder {
                cheatsheet.columnOrder = KeyValueTableLayout.normalized(columnOrder)
            }
            if let keyWidth {
                cheatsheet.keyWidth = keyWidth
            }
            if let valueWidth {
                cheatsheet.valueWidth = valueWidth
            }
            if let tagWidth {
                cheatsheet.tagWidth = tagWidth
            }
            if let showsTagColumn {
                cheatsheet.showsTagColumn = showsTagColumn
            }
            if let sort {
                cheatsheet.sort = sort
            }
        }
    }

    func updateShortcutSheetSort(_ sort: KeyValueSort, sheetID: String, applicationID: String) throws {
        guard let app = application(id: applicationID) else { throw ShortcutStoreError.applicationNotFound }
        guard let index = app.sheets.firstIndex(where: { $0.id == sheetID && $0.kind == .shortcuts }) else {
            throw ShortcutStoreError.cheatsheetNotFound
        }
        try updateApplication(applicationID) { app in
            guard case .shortcuts(var sheet) = app.sheets[index] else { return }
            sheet.sort = sort
            app.sheets[index] = .shortcuts(sheet)
        }
    }

    func updateShortcutSheetCaseSensitiveRecording(_ enabled: Bool, sheetID: String, applicationID: String) throws {
        guard let app = application(id: applicationID) else { throw ShortcutStoreError.applicationNotFound }
        guard let index = app.sheets.firstIndex(where: { $0.id == sheetID && $0.kind == .shortcuts }) else {
            throw ShortcutStoreError.cheatsheetNotFound
        }
        try updateApplication(applicationID) { app in
            guard case .shortcuts(var sheet) = app.sheets[index] else { return }
            sheet.caseSensitiveRecording = enabled
            app.sheets[index] = .shortcuts(sheet)
        }
    }

    func hasDuplicateKey(
        _ key: String,
        cheatsheetID: String,
        applicationID: String,
        excludingItemID: String? = nil
    ) -> Bool {
        let normalizedKey = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !normalizedKey.isEmpty,
              let cheatsheet = application(id: applicationID)?.keyValueCheatsheets.first(where: { $0.id == cheatsheetID })
        else {
            return false
        }
        return cheatsheet.items.contains { item in
            item.id != excludingItemID
                && !item.key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                && item.key.trimmingCharacters(in: .whitespacesAndNewlines) == normalizedKey
        }
    }

    func updateHotKey(_ configuration: HotKeyConfiguration) throws {
        try commit(applications: applications, hotKey: configuration)
    }

    func exportBackup(to url: URL) throws {
        try encoder.encode(snapshot()).write(to: url, options: .atomic)
    }

    func restoreBackup(from url: URL) throws {
        let imported = try decoder.decode(ShortcutStoreSnapshot.self, from: Data(contentsOf: url))
        guard ShortcutStoreSnapshot.supportedSchemaVersions.contains(imported.schemaVersion) else {
            throw ShortcutStoreError.unsupportedSchema(imported.schemaVersion)
        }
        try validateBackup(imported)
        try commit(applications: imported.applications, hotKey: imported.hotKey)
    }

    private func updateApplication(
        _ id: String,
        update: (inout ShortcutApplication) -> Void
    ) throws {
        var updatedApplications = applications
        guard let index = updatedApplications.firstIndex(where: { $0.id == id }) else {
            throw ShortcutStoreError.applicationNotFound
        }
        update(&updatedApplications[index])
        try commit(applications: updatedApplications, hotKey: hotKey)
    }

    private func updateKeyValueCheatsheet(
        _ cheatsheetID: String,
        applicationID: String,
        update: (inout KeyValueCheatsheet) -> Void
    ) throws {
        guard let app = application(id: applicationID) else { throw ShortcutStoreError.applicationNotFound }
        guard let index = app.sheets.firstIndex(where: { $0.id == cheatsheetID && $0.kind == .keyValue }) else {
            throw ShortcutStoreError.cheatsheetNotFound
        }
        try updateApplication(applicationID) { app in
            guard case .keyValue(var cheatsheet) = app.sheets[index] else { return }
            update(&cheatsheet)
            app.sheets[index] = .keyValue(cheatsheet)
        }
    }

    private static func cheatsheetNameKey(_ name: String) -> String {
        name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    private func snapshot(
        applications: [ShortcutApplication]? = nil,
        hotKey: HotKeyConfiguration? = nil
    ) -> ShortcutStoreSnapshot {
        ShortcutStoreSnapshot(
            schemaVersion: ShortcutStoreSnapshot.currentSchemaVersion,
            applications: applications ?? self.applications,
            hotKey: hotKey ?? self.hotKey
        )
    }

    private func commit(
        applications newApplications: [ShortcutApplication],
        hotKey newHotKey: HotKeyConfiguration
    ) throws {
        let oldApplications = applications
        let oldHotKey = hotKey
        applications = Self.pinnedFirst(newApplications)
        hotKey = newHotKey
        do {
            try persist()
        } catch {
            applications = oldApplications
            hotKey = oldHotKey
            throw error
        }
    }

    private func persist() throws {
        let directory = storageURL.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try encoder.encode(snapshot()).write(to: storageURL, options: .atomic)
    }

    private func validateBackup(_ snapshot: ShortcutStoreSnapshot) throws {
        let applicationIDs = snapshot.applications.map(\.id)
        let applicationNames = snapshot.applications.map { $0.name.lowercased() }
        let allowedModifiers = HotKeyModifiers.command
            | HotKeyModifiers.shift
            | HotKeyModifiers.option
            | HotKeyModifiers.control
        let hotKeyIsValid = snapshot.hotKey.keyCode <= 127
            && snapshot.hotKey.modifiers != 0
            && snapshot.hotKey.modifiers & ~allowedModifiers == 0

        guard hotKeyIsValid,
              Set(applicationIDs).count == applicationIDs.count,
              Set(applicationNames).count == applicationNames.count,
              snapshot.applications.allSatisfy({ application in
                  !application.id.isEmpty
                      && !application.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                      && Set(application.shortcuts.map(\.id)).count == application.shortcuts.count
                      && application.shortcuts.allSatisfy { shortcut in
                          !shortcut.id.isEmpty
                              && !shortcut.isBlank
                              && shortcut.keys.allSatisfy {
                                  !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                              }
                      }
                      && Set(application.sheets.map(\.id)).count == application.sheets.count
                      && Set(application.sheets.map { Self.cheatsheetNameKey($0.name) }).count
                          == application.sheets.count
                      && application.sheets.allSatisfy {
                          !$0.id.isEmpty && !$0.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                      }
                      && application.keyValueCheatsheets.allSatisfy { cheatsheet in
                          !cheatsheet.id.isEmpty
                              && !cheatsheet.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                              && Set(cheatsheet.items.map(\.id)).count == cheatsheet.items.count
                              && cheatsheet.items.allSatisfy {
                              !$0.id.isEmpty && !$0.isBlank
                              }
                      }
              }) else {
            throw ShortcutStoreError.invalidBackup
        }
    }
}
