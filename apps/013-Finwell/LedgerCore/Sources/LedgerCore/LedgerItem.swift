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

    public enum Kind: String, Codable, Sendable {
        case account, category, project, template, record, schedule
    }

    public enum Value: Equatable, Sendable {
        case account(Account), category(Category), project(Project), template(Template), record(Record)
        case schedule(Schedule)
    }

    public let id: ID
    public let modifiedAt: Date
    /// nil 代表刪除標記。
    public let value: Value?

    public var isDeleted: Bool { value == nil }

    public init(id: ID, modifiedAt: Date, value: Value?) {
        self.id = id
        self.modifiedAt = modifiedAt
        self.value = value
    }
}

extension LedgerItem: Codable {
    private enum CodingKeys: String, CodingKey { case kind, id, modifiedAt, deleted, value }

    public init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        let kind = try box.decode(Kind.self, forKey: .kind)
        id = ID(kind, try box.decode(UUID.self, forKey: .id))
        modifiedAt = try box.decode(Date.self, forKey: .modifiedAt)
        // 只有明確標記刪除的項目可以沒有內容，缺內容的項目視為檔案損壞。
        if try box.decodeIfPresent(Bool.self, forKey: .deleted) == true {
            value = nil
            return
        }
        value = switch kind {
        case .account: .account(try box.decode(Account.self, forKey: .value))
        case .category: .category(try box.decode(Category.self, forKey: .value))
        case .project: .project(try box.decode(Project.self, forKey: .value))
        case .template: .template(try box.decode(Template.self, forKey: .value))
        case .record: .record(try box.decode(Record.self, forKey: .value))
        case .schedule: .schedule(try box.decode(Schedule.self, forKey: .value))
        }
    }

    public func encode(to encoder: Encoder) throws {
        var box = encoder.container(keyedBy: CodingKeys.self)
        try box.encode(id.kind, forKey: .kind)
        try box.encode(id.uuid, forKey: .id)
        try box.encode(modifiedAt, forKey: .modifiedAt)
        switch value {
        case .account(let account): try box.encode(account, forKey: .value)
        case .category(let category): try box.encode(category, forKey: .value)
        case .project(let project): try box.encode(project, forKey: .value)
        case .template(let template): try box.encode(template, forKey: .value)
        case .record(let record): try box.encode(record, forKey: .value)
        case .schedule(let schedule): try box.encode(schedule, forKey: .value)
        case nil: try box.encode(true, forKey: .deleted)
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
            case .schedule(let schedule): schedules.append(schedule)
            }
        }
    }
}
