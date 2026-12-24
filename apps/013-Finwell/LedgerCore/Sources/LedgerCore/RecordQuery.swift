import Foundation

/// 紀錄表格的一列：紀錄加上顯示用的名稱，排序依畫面上看到的文字。
public struct RecordRow: Identifiable, Hashable, Sendable {
    public let record: Record
    public let title: String
    public let categoryName: String
    public let accountName: String
    public let projectName: String

    public var id: UUID { record.id }
    public var date: Date { record.date }
    /// 排序用：外幣換成台幣才能互相比較。
    public var amount: Decimal { record.homeAmount ?? record.amount }
}

/// 篩選的期間。
public enum RecordPeriod: Hashable, Sendable {
    case all, thisMonth, lastMonth, thisYear
    /// 兩端的日期都算在內。
    case custom(from: Date, to: Date)

    /// 半開區間；nil 代表不限。
    func range(now: Date, calendar: Calendar) -> Range<Date>? {
        func whole(_ component: Calendar.Component, of date: Date) -> Range<Date> {
            let interval = calendar.dateInterval(of: component, for: date)!
            return interval.start..<interval.end
        }
        switch self {
        case .all: return nil
        case .thisMonth: return whole(.month, of: now)
        case .lastMonth: return whole(.month, of: calendar.date(byAdding: .month, value: -1, to: now)!)
        case .thisYear: return whole(.year, of: now)
        case .custom(let from, let to):
            return whole(.day, of: min(from, to)).lowerBound..<whole(.day, of: max(from, to)).upperBound
        }
    }
}

/// 紀錄表格的篩選條件。
public struct RecordFilter: Equatable, Sendable {
    /// 在名稱、商家、備註裡找。
    public var searchText: String
    public var period: RecordPeriod
    /// nil 代表不限。
    public var accountID: UUID?
    public var categoryID: UUID?
    public var projectID: UUID?

    public init(searchText: String = "", period: RecordPeriod = .all, accountID: UUID? = nil, categoryID: UUID? = nil, projectID: UUID? = nil) {
        self.searchText = searchText
        self.period = period
        self.accountID = accountID
        self.categoryID = categoryID
        self.projectID = projectID
    }

    func matches(_ record: Record) -> Bool {
        // 轉帳的轉出、轉入帳戶都算。
        if let accountID, record.accountID != accountID, record.toAccountID != accountID { return false }
        if let categoryID, record.categoryID != categoryID { return false }
        if let projectID, record.projectID != projectID { return false }
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        return query.isEmpty || [record.name, record.merchant, record.note, record.loan?.counterparty ?? ""].contains { $0.localizedStandardContains(query) }
    }
}

extension Ledger {
    public func rows(matching filter: RecordFilter = RecordFilter(), sortedBy order: [KeyPathComparator<RecordRow>] = [],
                     now: Date = .now, calendar: Calendar = .current) -> [RecordRow] {
        let categoryByID = Dictionary(categories.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let accountNames = Dictionary(accounts.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })
        let projectNames = Dictionary(projects.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })
        let range = filter.period.range(now: now, calendar: calendar)
        return records.filter { (range?.contains($0.date) ?? true) && filter.matches($0) }.map { record in
            let category = record.categoryID.flatMap { categoryByID[$0] }
            let account = accountNames[record.accountID] ?? ""
            let isTransfer = record.kind == .transfer
            return RecordRow(
                record: record,
                title: record.title(category: category),
                categoryName: record.loan?.action.title ?? (isTransfer ? "轉帳" : category?.name ?? "未分類"),
                accountName: isTransfer ? "\(account) → \(record.toAccountID.flatMap { accountNames[$0] } ?? "")" : account,
                projectName: record.projectID.flatMap { projectNames[$0] } ?? "")
        }
        // 相同值的列一律新到舊。
        .sorted(using: order + [KeyPathComparator(\RecordRow.date, order: .reverse)])
    }
}
