import Foundation

/// The two settings overlays of the menu panel.
enum PanelOverlayKind: Equatable {
    case sort, view, settings

    /// The slash command that opens this overlay (also used in accessibility identifiers).
    var commandName: String {
        switch self {
        case .sort: return "sort"
        case .view: return "view"
        case .settings: return "settings"
        }
    }

    var title: String {
        switch self {
        case .sort: return "排序"
        case .view: return "檢視"
        case .settings: return "設定"
        }
    }

    var rows: [PanelSettingRow] {
        switch self {
        case .sort: return [.sortByTag, .sortOrder]
        case .view: return [.keyOnly, .columns, .showTagColumn, .highlightMatches, .textSize]
        case .settings: return [.themeSystem, .themeLight, .themeDark]
        }
    }
}

/// One option of a settings overlay: how it reads and how Space/Enter (activate) and ←/→ (adjust) change it.
enum PanelSettingRow: String, CaseIterable, Equatable {
    case sortByTag, sortOrder, keyOnly, columns, showTagColumn, highlightMatches, textSize
    case themeSystem, themeLight, themeDark

    var title: String {
        switch self {
        case .sortByTag: return "按標籤排序"
        case .sortOrder: return "排序方向"
        case .keyOnly: return "只看 Key"
        case .columns: return "欄數"
        case .showTagColumn: return "顯示標籤欄"
        case .highlightMatches: return "命中高亮"
        case .textSize: return "文字大小"
        case .themeSystem: return PanelThemeSetting.system.title
        case .themeLight: return PanelThemeSetting.light.title
        case .themeDark: return PanelThemeSetting.dark.title
        }
    }

    /// The theme this row selects, for the /settings overlay's radio rows.
    var theme: PanelThemeSetting? {
        switch self {
        case .themeSystem: return .system
        case .themeLight: return .light
        case .themeDark: return .dark
        default: return nil
        }
    }

    /// Checkbox rows show a box; the others show their current value.
    var isCheckbox: Bool {
        switch self {
        case .sortByTag, .keyOnly, .showTagColumn, .highlightMatches: return true
        case .sortOrder, .columns, .textSize, .themeSystem, .themeLight, .themeDark: return false
        }
    }

    func isOn(_ settings: PanelSettings) -> Bool {
        switch self {
        case .sortByTag: return settings.sortByTag
        case .keyOnly: return settings.keyOnly
        case .showTagColumn: return settings.showTagColumn
        case .highlightMatches: return settings.highlightMatches
        case .themeSystem, .themeLight, .themeDark: return theme == settings.theme
        default: return false
        }
    }

    func valueText(_ settings: PanelSettings) -> String {
        switch self {
        case .sortOrder: return settings.reversed ? "反向" : "順向"
        case .columns: return settings.fixedColumns == 0 ? "自適應" : "\(settings.fixedColumns) 欄"
        case .textSize: return settings.textSize.title
        default: return ""
        }
    }

    /// Space / Enter / click: toggles checkboxes, cycles the value rows.
    func activate(_ settings: inout PanelSettings) {
        switch self {
        case .sortByTag: settings.sortByTag.toggle()
        case .keyOnly: settings.keyOnly.toggle()
        case .showTagColumn: settings.showTagColumn.toggle()
        case .highlightMatches: settings.highlightMatches.toggle()
        case .sortOrder: settings.reversed.toggle()
        case .themeSystem, .themeLight, .themeDark: if let theme { settings.theme = theme }
        case .columns: settings.fixedColumns = (settings.fixedColumns + 1) % (PanelSettings.maxFixedColumns + 1)
        case .textSize:
            let all = PanelTextSize.allCases
            let next = ((all.firstIndex(of: settings.textSize) ?? 0) + 1) % all.count
            settings.textSize = all[next]
        }
    }

    /// ← / →: steps value rows without wrapping; toggles the direction row; no-op on checkboxes.
    func adjust(_ settings: inout PanelSettings, by delta: Int) {
        switch self {
        case .sortOrder: settings.reversed = delta < 0 ? false : true
        case .columns: settings.fixedColumns = min(max(settings.fixedColumns + delta, 0), PanelSettings.maxFixedColumns)
        case .textSize:
            let all = PanelTextSize.allCases
            let index = min(max((all.firstIndex(of: settings.textSize) ?? 0) + delta, 0), all.count - 1)
            settings.textSize = all[index]
        default: break
        }
    }
}
