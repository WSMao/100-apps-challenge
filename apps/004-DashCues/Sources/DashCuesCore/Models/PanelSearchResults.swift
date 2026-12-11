import Foundation

/// Shared match helpers used by both the main-window search results and the menu panel.
enum SearchHighlight {
    /// Trimmed, non-empty terms.
    static func normalized(_ terms: [String]) -> [String] {
        terms.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    }

    /// Every case-insensitive occurrence of any term in `text`.
    static func ranges(of terms: [String], in text: String) -> [Range<String.Index>] {
        var found: [Range<String.Index>] = []
        for term in normalized(terms) {
            var start = text.startIndex
            while start < text.endIndex,
                  let range = text.range(of: term, options: .caseInsensitive, range: start..<text.endIndex) {
                found.append(range)
                start = range.upperBound
            }
        }
        return found
    }

    static func tagMatches(_ tag: String, terms: [String]) -> Bool {
        normalized(terms).contains { tag.localizedCaseInsensitiveContains($0) }
    }
}

struct PanelResultField: Equatable {
    let name: String
    let text: String
}

/// One matched Key-Value entry or shortcut, with the text of its copyable fields.
struct PanelResultItem: Identifiable, Equatable {
    enum Kind: Equatable { case keyValue, shortcut }

    /// Unique across the whole result tree.
    let id: String
    let appID: String
    let sheetID: String
    let itemID: String
    let kind: Kind
    let fields: [PanelResultField]
    let tags: [String]
    /// Tags containing a keyword: non-empty exactly when a tag is (one of) the reason(s) the item matched.
    let matchedTags: [String]
    let notes: String
    /// Separate key caps of a shortcut (empty for Key-Value items).
    var keys: [String] = []
}

struct PanelResultSheet: Identifiable, Equatable {
    let id: String
    let name: String
    let kind: SheetKind
    let items: [PanelResultItem]
}

struct PanelResultApp: Identifiable, Equatable {
    let id: String
    let name: String
    let sheets: [PanelResultSheet]
}

/// App → Sheet → item hierarchy for the committed keyword chips.
struct PanelSearchResults: Equatable {
    var terms: [String] = []
    var apps: [PanelResultApp] = []

    var isEmpty: Bool { apps.isEmpty }
    var items: [PanelResultItem] { apps.flatMap { $0.sheets.flatMap(\.items) } }
}

/// Pure result generator: the same match rules as `ShortcutStore.searchAllSheets`, extended with
/// App/Sheet name matches, several AND-ed keywords and chip scoping.
enum PanelResultGenerator {
    static func results(chips: [FilterChip], applications: [ShortcutApplication]) -> PanelSearchResults {
        scopedResults(chips: chips, applications: applications, requiresKeyword: true)
    }

    /// With `requiresKeyword: false` an App/Sheet-only scope yields all of its items (used by pinned windows).
    static func scopedResults(chips: [FilterChip], applications: [ShortcutApplication], requiresKeyword: Bool) -> PanelSearchResults {
        var appID: String?
        var sheetID: String?
        var keywords: [String] = []
        for chip in chips {
            switch chip {
            case .app(let id): appID = id
            case .sheet(let id): sheetID = id
            case .keyword(let text): keywords.append(text)
            }
        }
        keywords = SearchHighlight.normalized(keywords)
        guard !keywords.isEmpty || !requiresKeyword else { return PanelSearchResults() }

        let resultApps: [PanelResultApp] = applications.compactMap { app in
            guard appID == nil || app.id == appID else { return nil }
            let sheets: [PanelResultSheet] = app.sheets.compactMap { sheet in
                guard sheetID == nil || sheet.id == sheetID else { return nil }
                let items = items(in: sheet, app: app, keywords: keywords)
                return items.isEmpty ? nil : PanelResultSheet(id: sheet.id, name: sheet.name, kind: sheet.kind, items: items)
            }
            return sheets.isEmpty ? nil : PanelResultApp(id: app.id, name: app.name, sheets: sheets)
        }
        return PanelSearchResults(terms: keywords, apps: resultApps)
    }

    private static func items(in sheet: AppSheet, app: ShortcutApplication, keywords: [String]) -> [PanelResultItem] {
        func contains(_ text: String, _ keyword: String) -> Bool { text.localizedCaseInsensitiveContains(keyword) }
        func make(id: String, kind: PanelResultItem.Kind, fields: [PanelResultField], tags: [String], notes: String, keys: [String] = []) -> PanelResultItem? {
            let matches = keywords.allSatisfy { keyword in
                contains(app.name, keyword) || contains(sheet.name, keyword)
                    || fields.contains { contains($0.text, keyword) }
                    || tags.contains { contains($0, keyword) }
            }
            guard matches else { return nil }
            return PanelResultItem(
                id: "\(app.id)|\(sheet.id)|\(id)", appID: app.id, sheetID: sheet.id, itemID: id, kind: kind,
                fields: fields, tags: tags,
                matchedTags: tags.filter { SearchHighlight.tagMatches($0, terms: keywords) },
                notes: notes, keys: keys
            )
        }
        switch sheet {
        case .keyValue(let cheatsheet):
            return cheatsheet.entries.compactMap {
                make(id: $0.id, kind: .keyValue,
                     fields: [PanelResultField(name: "Key", text: $0.key), PanelResultField(name: "Value", text: $0.value)],
                     tags: $0.tags, notes: "")
            }
        case .shortcuts(let shortcutSheet):
            return shortcutSheet.shortcuts.compactMap {
                make(id: $0.id, kind: .shortcut,
                     fields: [PanelResultField(name: "標題", text: $0.title), PanelResultField(name: "按鍵", text: $0.keys.joined())],
                     tags: $0.tags, notes: $0.notes, keys: $0.keys)
            }
        }
    }
}
