import CoreGraphics
import Foundation

/// How the panel's content area is arranged. Defaults to adaptive; ticket #206 (/view) edits these.
struct PanelViewSettings: Equatable {
    /// Key-Value Sheets list only Keys (Enter expands the Value), even when wide.
    var keyOnly = false
    /// Shortcut Sheets use exactly this many columns instead of adapting to the width; 0 = adaptive.
    var fixedColumns = 0
}

struct PanelContentLayout: Equatable {
    var columns: Int
    var showValueColumn: Bool
}

/// Pure layout decision: panel content width, Sheet kind and view settings -> columns / Value column.
enum PanelLayoutDecision {
    /// Narrowest comfortable cell: a Shortcut name plus its key caps.
    static let shortcutColumnMinWidth: CGFloat = 280
    static let maxColumns = 6
    /// Narrowest content width at which Key and Value fit side by side.
    static let keyValueSideBySideMinWidth: CGFloat = 520

    static func decide(width: CGFloat, kind: SheetKind, settings: PanelViewSettings) -> PanelContentLayout {
        switch kind {
        case .shortcuts:
            let columns: Int
            if settings.fixedColumns > 0 {
                columns = min(settings.fixedColumns, maxColumns)
            } else {
                let fit = Int((max(width, 0) / shortcutColumnMinWidth).rounded(.down))
                columns = min(max(fit, 1), maxColumns)
            }
            return PanelContentLayout(columns: columns, showValueColumn: false)
        case .keyValue:
            return PanelContentLayout(
                columns: 1,
                showValueColumn: !settings.keyOnly && width >= keyValueSideBySideMinWidth
            )
        }
    }
}
