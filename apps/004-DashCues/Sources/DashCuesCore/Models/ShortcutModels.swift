import Foundation

enum TagList {
    static func clean(_ tag: String) -> String {
        tag.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func key(_ tag: String) -> String {
        clean(tag).lowercased()
    }

    /// Trims tags and drops empty and case-insensitive duplicates, keeping the first spelling.
    static func normalized(_ tags: [String]) -> [String] {
        var seen = Set<String>()
        var result: [String] = []
        for tag in tags.map(clean) where !tag.isEmpty && seen.insert(key(tag)).inserted {
            result.append(tag)
        }
        return result
    }
}

struct TagEdit: Equatable {
    /// The tag's current name in the app; the new name is `name`.
    var original: String
    var name: String
}

struct KeyValueItem: Codable, Identifiable, Equatable {
    var id: String
    var key: String
    var value: String
    /// 標籤 drawn from the app's tag library; the first one is used later for sorting.
    var tags: [String]

    init(id: String = UUID().uuidString, key: String, value: String, tags: [String] = []) {
        self.id = id
        self.key = key
        self.value = value
        self.tags = TagList.normalized(tags)
    }

    private enum CodingKeys: String, CodingKey {
        case id, key, value, tags
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        key = try container.decode(String.self, forKey: .key)
        value = try container.decode(String.self, forKey: .value)
        tags = TagList.normalized(try container.decodeIfPresent([String].self, forKey: .tags) ?? [])
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encode(key, forKey: .key)
        try container.encode(value, forKey: .value)
        try container.encode(tags, forKey: .tags)
    }

    var isBlank: Bool {
        key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

enum KeyValueColumn: String, Codable, Equatable, CaseIterable {
    case key
    case value
    case tag

    var title: String {
        switch self {
        case .key: "Key"
        case .value: "Value"
        case .tag: "標籤"
        }
    }
}

/// How a Key-Value sheet's items are arranged for viewing; never changes the stored order.
enum KeyValueSort: String, Codable, Equatable, CaseIterable {
    case none
    case tag

    var title: String {
        switch self {
        case .none: "無"
        case .tag: "標籤"
        }
    }

    /// Row drag-reordering only makes sense while the view matches the stored order.
    var allowsReordering: Bool { self == .none }

    static let reorderDisabledHint = "切換為無才能排序"
}

/// One 標籤 group of a sorted Key-Value sheet; `tag` is nil for items without any tag.
struct KeyValueGroup: Identifiable, Equatable {
    static let unclassifiedTitle = "未分類"

    let tag: String?
    var items: [KeyValueItem]

    var id: String { tag.map { "tag:\($0)" } ?? "unclassified" }
    var title: String { tag ?? Self.unclassifiedTitle }
}

enum KeyValueGrouping {
    /// Groups items by their first tag in the order of the app's tag library; items without
    /// a tag go to a final 「未分類」 group. Empty groups are omitted.
    static func groups(items: [KeyValueItem], library: [String]) -> [KeyValueGroup] {
        var order = library
        var buckets: [String: [KeyValueItem]] = [:]
        var unclassified: [KeyValueItem] = []
        for item in items {
            guard let first = item.tags.first else {
                unclassified.append(item)
                continue
            }
            let key = TagList.key(first)
            if !order.contains(where: { TagList.key($0) == key }) { order.append(first) }
            buckets[key, default: []].append(item)
        }
        var result = order.compactMap { name -> KeyValueGroup? in
            guard let bucket = buckets[TagList.key(name)] else { return nil }
            return KeyValueGroup(tag: name, items: bucket)
        }
        if !unclassified.isEmpty { result.append(KeyValueGroup(tag: nil, items: unclassified)) }
        return result
    }

    /// The tag a new item inserted below `anchorID` takes so it lands in the anchor's group.
    static func tagsForNewItem(after anchorID: String?, in items: [KeyValueItem]) -> [String] {
        guard let anchorID, let first = items.first(where: { $0.id == anchorID })?.tags.first else { return [] }
        return [first]
    }
}

/// One 標籤 group of a sorted shortcut sheet; `tag` is nil for shortcuts without any tag.
struct ShortcutGroup: Identifiable, Equatable {
    let tag: String?
    var items: [ShortcutItem]

    var id: String { tag.map { "tag:\($0)" } ?? "unclassified" }
    var title: String { tag ?? KeyValueGroup.unclassifiedTitle }
}

enum ShortcutGrouping {
    /// Same rules as Key-Value grouping: first tag, tag-library order, 「未分類」 last, empty groups omitted.
    static func groups(items: [ShortcutItem], library: [String]) -> [ShortcutGroup] {
        let proxies = items.map { KeyValueItem(id: $0.id, key: "", value: "", tags: $0.tags) }
        let byID = Dictionary(items.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return KeyValueGrouping.groups(items: proxies, library: library).map { group in
            ShortcutGroup(tag: group.tag, items: group.items.compactMap { byID[$0.id] })
        }
    }

    /// The tag a new shortcut inserted below `anchorID` takes so it lands in the anchor's group.
    static func tagsForNewItem(after anchorID: String?, in items: [ShortcutItem]) -> [String] {
        guard let anchorID, let first = items.first(where: { $0.id == anchorID })?.tags.first else { return [] }
        return [first]
    }
}

struct KeyValueTableLayout: Codable, Equatable {
    static let minColumnWidth: Double = 120
    static let defaultOrder: [KeyValueColumn] = [.key, .value]

    var columnOrder: [KeyValueColumn]
    var keyWidth: Double?
    var valueWidth: Double?
    var tagWidth: Double?
    /// Whether the 標籤 column is shown; stored per Key-Value sheet, off by default.
    var showsTagColumn: Bool
    /// How items are arranged for viewing; stored per Key-Value sheet, 無 by default.
    var sort: KeyValueSort

    init(
        columnOrder: [KeyValueColumn] = defaultOrder,
        keyWidth: Double? = nil,
        valueWidth: Double? = nil,
        showsTagColumn: Bool = false,
        tagWidth: Double? = nil,
        sort: KeyValueSort = .none
    ) {
        self.sort = sort
        self.columnOrder = Self.normalized(columnOrder)
        self.keyWidth = keyWidth
        self.valueWidth = valueWidth
        self.tagWidth = tagWidth
        self.showsTagColumn = showsTagColumn
    }

    /// Key and Value are always present; 標籤 stays wherever it was placed and is otherwise left out.
    static func normalized(_ order: [KeyValueColumn]) -> [KeyValueColumn] {
        var result: [KeyValueColumn] = []
        for col in order where !result.contains(col) {
            result.append(col)
        }
        for col in [KeyValueColumn.key, .value] where !result.contains(col) {
            result.append(col)
        }
        return result
    }

    /// Every column in display order; 標籤 follows the others until it has been placed.
    var displayOrder: [KeyValueColumn] {
        columnOrder.contains(.tag) ? columnOrder : columnOrder + [.tag]
    }

    /// The columns currently shown, in display order.
    var visibleColumns: [KeyValueColumn] {
        displayOrder.filter { $0 != .tag || showsTagColumn }
    }

    func width(of column: KeyValueColumn) -> Double? {
        switch column {
        case .key: keyWidth
        case .value: valueWidth
        case .tag: tagWidth
        }
    }

    /// The column order after dragging `column` onto `target`; hidden 標籤 stays out unless already placed.
    func reorderedColumns(moving column: KeyValueColumn, onto target: KeyValueColumn) -> [KeyValueColumn] {
        var order = displayOrder
        guard column != target, let from = order.firstIndex(of: column), let to = order.firstIndex(of: target) else {
            return columnOrder
        }
        order.remove(at: from)
        order.insert(column, at: to)
        return columnOrder.contains(.tag) || showsTagColumn ? order : order.filter { $0 != .tag }
    }

    /// Resolved width of every visible column. Columns without a stored width share what the
    /// stored ones leave over; every column keeps at least `minColumnWidth`.
    func resolvedColumnWidths(containerWidth: Double) -> [KeyValueColumn: Double] {
        let minW = Self.minColumnWidth
        let columns = visibleColumns
        let available = max(containerWidth, minW * Double(columns.count))
        var result: [KeyValueColumn: Double] = [:]
        for column in columns {
            if let stored = width(of: column) { result[column] = max(stored, minW) }
        }
        let unset = columns.filter { result[$0] == nil }
        let used = result.values.reduce(0, +)
        for column in unset {
            result[column] = max((available - used) / Double(unset.count), minW)
        }
        return result
    }

    /// Computes resolved widths for (key, value) given available container width.
    func resolvedWidths(containerWidth: Double) -> (key: Double, value: Double) {
        var twoColumn = self
        twoColumn.showsTagColumn = false
        let widths = twoColumn.resolvedColumnWidths(containerWidth: containerWidth)
        return (widths[.key] ?? Self.minColumnWidth, widths[.value] ?? Self.minColumnWidth)
    }
}

struct KeyValueCheatsheet: Codable, Identifiable, Equatable {
    var id: String
    var name: String
    var items: [KeyValueItem]
    var columnOrder: [KeyValueColumn]
    var keyWidth: Double?
    var valueWidth: Double?
    var tagWidth: Double?
    var showsTagColumn: Bool
    var sort: KeyValueSort

    init(
        id: String = UUID().uuidString,
        name: String,
        items: [KeyValueItem] = [],
        columnOrder: [KeyValueColumn] = KeyValueTableLayout.defaultOrder,
        keyWidth: Double? = nil,
        valueWidth: Double? = nil,
        tagWidth: Double? = nil,
        showsTagColumn: Bool = false,
        sort: KeyValueSort = .none
    ) {
        self.sort = sort
        self.id = id
        self.name = name
        self.items = items
        self.columnOrder = KeyValueTableLayout.normalized(columnOrder)
        self.keyWidth = keyWidth
        self.valueWidth = valueWidth
        self.tagWidth = tagWidth
        self.showsTagColumn = showsTagColumn
    }

    // `items` is stored under the key "entries" that earlier versions wrote (#230): renaming the
    // JSON key would hide existing data files and backups.
    private enum CodingKeys: String, CodingKey {
        case id, name, items = "entries", columnOrder, keyWidth, valueWidth, tagWidth, showsTagColumn, sort
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        name = try container.decode(String.self, forKey: .name)
        items = try container.decode([KeyValueItem].self, forKey: .items)
        let rawOrder = try? container.decode([KeyValueColumn].self, forKey: .columnOrder)
        columnOrder = KeyValueTableLayout.normalized(rawOrder ?? KeyValueTableLayout.defaultOrder)
        keyWidth = try? container.decode(Double.self, forKey: .keyWidth)
        valueWidth = try? container.decode(Double.self, forKey: .valueWidth)
        tagWidth = try? container.decode(Double.self, forKey: .tagWidth)
        showsTagColumn = (try? container.decode(Bool.self, forKey: .showsTagColumn)) ?? false
        sort = (try? container.decode(KeyValueSort.self, forKey: .sort)) ?? .none
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encode(name, forKey: .name)
        try container.encode(items, forKey: .items)
        try container.encode(columnOrder, forKey: .columnOrder)
        try container.encodeIfPresent(keyWidth, forKey: .keyWidth)
        try container.encodeIfPresent(valueWidth, forKey: .valueWidth)
        try container.encodeIfPresent(tagWidth, forKey: .tagWidth)
        try container.encode(showsTagColumn, forKey: .showsTagColumn)
        try container.encode(sort, forKey: .sort)
    }

    /// Items in the order they are shown: grouped by 標籤 when sorted, otherwise as stored.
    func displayItems(library: [String]) -> [KeyValueItem] {
        switch sort {
        case .none: items
        case .tag: KeyValueGrouping.groups(items: items, library: library).flatMap(\.items)
        }
    }

    var layout: KeyValueTableLayout {
        get {
            KeyValueTableLayout(
                columnOrder: columnOrder,
                keyWidth: keyWidth,
                valueWidth: valueWidth,
                showsTagColumn: showsTagColumn,
                tagWidth: tagWidth,
                sort: sort
            )
        }
        set {
            columnOrder = newValue.columnOrder
            keyWidth = newValue.keyWidth
            valueWidth = newValue.valueWidth
            tagWidth = newValue.tagWidth
            showsTagColumn = newValue.showsTagColumn
            sort = newValue.sort
        }
    }
}

struct ShortcutSheet: Codable, Identifiable, Equatable {
    static let defaultName = "快捷鍵"

    var id: String
    var name: String
    var shortcuts: [ShortcutItem]
    /// How shortcuts are arranged for viewing; stored per sheet, 無 by default. Never changes the stored order.
    var sort: KeyValueSort
    /// Whether keyboard recording in the Editor preserves letter case; stored per sheet, false by default.
    var caseSensitiveRecording: Bool

    init(
        id: String = UUID().uuidString,
        name: String = ShortcutSheet.defaultName,
        shortcuts: [ShortcutItem] = [],
        sort: KeyValueSort = .none,
        caseSensitiveRecording: Bool = false
    ) {
        self.id = id
        self.name = name
        self.shortcuts = shortcuts
        self.sort = sort
        self.caseSensitiveRecording = caseSensitiveRecording
    }

    private enum CodingKeys: String, CodingKey {
        case id, name, shortcuts, sort, caseSensitiveRecording
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        name = try container.decode(String.self, forKey: .name)
        shortcuts = try container.decode([ShortcutItem].self, forKey: .shortcuts)
        sort = (try? container.decodeIfPresent(KeyValueSort.self, forKey: .sort)) ?? .none
        caseSensitiveRecording = (try? container.decodeIfPresent(Bool.self, forKey: .caseSensitiveRecording)) ?? false
    }
}

enum SheetKind: String, Codable, Equatable, CaseIterable {
    case shortcuts
    case keyValue
}

/// One ordered, named tab of an app: either a shortcut sheet or a Key-Value sheet.
enum AppSheet: Codable, Identifiable, Equatable {
    case shortcuts(ShortcutSheet)
    case keyValue(KeyValueCheatsheet)

    var id: String {
        switch self {
        case .shortcuts(let sheet): sheet.id
        case .keyValue(let sheet): sheet.id
        }
    }

    var name: String {
        switch self {
        case .shortcuts(let sheet): sheet.name
        case .keyValue(let sheet): sheet.name
        }
    }

    var kind: SheetKind {
        switch self {
        case .shortcuts: .shortcuts
        case .keyValue: .keyValue
        }
    }

    // Same stored key as `KeyValueCheatsheet`: Key-Value items stay under "entries" (#230).
    private enum CodingKeys: String, CodingKey {
        case type, id, name, shortcuts, items = "entries", columnOrder, keyWidth, valueWidth, tagWidth, showsTagColumn, sort, caseSensitiveRecording
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let id = try container.decode(String.self, forKey: .id)
        let name = try container.decode(String.self, forKey: .name)
        switch try container.decode(SheetKind.self, forKey: .type) {
        case .shortcuts:
            let sort = (try? container.decode(KeyValueSort.self, forKey: .sort)) ?? .none
            let caseSensitiveRecording = (try? container.decode(Bool.self, forKey: .caseSensitiveRecording)) ?? false
            self = .shortcuts(ShortcutSheet(
                id: id,
                name: name,
                shortcuts: try container.decode([ShortcutItem].self, forKey: .shortcuts),
                sort: sort,
                caseSensitiveRecording: caseSensitiveRecording
            ))
        case .keyValue:
            let rawOrder = try? container.decode([KeyValueColumn].self, forKey: .columnOrder)
            let columnOrder = KeyValueTableLayout.normalized(rawOrder ?? KeyValueTableLayout.defaultOrder)
            let keyWidth = try? container.decode(Double.self, forKey: .keyWidth)
            let valueWidth = try? container.decode(Double.self, forKey: .valueWidth)
            let tagWidth = try? container.decode(Double.self, forKey: .tagWidth)
            let showsTagColumn = (try? container.decode(Bool.self, forKey: .showsTagColumn)) ?? false
            let sort = (try? container.decode(KeyValueSort.self, forKey: .sort)) ?? .none
            self = .keyValue(KeyValueCheatsheet(
                id: id,
                name: name,
                items: try container.decode([KeyValueItem].self, forKey: .items),
                columnOrder: columnOrder,
                keyWidth: keyWidth,
                valueWidth: valueWidth,
                tagWidth: tagWidth,
                showsTagColumn: showsTagColumn,
                sort: sort
            ))
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(kind, forKey: .type)
        try container.encode(id, forKey: .id)
        try container.encode(name, forKey: .name)
        switch self {
        case .shortcuts(let sheet):
            try container.encode(sheet.shortcuts, forKey: .shortcuts)
            try container.encode(sheet.sort, forKey: .sort)
            try container.encode(sheet.caseSensitiveRecording, forKey: .caseSensitiveRecording)
        case .keyValue(let sheet):
            try container.encode(sheet.items, forKey: .items)
            try container.encode(sheet.columnOrder, forKey: .columnOrder)
            try container.encodeIfPresent(sheet.keyWidth, forKey: .keyWidth)
            try container.encodeIfPresent(sheet.valueWidth, forKey: .valueWidth)
            try container.encodeIfPresent(sheet.tagWidth, forKey: .tagWidth)
            try container.encode(sheet.showsTagColumn, forKey: .showsTagColumn)
            try container.encode(sheet.sort, forKey: .sort)
        }
    }

    /// Builds the ordered sheets for data saved before sheets existed: the shortcut sheet comes
    /// first and is renamed (`快捷鍵 2`, `快捷鍵 3`, …) if a Key-Value sheet already uses its name.
    static func migrated(shortcuts: [ShortcutItem], keyValueCheatsheets: [KeyValueCheatsheet]) -> [AppSheet] {
        let taken = Set(keyValueCheatsheets.map { $0.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() })
        var name = ShortcutSheet.defaultName
        var suffix = 2
        while taken.contains(name.lowercased()) {
            name = "\(ShortcutSheet.defaultName) \(suffix)"
            suffix += 1
        }
        return [.shortcuts(ShortcutSheet(name: name, shortcuts: shortcuts))] + keyValueCheatsheets.map {
            .keyValue($0)
        }
    }
}

extension AppSheet {
    func renamed(_ name: String) -> AppSheet {
        switch self {
        case .shortcuts(var sheet):
            sheet.name = name
            return .shortcuts(sheet)
        case .keyValue(var sheet):
            sheet.name = name
            return .keyValue(sheet)
        }
    }

    static func nameKey(_ name: String) -> String {
        name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    /// Names are unique per app across both sheet types, ignoring whitespace and case.
    static func nameError(_ name: String, excludingID: String?, among sheets: [(id: String, name: String)]) -> ShortcutStoreError? {
        let key = nameKey(name)
        if key.isEmpty { return .invalidCheatsheetName }
        if sheets.contains(where: { $0.id != excludingID && nameKey($0.name) == key }) { return .duplicateCheatsheetName }
        return nil
    }
}

/// One row of the app Editor's sheet list: the sheet to keep, in its new order and name.
struct SheetEdit: Equatable {
    var id: String
    var name: String
}

enum SheetSelection {
    /// Keeps the selection if it survives; otherwise picks the next remaining sheet, else the previous, else none.
    static func afterDeleting(selected: String?, from oldIDs: [String], remaining: [String]) -> String? {
        guard let selected else { return nil }
        if remaining.contains(selected) { return selected }
        guard let index = oldIDs.firstIndex(of: selected) else { return remaining.first }
        let next = oldIDs[(index + 1)...].first { remaining.contains($0) }
        let previous = oldIDs[..<index].last { remaining.contains($0) }
        return next ?? previous
    }
}

struct KeyValueSearchResult: Identifiable, Equatable {
    let cheatsheetID: String
    let cheatsheetName: String
    let item: KeyValueItem

    var id: String {
        "\(cheatsheetID):\(item.id)"
    }
}

struct SheetSearchResultSection: Identifiable {
    let id: String
    let sheetID: String
    let sheetName: String
    let kind: SheetKind
    var keyValueItems: [(cheatsheet: KeyValueCheatsheet, item: KeyValueItem)]
    var shortcuts: [(sheet: ShortcutSheet, item: ShortcutItem)]
}

struct ShortcutItem: Codable, Identifiable, Equatable {
    var id: String
    var title: String
    var keys: [String]
    var tags: [String]
    var notes: String

    init(
        id: String = UUID().uuidString,
        title: String,
        keys: [String],
        tags: [String] = [],
        notes: String = ""
    ) {
        self.id = id
        self.title = title
        self.keys = keys
        self.tags = tags
        self.notes = notes
    }

    private enum CodingKeys: String, CodingKey {
        case id, title, keys, tags, category, notes
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        title = try container.decode(String.self, forKey: .title)
        keys = try container.decode([String].self, forKey: .keys)
        notes = try container.decodeIfPresent(String.self, forKey: .notes) ?? ""
        if let decodedTags = try container.decodeIfPresent([String].self, forKey: .tags) {
            tags = TagList.normalized(decodedTags)
        } else {
            // Data saved before tags existed stored a single `category` string.
            let legacy = try container.decodeIfPresent(String.self, forKey: .category) ?? ""
            tags = TagList.normalized([legacy])
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encode(title, forKey: .title)
        try container.encode(keys, forKey: .keys)
        try container.encode(tags, forKey: .tags)
        try container.encode(notes, forKey: .notes)
    }

    var keyCombination: String {
        keys.map { ShortcutKeyFormatter.displaySymbol(for: $0) }.joined()
    }

    /// A shortcut needs at least a name or a key combination to be kept.
    var isBlank: Bool {
        title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && keys.isEmpty
    }
}

struct ShortcutApplication: Codable, Identifiable, Equatable {
    var id: String
    var name: String
    var bundleIdentifier: String
    var symbolName: String
    /// PNG data of a user-picked icon; overrides the app's real icon when set.
    var customIconData: Data?
    var isBuiltIn: Bool
    var isPinned: Bool
    var sheets: [AppSheet]
    /// The app's own tag list. Always contains every tag used by its shortcuts and Key-Value tags.
    var tags: [String]

    init(
        id: String = UUID().uuidString,
        name: String,
        bundleIdentifier: String = "",
        symbolName: String = "app",
        customIconData: Data? = nil,
        isBuiltIn: Bool = false,
        isPinned: Bool = false,
        sheets: [AppSheet]? = nil,
        shortcuts: [ShortcutItem] = [],
        keyValueCheatsheets: [KeyValueCheatsheet] = [],
        tags: [String] = []
    ) {
        self.id = id
        self.name = name
        self.bundleIdentifier = bundleIdentifier
        self.symbolName = symbolName
        self.customIconData = customIconData
        self.isBuiltIn = isBuiltIn
        self.isPinned = isPinned
        if let sheets {
            self.sheets = sheets
        } else if !shortcuts.isEmpty || !keyValueCheatsheets.isEmpty {
            self.sheets = AppSheet.migrated(shortcuts: shortcuts, keyValueCheatsheets: keyValueCheatsheets)
        } else {
            self.sheets = [.shortcuts(ShortcutSheet())]
        }
        self.tags = tags
        syncTags()
    }

    private enum CodingKeys: String, CodingKey {
        case id, name, bundleIdentifier, symbolName, customIconData, isBuiltIn, isPinned
        case sheets, shortcuts, keyValueCheatsheets, tags
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        name = try container.decode(String.self, forKey: .name)
        bundleIdentifier = try container.decode(String.self, forKey: .bundleIdentifier)
        symbolName = try container.decode(String.self, forKey: .symbolName)
        customIconData = try container.decodeIfPresent(Data.self, forKey: .customIconData)
        isBuiltIn = try container.decode(Bool.self, forKey: .isBuiltIn)
        isPinned = try container.decode(Bool.self, forKey: .isPinned)
        if let decodedSheets = try container.decodeIfPresent([AppSheet].self, forKey: .sheets) {
            sheets = decodedSheets
        } else {
            sheets = AppSheet.migrated(
                shortcuts: try container.decodeIfPresent([ShortcutItem].self, forKey: .shortcuts) ?? [],
                keyValueCheatsheets: try container.decodeIfPresent([KeyValueCheatsheet].self, forKey: .keyValueCheatsheets) ?? []
            )
        }
        tags = try container.decodeIfPresent([String].self, forKey: .tags) ?? []
        syncTags()
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encode(name, forKey: .name)
        try container.encode(bundleIdentifier, forKey: .bundleIdentifier)
        try container.encode(symbolName, forKey: .symbolName)
        try container.encodeIfPresent(customIconData, forKey: .customIconData)
        try container.encode(isBuiltIn, forKey: .isBuiltIn)
        try container.encode(isPinned, forKey: .isPinned)
        try container.encode(sheets, forKey: .sheets)
        try container.encode(tags, forKey: .tags)
    }

    var shortcuts: [ShortcutItem] {
        get {
            sheets.compactMap { sheet in
                if case .shortcuts(let s) = sheet { return s.shortcuts }
                return nil
            }.first ?? []
        }
        set {
            if let index = sheets.firstIndex(where: { $0.kind == .shortcuts }) {
                guard case .shortcuts(var sheet) = sheets[index] else { return }
                sheet.shortcuts = newValue
                sheets[index] = .shortcuts(sheet)
            } else {
                sheets.insert(.shortcuts(ShortcutSheet(shortcuts: newValue)), at: 0)
            }
        }
    }

    /// The sheet's shortcuts in display order: grouped by tag when the sheet is sorted by 標籤.
    func displayShortcuts(sheetID: String?) -> [ShortcutItem] {
        guard let sheetID else { return shortcuts }
        for case .shortcuts(let sheet) in sheets where sheet.id == sheetID {
            return sheet.sort == .tag
                ? ShortcutGrouping.groups(items: sheet.shortcuts, library: tags).flatMap(\.items)
                : sheet.shortcuts
        }
        return []
    }

    /// Tag groups of a sheet sorted by 標籤, or nil when the sheet is not sorted that way.
    func shortcutGroups(sheetID: String?) -> [ShortcutGroup]? {
        guard let sheetID else { return nil }
        for case .shortcuts(let sheet) in sheets where sheet.id == sheetID && sheet.sort == .tag {
            return ShortcutGrouping.groups(items: sheet.shortcuts, library: tags)
        }
        return nil
    }

    func sheetShortcuts(id: String) -> [ShortcutItem] {
        shortcutSheet(id: id)?.shortcuts ?? []
    }

    func shortcutSheet(id: String? = nil) -> ShortcutSheet? {
        for case .shortcuts(let sheet) in sheets {
            if let id {
                if sheet.id == id { return sheet }
            } else {
                return sheet
            }
        }
        return nil
    }

    var allKeyValueTags: [String] {
        keyValueCheatsheets.flatMap { $0.items.flatMap(\.tags) }
    }

    var allShortcuts: [ShortcutItem] {
        sheets.flatMap { sheet in
            if case .shortcuts(let s) = sheet { return s.shortcuts }
            return []
        }
    }

    var keyValueCheatsheets: [KeyValueCheatsheet] {
        get {
            sheets.compactMap { sheet in
                if case .keyValue(let cheatsheet) = sheet { return cheatsheet }
                return nil
            }
        }
        set {
            let nonKeyValue = sheets.filter { $0.kind != .keyValue }
            sheets = nonKeyValue + newValue.map { .keyValue($0) }
        }
    }

    mutating func saveShortcut(_ shortcut: ShortcutItem, sheetID: String? = nil, insertingAfter anchorID: String? = nil) {
        if let sheetID, let index = sheets.firstIndex(where: { $0.id == sheetID && $0.kind == .shortcuts }) {
            guard case .shortcuts(var sheet) = sheets[index] else { return }
            if let itemIndex = sheet.shortcuts.firstIndex(where: { $0.id == shortcut.id }) {
                sheet.shortcuts[itemIndex] = shortcut
            } else {
                sheet.shortcuts.insert(shortcut) { $0.id == anchorID }
            }
            sheets[index] = .shortcuts(sheet)
            return
        }

        if let index = sheets.firstIndex(where: { sheet in
            if case .shortcuts(let s) = sheet { return s.shortcuts.contains(where: { $0.id == shortcut.id }) }
            return false
        }) {
            guard case .shortcuts(var sheet) = sheets[index] else { return }
            if let itemIndex = sheet.shortcuts.firstIndex(where: { $0.id == shortcut.id }) {
                sheet.shortcuts[itemIndex] = shortcut
            }
            sheets[index] = .shortcuts(sheet)
            return
        }

        if let index = sheets.firstIndex(where: { $0.kind == .shortcuts }) {
            guard case .shortcuts(var sheet) = sheets[index] else { return }
            sheet.shortcuts.insert(shortcut) { $0.id == anchorID }
            sheets[index] = .shortcuts(sheet)
            return
        }

        sheets.append(.shortcuts(ShortcutSheet(shortcuts: [shortcut])))
    }

    mutating func deleteShortcut(id: String, sheetID: String? = nil) {
        for index in sheets.indices {
            if case .shortcuts(var sheet) = sheets[index] {
                if let sheetID, sheet.id != sheetID { continue }
                sheet.shortcuts.removeAll { $0.id == id }
                sheets[index] = .shortcuts(sheet)
            }
        }
    }

    mutating func deleteShortcuts(ids: Set<String>, sheetID: String? = nil) {
        for index in sheets.indices {
            if case .shortcuts(var sheet) = sheets[index] {
                if let sheetID, sheet.id != sheetID { continue }
                sheet.shortcuts.removeAll { ids.contains($0.id) }
                sheets[index] = .shortcuts(sheet)
            }
        }
    }

    /// Keeps the app tag list a superset of the tags used by its shortcuts.
    mutating func syncTags() {
        tags = TagList.normalized(tags + allShortcuts.flatMap(\.tags) + allKeyValueTags)
    }

    /// Maps tags to the spelling already used in this app's tag list.
    func canonicalTags(_ candidates: [String]) -> [String] {
        let known = Dictionary(tags.map { (TagList.key($0), $0) }, uniquingKeysWith: { first, _ in first })
        return TagList.normalized(candidates.map { known[TagList.key($0)] ?? $0 })
    }

    /// Applies renames and deletions: tags missing from `edits` are removed everywhere.
    mutating func applyTagEdits(_ edits: [TagEdit]) {
        var mapping: [String: String] = [:]
        for edit in edits { mapping[TagList.key(edit.original)] = TagList.clean(edit.name) }
        for index in sheets.indices {
            switch sheets[index] {
            case .shortcuts(var sheet):
                for index in sheet.shortcuts.indices {
                    sheet.shortcuts[index].tags = TagList.normalized(sheet.shortcuts[index].tags.compactMap { mapping[TagList.key($0)] })
                }
                sheets[index] = .shortcuts(sheet)
            case .keyValue(var sheet):
                for index in sheet.items.indices {
                    sheet.items[index].tags = TagList.normalized(sheet.items[index].tags.compactMap { mapping[TagList.key($0)] })
                }
                sheets[index] = .keyValue(sheet)
            }
        }
        tags = TagList.normalized(edits.map(\.name))
        syncTags()
    }
}

struct HotKeyConfiguration: Codable, Equatable {
    var keyCode: UInt32
    var modifiers: UInt32

    static let defaultValue = HotKeyConfiguration(
        keyCode: 40,
        modifiers: HotKeyModifiers.command | HotKeyModifiers.option | HotKeyModifiers.control
    )
}

enum HotKeyModifiers {
    static let command: UInt32 = 1 << 8
    static let shift: UInt32 = 1 << 9
    static let option: UInt32 = 1 << 11
    static let control: UInt32 = 1 << 12
}

struct ShortcutStoreSnapshot: Codable, Equatable {
    var schemaVersion: Int
    var applications: [ShortcutApplication]
    var hotKey: HotKeyConfiguration

    static let currentSchemaVersion = 2
    /// Versions that can be loaded or restored; version 1 predates sheets and is migrated.
    static let supportedSchemaVersions = 1...currentSchemaVersion
}

enum ShortcutStoreError: LocalizedError {
    case storageUnavailable
    case unsupportedSchema(Int)
    case invalidApplication
    case invalidShortcut
    case applicationNotFound
    case duplicateApplication
    case invalidBackup
    case invalidTag
    case duplicateTag
    case invalidCheatsheetName
    case duplicateCheatsheetName
    case cheatsheetNotFound
    case invalidKeyValueItem

    var errorDescription: String? {
        switch self {
        case .storageUnavailable:
            "找不到可用的本機資料目錄。"
        case .unsupportedSchema(let version):
            "此備份版本（\(version)）不受支援。"
        case .invalidApplication:
            "App 名稱不可空白。"
        case .invalidShortcut:
            "快捷鍵名稱與按鍵組合不可空白。"
        case .applicationNotFound:
            "找不到指定的 App。"
        case .duplicateApplication:
            "此 App 已存在。"
        case .invalidBackup:
            "備份資料格式不正確或包含無效的快捷鍵資料。"
        case .invalidTag:
            "標籤名稱不可空白。"
        case .duplicateTag:
            "標籤名稱重複。"
        case .invalidCheatsheetName:
            "工作表名稱不可空白。"
        case .duplicateCheatsheetName:
            "此 App 已有同名工作表。"
        case .cheatsheetNotFound:
            "找不到指定的工作表。"
        case .invalidKeyValueItem:
            "Key 與 Value 不可同時空白。"
        }
    }
}

/// Where a newly added row goes: below the lowest selected row, or at the end when nothing is selected.
enum InsertionPoint {
    /// The ID of the row to insert after, or nil to append at the end.
    static func anchorID(selected: Set<String>, orderedIDs: [String]) -> String? {
        orderedIDs.last { selected.contains($0) }
    }
}

extension Array {
    /// Inserts `element` right after the first element matching `isAnchor`, or appends it when none matches.
    mutating func insert(_ element: Element, after isAnchor: (Element) -> Bool) {
        if let index = firstIndex(where: isAnchor) {
            insert(element, at: index + 1)
        } else {
            append(element)
        }
    }
}
