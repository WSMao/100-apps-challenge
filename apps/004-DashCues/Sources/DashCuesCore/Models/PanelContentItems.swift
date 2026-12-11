import Foundation

/// One cell of the panel's (and a pinned window's) Sheet content: a Key-Value entry or a shortcut,
/// already in display order. Its `fields` are the copyable parts (⌘C) and the click targets.
struct PanelContentItem: Identifiable, Equatable {
    let id: String
    let kind: PanelResultItem.Kind
    let title: String
    let keys: [String]
    let value: String
    let tags: [String]
    let notes: String

    var fields: [PanelResultField] {
        switch kind {
        case .keyValue: return [PanelResultField(name: "Key", text: title), PanelResultField(name: "Value", text: value)]
        case .shortcut: return [PanelResultField(name: "標題", text: title), PanelResultField(name: "按鍵", text: keys.joined())]
        }
    }
}

enum PanelContentItems {
    /// The Sheet's items ordered by the panel's own /sort settings (Sheet-stored sort is ignored).
    static func items(application: ShortcutApplication, sheet: AppSheet, display: PanelSettings) -> [PanelContentItem] {
        switch sheet {
        case .shortcuts(let shortcutSheet):
            return PanelOrdering.arrange(shortcutSheet.shortcuts, tags: \.tags, library: application.tags, settings: display).map {
                PanelContentItem(id: $0.id, kind: .shortcut, title: $0.title, keys: $0.keys, value: "", tags: $0.tags, notes: $0.notes)
            }
        case .keyValue(let cheatsheet):
            return PanelOrdering.arrange(cheatsheet.entries, tags: \.tags, library: application.tags, settings: display).map {
                PanelContentItem(id: $0.id, kind: .keyValue, title: $0.key, keys: [], value: $0.value, tags: $0.tags, notes: "")
            }
        }
    }
}

/// Auto-expansion of truncated content (#204): the focused item shows its full text, others keep their line limit.
enum PanelTruncation {
    static func lineLimit(base: Int, focused: Bool, expanded: Bool) -> Int? {
        focused || expanded ? nil : base
    }
}
