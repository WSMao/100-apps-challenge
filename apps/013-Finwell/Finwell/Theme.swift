import LedgerCore
import SwiftUI

enum Theme {
    static let accent = Color(hex: 0x57B7DF)
    static let expense = Color(hex: 0xE57F8B)
    static let income = Color(hex: 0x8FBF6F)
    static let background = Color("Background")
    static let card = Color("Card")
    static let line = Color.primary.opacity(0.12)

    /// 代墊借還不是收支，不用支出與收入的顏色。
    static func color(for record: Record) -> Color {
        record.loan == nil ? color(for: record.kind) : .secondary
    }

    static func color(for kind: RecordKind) -> Color {
        switch kind {
        case .expense: expense
        case .income: income
        case .transfer: .secondary
        }
    }
}

extension Color {
    init(hex: Int) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

extension Decimal {
    var money: String { formatted(.number.precision(.fractionLength(0...2))) }
}

extension Date {
    var monthTitle: String { formatted(.dateTime.year().month(.wide).locale(Locale(identifier: "zh_TW"))) }
    var slashTitle: String {
        let parts = Calendar.current.dateComponents([.year, .month, .day], from: self)
        return "\(parts.year!)/\(parts.month!)/\(parts.day!)"
    }
    var dayTitle: String { formatted(.dateTime.month().day().weekday(.wide).locale(Locale(identifier: "zh_TW"))) }
}

extension RecordKind {
    var title: String {
        switch self {
        case .expense: "支出"
        case .income: "收入"
        case .transfer: "轉帳"
        }
    }
}
