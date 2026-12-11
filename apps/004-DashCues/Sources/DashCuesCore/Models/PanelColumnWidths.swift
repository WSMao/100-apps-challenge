import CoreGraphics
import Foundation

/// Which column line of the Key-Value header is meant.
enum PanelColumnLine: Equatable, CaseIterable {
    /// Between Key and Value: moves the Key column width.
    case keyValue
    /// Between Value and 標籤: moves the tag column width.
    case valueTag
}

/// The Panel's width of the Key and tag columns of one Key-Value Sheet, as ratios of the content width
/// (so they survive resizing). Value takes the remainder. Stored in the Panel's own preferences only (ADR 0001).
struct PanelColumnWidths: Codable, Equatable {
    static let keyRange = 0.15...0.60
    static let tagRange = 0.08...0.30
    /// Value never gets less than this share.
    static let minimumValue = 0.20
    static let standard = PanelColumnWidths(key: 0.34, tag: 0.14)

    private(set) var key: Double
    private(set) var tag: Double

    init(key: Double = 0.34, tag: Double = 0.14) {
        self.key = min(max(key, Self.keyRange.lowerBound), Self.keyRange.upperBound)
        self.tag = min(max(tag, Self.tagRange.lowerBound), Self.tagRange.upperBound)
    }

    /// Tolerant decoding: missing or out-of-range values fall back to / clamp toward the defaults.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(key: try c.decodeIfPresent(Double.self, forKey: .key) ?? 0.34,
                  tag: try c.decodeIfPresent(Double.self, forKey: .tag) ?? 0.14)
    }

    /// The widths actually laid out: with the tag column shown, the tag gives way so Value keeps its minimum.
    func resolved(showsTag: Bool) -> PanelColumnWidths {
        guard showsTag, key + tag > 1 - Self.minimumValue else { return self }
        return PanelColumnWidths(key: key, tag: 1 - Self.minimumValue - key)
    }

    func value(showsTag: Bool) -> Double {
        let r = resolved(showsTag: showsTag)
        return 1 - r.key - (showsTag ? r.tag : 0)
    }
}

/// Pure drag maths: pointer x (relative to the left edge of the column area) -> new widths.
enum PanelColumnDrag {
    static func apply(
        _ widths: PanelColumnWidths, line: PanelColumnLine, pointerX: CGFloat, contentWidth: CGFloat, showsTag: Bool
    ) -> PanelColumnWidths {
        guard contentWidth > 0 else { return widths }
        let base = widths.resolved(showsTag: showsTag)
        switch line {
        case .keyValue:
            let upper = showsTag ? min(PanelColumnWidths.keyRange.upperBound, 1 - PanelColumnWidths.minimumValue - base.tag)
                                 : PanelColumnWidths.keyRange.upperBound
            let key = min(max(Double(pointerX / contentWidth), PanelColumnWidths.keyRange.lowerBound), upper)
            return PanelColumnWidths(key: key, tag: widths.tag)
        case .valueTag:
            let upper = min(PanelColumnWidths.tagRange.upperBound, 1 - PanelColumnWidths.minimumValue - base.key)
            let tag = min(max(Double((contentWidth - pointerX) / contentWidth), PanelColumnWidths.tagRange.lowerBound), upper)
            return PanelColumnWidths(key: base.key, tag: tag)
        }
    }

    /// Whole percent shown in the drag badge: the Key share for the Key|Value line, the tag share for the other.
    static func percent(of line: PanelColumnLine, in widths: PanelColumnWidths) -> Int {
        Int(((line == .keyValue ? widths.key : widths.tag) * 100).rounded())
    }
}

/// When the Key-Value column header shows, and what it holds.
enum PanelColumnHeader {
    static func isVisible(kind: SheetKind, itemCount: Int) -> Bool { kind == .keyValue && itemCount > 0 }

    static func labels(showsValueColumn: Bool, showsTagColumn: Bool) -> [String] {
        ["KEY"] + (showsValueColumn ? ["VALUE"] : []) + (showsTagColumn ? ["標籤"] : [])
    }

    /// Draggable lines; the key-only / narrow layout has no resizable columns.
    static func lines(showsValueColumn: Bool, showsTagColumn: Bool) -> [PanelColumnLine] {
        guard showsValueColumn else { return [] }
        return showsTagColumn ? [.keyValue, .valueTag] : [.keyValue]
    }
}
