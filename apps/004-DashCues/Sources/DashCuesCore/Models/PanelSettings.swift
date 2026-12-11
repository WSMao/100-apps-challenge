import Combine
import Foundation

enum PanelTextSize: String, Codable, CaseIterable, Equatable {
    case small, medium, large

    var title: String {
        switch self {
        case .small: return "小"
        case .medium: return "中"
        case .large: return "大"
        }
    }

    /// Body text point size; other text derives from it.
    var bodySize: Double {
        switch self {
        case .small: return 12
        case .medium: return 14
        case .large: return 17
        }
    }

    var captionSize: Double { bodySize - 2 }
}

/// The Panel's own global display settings (set with /sort and /view). Independent of the
/// per-Sheet sort and column settings stored with the data.
struct PanelSettings: Codable, Equatable {
    static let maxFixedColumns = 4

    var sortByTag = false
    /// Reverses the whole result order: group order and the items inside each group.
    var reversed = false
    var keyOnly = false
    /// 0 = adaptive to the panel width; otherwise 1...4.
    var fixedColumns = 0
    var showTagColumn = false
    var highlightMatches = true
    var textSize = PanelTextSize.medium
    var theme = PanelThemeSetting.system
    /// Per-Sheet Key / tag column widths of Key-Value Sheets, keyed by Sheet id. The one setting kept per Sheet,
    /// yet still in the Panel's own preferences (ADR 0001). Ids of deleted Sheets may linger harmlessly.
    private(set) var columnWidths: [String: PanelColumnWidths] = [:]

    init() {}

    /// Tolerant decoding: settings stored by older versions lack newer fields, which keep their defaults.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        sortByTag = try c.decodeIfPresent(Bool.self, forKey: .sortByTag) ?? sortByTag
        reversed = try c.decodeIfPresent(Bool.self, forKey: .reversed) ?? reversed
        keyOnly = try c.decodeIfPresent(Bool.self, forKey: .keyOnly) ?? keyOnly
        fixedColumns = try c.decodeIfPresent(Int.self, forKey: .fixedColumns) ?? fixedColumns
        showTagColumn = try c.decodeIfPresent(Bool.self, forKey: .showTagColumn) ?? showTagColumn
        highlightMatches = try c.decodeIfPresent(Bool.self, forKey: .highlightMatches) ?? highlightMatches
        textSize = try c.decodeIfPresent(PanelTextSize.self, forKey: .textSize) ?? textSize
        theme = try c.decodeIfPresent(PanelThemeSetting.self, forKey: .theme) ?? theme
        columnWidths = try c.decodeIfPresent([String: PanelColumnWidths].self, forKey: .columnWidths) ?? columnWidths
    }

    func columnWidths(for sheetID: String) -> PanelColumnWidths { columnWidths[sheetID] ?? .standard }

    /// `nil` (or the standard widths) resets the Sheet to the defaults and leaves no entry behind.
    mutating func setColumnWidths(_ widths: PanelColumnWidths?, for sheetID: String) {
        if let widths, widths != .standard { columnWidths[sheetID] = widths } else { columnWidths[sheetID] = nil }
    }

    var viewSettings: PanelViewSettings {
        PanelViewSettings(keyOnly: keyOnly, fixedColumns: fixedColumns)
    }

    mutating func normalize() {
        fixedColumns = min(max(fixedColumns, 0), Self.maxFixedColumns)
    }
}

/// Observable, UserDefaults-backed holder of `PanelSettings`. `defaults == nil` keeps it in memory only.
@MainActor
final class PanelSettingsStore: ObservableObject {
    static let key = "DashCues.panelSettings"

    @Published private(set) var settings: PanelSettings
    private let defaults: UserDefaults?

    init(defaults: UserDefaults?) {
        self.defaults = defaults
        if let data = defaults?.data(forKey: Self.key),
           var stored = try? JSONDecoder().decode(PanelSettings.self, from: data) {
            stored.normalize()
            settings = stored
        } else {
            settings = PanelSettings()
        }
    }

    func update(_ change: (inout PanelSettings) -> Void) {
        var next = settings
        change(&next)
        next.normalize()
        guard next != settings else { return }
        settings = next
        if let data = try? JSONEncoder().encode(next) { defaults?.set(data, forKey: Self.key) }
    }
}

/// Applies /sort to lists: optional grouping by first tag (existing grouping rules), optional reversal.
enum PanelOrdering {
    static func arrange<T>(_ items: [T], tags: (T) -> [String], library: [String], settings: PanelSettings) -> [T] {
        var ordered = items
        if settings.sortByTag {
            // Group by the existing Key-Value grouping rules (first tag, library order, 未分類 last).
            let proxies = items.enumerated().map { KeyValueItem(id: String($0.offset), key: "", value: "", tags: tags($0.element)) }
            ordered = KeyValueGrouping.groups(items: proxies, library: library)
                .flatMap(\.items)
                .compactMap { Int($0.id) }
                .map { items[$0] }
        }
        return settings.reversed ? ordered.reversed() : ordered
    }

    /// `libraries`: App id -> its tag library.
    static func arrange(_ results: PanelSearchResults, libraries: [String: [String]], settings: PanelSettings) -> PanelSearchResults {
        guard settings.sortByTag || settings.reversed else { return results }
        var apps = results.apps.map { app -> PanelResultApp in
            let sheets = app.sheets.map { sheet in
                PanelResultSheet(
                    id: sheet.id, name: sheet.name, kind: sheet.kind,
                    items: arrange(sheet.items, tags: \.tags, library: libraries[app.id] ?? [], settings: settings)
                )
            }
            return PanelResultApp(id: app.id, name: app.name, sheets: settings.reversed ? sheets.reversed() : sheets)
        }
        if settings.reversed { apps.reverse() }
        var out = results
        out.apps = apps
        return out
    }
}
