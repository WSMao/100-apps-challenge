import Foundation

/// 一次套用到多筆紀錄的操作。
public enum RecordBatchEdit: Equatable, Sendable {
    case delete
    /// 只改同類型（支出或收入）的紀錄。子類別屬於原類別，一併清掉。
    case category(UUID)
    /// 轉帳有兩個帳戶，不知道要改哪一邊，不動。幣別不同的帳戶也不動，金額不能直接換幣別。
    case account(UUID)
    /// nil 代表移出專案。
    case project(UUID?)
}

/// 一次批次操作實際改到的紀錄，拿來復原。
public struct RecordRevision: Equatable, Sendable {
    struct Change: Equatable, Sendable {
        /// nil 代表紀錄不存在。
        let before: Record?
        let after: Record?
    }

    var changes: [Change] = []
    /// 改動前紀錄用到的帳戶，復原時帳戶已被刪掉就一起加回來。
    var accounts: [Account] = []

    public init() {}

    /// 改到的筆數。
    public var count: Int { changes.count }
}

extension Ledger {
    @discardableResult
    public mutating func apply(_ edit: RecordBatchEdit, to ids: Set<Record.ID>) -> RecordRevision {
        var revision = RecordRevision()
        records = records.compactMap { record in
            guard ids.contains(record.id) else { return record }
            let edited = edited(record, by: edit)
            if edited != record { revision.changes.append(.init(before: record, after: edited)) }
            return edited
        }
        let used = Set(revision.changes.flatMap { [$0.before?.accountID, $0.before?.toAccountID] })
        revision.accounts = accounts.filter { used.contains($0.id) }
        return revision
    }

    /// 這筆紀錄套用後的樣子，nil 代表刪除；不適用的原樣回傳。
    private func edited(_ record: Record, by edit: RecordBatchEdit) -> Record? {
        var record = record
        switch edit {
        case .delete:
            return nil
        case .category(let id):
            guard let category = categories.first(where: { $0.id == id }),
                  category.kind == record.kind, record.loan == nil, record.categoryID != id else { break }
            record.categoryID = id
            record.subcategory = nil
        case .account(let id):
            guard record.kind != .transfer, accounts.contains(where: { $0.id == id }),
                  currency(of: id) == record.currency ?? Self.homeCurrency else { break }
            record.accountID = id
        case .project(let id):
            guard id == nil || projects.contains(where: { $0.id == id }) else { break }
            record.projectID = id
        }
        return record
    }

    /// 復原一次批次操作。回傳值再復原一次就是重做。
    ///
    /// 只還原仍停在批次結果的部分：之後手動或同步改過的欄位保持原狀。
    @discardableResult
    public mutating func revert(_ revision: RecordRevision) -> RecordRevision {
        var reverted = RecordRevision()
        for change in revision.changes {
            guard let id = (change.before ?? change.after)?.id else { continue }
            let index = records.firstIndex { $0.id == id }
            let current = index.map { records[$0] }
            let restored: Record?
            switch (change.before, change.after) {
            case (let before?, nil) where current == nil:
                restored = before
                records.append(before)
            case (nil, let after?) where current == after:
                restored = nil
                records.remove(at: index!)
            case (let before?, let after?):
                guard let current, current.kind == after.kind else { continue }
                var record = current
                if current.accountID == after.accountID { record.accountID = before.accountID }
                if current.categoryID == after.categoryID && current.subcategory == after.subcategory {
                    record.categoryID = before.categoryID
                    record.subcategory = before.subcategory
                }
                if current.projectID == after.projectID { record.projectID = before.projectID }
                guard record != current else { continue }
                restored = record
                records[index!] = record
            default:
                continue
            }
            reverted.changes.append(.init(before: current, after: restored))
        }
        let used = Set(reverted.changes.flatMap { [$0.after?.accountID, $0.after?.toAccountID] })
        accounts += revision.accounts.filter { account in
            used.contains(account.id) && !accounts.contains { $0.id == account.id }
        }
        reverted.accounts = accounts.filter { used.contains($0.id) }
        return reverted
    }
}
