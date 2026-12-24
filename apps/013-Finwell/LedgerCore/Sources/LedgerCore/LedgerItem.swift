import Foundation

/// 帳本裡保存與同步的單位。
public struct LedgerItem: Equatable, Sendable, Identifiable {
    /// 項目的固定識別碼。種類也是識別的一部分，例如範本裡的紀錄和正式紀錄可以同一個 `uuid`。
    public struct ID: Hashable, Sendable {
        public let kind: Kind
        public let uuid: UUID

        public init(_ kind: Kind, _ uuid: UUID) {
            self.kind = kind
            self.uuid = uuid
        }
    }

    public enum Kind: String, Codable, CaseIterable, Sendable {
        case account, category, project, template, record, trade, stockAction, schedule, reconciliation
    }

    public enum Value: Equatable, Sendable {
        case account(Account), category(Category), project(Project), template(Template), record(Record), trade(StockTrade)
        case stockAction(StockAction), schedule(Schedule), reconciliation(ReconciliationMark)
    }

    public let id: ID
    public let modifiedAt: Date
    /// nil 代表刪除標記。
    public let value: Value?

    /// 帳戶的刪除標記保留刪除前的內容：別台裝置若同時在這個帳戶記了帳，合併時要靠它復原帳戶。
    public let deletedValue: Value?

    /// 建立時間與同一次存檔裡的順位，決定合併後的顯示順序。修改不改變它們。
    public let createdAt: Date
    public internal(set) var order: Int

    public var isDeleted: Bool { value == nil }

    public init(id: ID, modifiedAt: Date, value: Value?, deletedValue: Value? = nil, createdAt: Date? = nil, order: Int = 0) {
        self.createdAt = createdAt ?? modifiedAt
        self.order = order
        self.id = id
        self.modifiedAt = modifiedAt
        self.value = value
        self.deletedValue = deletedValue
    }
}

extension LedgerItem.Value {
    /// 這個項目讓哪些帳戶不可刪除。範本不算：刪帳戶時一起刪掉。
    var referencedAccountIDs: [UUID] {
        switch self {
        case .record(let record): [record.accountID] + (record.toAccountID.map { [$0] } ?? [])
        case .trade(let trade): [trade.accountID]
        case .stockAction(let action): action.accountID.map { [$0] } ?? []
        case .schedule(let schedule): [schedule.record.accountID]
        case .account, .category, .project, .template, .reconciliation: []
        }
    }
}

extension LedgerItem: Codable {
    static let unordered = -1

    private enum CodingKeys: String, CodingKey { case kind, id, modifiedAt, deleted, value, createdAt, order }

    public init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        let kind = try box.decode(Kind.self, forKey: .kind)
        id = ID(kind, try box.decode(UUID.self, forKey: .id))
        modifiedAt = try box.decode(Date.self, forKey: .modifiedAt)
        createdAt = try box.decodeIfPresent(Date.self, forKey: .createdAt) ?? modifiedAt
        // 加入順位之前存的項目沒有這個欄位，由 `LedgerStore` 依檔案裡的順序補上。
        order = try box.decodeIfPresent(Int.self, forKey: .order) ?? Self.unordered
        // 只有明確標記刪除的項目可以沒有內容，缺內容的項目視為檔案損壞。
        let deleted = try box.decodeIfPresent(Bool.self, forKey: .deleted) == true
        let content: Value? = if deleted && !box.contains(.value) {
            nil
        } else {
            switch kind {
            case .account: .account(try box.decode(Account.self, forKey: .value))
            case .category: .category(try box.decode(Category.self, forKey: .value))
            case .project: .project(try box.decode(Project.self, forKey: .value))
            case .template: .template(try box.decode(Template.self, forKey: .value))
            case .record: .record(try box.decode(Record.self, forKey: .value))
            case .trade: .trade(try box.decode(StockTrade.self, forKey: .value))
            case .stockAction: .stockAction(try box.decode(StockAction.self, forKey: .value))
            case .schedule: .schedule(try box.decode(Schedule.self, forKey: .value))
            case .reconciliation: .reconciliation(try box.decode(ReconciliationMark.self, forKey: .value))
            }
        }
        value = deleted ? nil : content
        deletedValue = deleted ? content : nil
    }

    public func encode(to encoder: Encoder) throws {
        var box = encoder.container(keyedBy: CodingKeys.self)
        try box.encode(id.kind, forKey: .kind)
        try box.encode(id.uuid, forKey: .id)
        try box.encode(modifiedAt, forKey: .modifiedAt)
        if createdAt != modifiedAt { try box.encode(createdAt, forKey: .createdAt) }
        try box.encode(order, forKey: .order)
        if value == nil { try box.encode(true, forKey: .deleted) }
        switch value ?? deletedValue {
        case .account(let account): try box.encode(account, forKey: .value)
        case .category(let category): try box.encode(category, forKey: .value)
        case .project(let project): try box.encode(project, forKey: .value)
        case .template(let template): try box.encode(template, forKey: .value)
        case .record(let record): try box.encode(record, forKey: .value)
        case .trade(let trade): try box.encode(trade, forKey: .value)
        case .stockAction(let action): try box.encode(action, forKey: .value)
        case .schedule(let schedule): try box.encode(schedule, forKey: .value)
        case .reconciliation(let mark): try box.encode(mark, forKey: .value)
        case nil: break
        }
    }
}

extension Array where Element == LedgerItem {
    /// 沒有順位的項目補上它在同類項目裡的位置。
    func fillingOrder() -> [LedgerItem] {
        var counts: [LedgerItem.Kind: Int] = [:]
        return map { item in
            var item = item
            let position = counts[item.id.kind, default: 0]
            counts[item.id.kind] = position + 1
            if item.order == LedgerItem.unordered { item.order = position }
            return item
        }
    }
}

/// `Ledger` 和項目清單的互轉。帳本新增一種集合時，這裡兩邊都要加。
extension Ledger {
    var itemValues: [(id: LedgerItem.ID, value: LedgerItem.Value)] {
        accounts.map { (.init(.account, $0.id), .account($0)) }
            + categories.map { (.init(.category, $0.id), .category($0)) }
            + projects.map { (.init(.project, $0.id), .project($0)) }
            + templates.map { (.init(.template, $0.id), .template($0)) }
            + schedules.map { (.init(.schedule, $0.id), .schedule($0)) }
            + records.map { (.init(.record, $0.id), .record($0)) }
            + trades.map { (.init(.trade, $0.id), .trade($0)) }
            + stockActions.map { (.init(.stockAction, $0.id), .stockAction($0)) }
            + reconciliations.map { (.init(.reconciliation, $0.id), .reconciliation($0)) }
    }

    init(itemValues: [LedgerItem.Value]) {
        self.init()
        for value in itemValues {
            switch value {
            case .account(let account): accounts.append(account)
            case .category(let category): categories.append(category)
            case .project(let project): projects.append(project)
            case .template(let template): templates.append(template)
            case .record(let record): records.append(record)
            case .trade(let trade): trades.append(trade)
            case .stockAction(let action): stockActions.append(action)
            case .schedule(let schedule): schedules.append(schedule)
            case .reconciliation(let mark): reconciliations.append(mark)
            }
        }
    }
}
