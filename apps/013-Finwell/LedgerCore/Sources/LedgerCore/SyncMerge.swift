import Foundation

extension LedgerItem {
    /// 合併兩邊的項目：同一項目以最後修改的版本整個取代。
    static func merge(_ local: [LedgerItem], _ remote: [LedgerItem]) -> [LedgerItem] {
        var items = local
        var positions = Dictionary(items.enumerated().map { ($0.element.id, $0.offset) }, uniquingKeysWith: { first, _ in first })
        for item in remote {
            guard let position = positions[item.id] else {
                positions[item.id] = items.count
                items.append(item)
                continue
            }
            if item.supersedes(items[position]) { items[position] = item }
        }
        // 帳本裡各清單的順序就是項目的順序；各裝置用同一個規則排，看到的才一樣。
        return keepingAccountsInUse(items).sorted {
            ($0.createdAt, $0.order, $0.id.uuid.uuidString) < ($1.createdAt, $1.order, $1.id.uuid.uuidString)
        }
    }

    /// 時間相同時刪除優先，再比內容的編碼。規則和抵達順序無關，各裝置才會選到同一個版本。
    private func supersedes(_ other: LedgerItem) -> Bool {
        if modifiedAt != other.modifiedAt { return modifiedAt > other.modifiedAt }
        if isDeleted != other.isDeleted { return isDeleted }
        return other.canonicalEncoding.lexicographicallyPrecedes(canonicalEncoding)
    }

    private var canonicalEncoding: Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        return (try? encoder.encode(self)) ?? Data()
    }

    /// 「仍有紀錄、股票買賣、現金股利或排程的帳戶不可刪除」跨裝置也成立：一台刪帳戶、另一台同時在上面記帳時，帳戶復原。
    /// 復原時間只由刪除標記決定，各裝置各自復原也會得到同一個版本。
    private static func keepingAccountsInUse(_ items: [LedgerItem]) -> [LedgerItem] {
        var inUse: Set<UUID> = []
        for value in items.map(\.value) {
            switch value {
            case .record(let record)?:
                inUse.insert(record.accountID)
                if let target = record.toAccountID { inUse.insert(target) }
            case .trade(let trade)?:
                inUse.insert(trade.accountID)
            case .stockAction(let action)?:
                if let accountID = action.accountID { inUse.insert(accountID) }
            case .schedule(let schedule)?:
                inUse.insert(schedule.record.accountID)
            default:
                break
            }
        }
        return items.map { item in
            guard item.isDeleted, item.id.kind == .account, inUse.contains(item.id.uuid), let last = item.deletedValue else { return item }
            return LedgerItem(id: item.id, modifiedAt: item.modifiedAt.addingTimeInterval(0.001), value: last,
                              createdAt: item.createdAt, order: item.order)
        }
    }
}
