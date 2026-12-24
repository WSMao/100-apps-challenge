import Foundation

/// 本機 JSON 存檔，逐項目保存。
public struct LedgerStore: Sendable {
    /// 目前的存檔格式版本。改動資料結構時，舊檔需要轉換、或舊版 App 重存會丟資料，才加一，並在 `items()` 補上轉換。
    public static let formatVersion = 8

    public struct NewerFormatError: LocalizedError {
        public let version: Int
        public var errorDescription: String? { "帳本是較新版本的 App 存的（格式 \(version)），請先更新 App。" }
    }

    /// 存檔裡的版本號欄位。加入版本號之前存的檔案沒有這個欄位，視為第 1 版。
    private struct FormatStamp: Decodable { var version: Int? }

    private struct Document: Codable {
        var version: Int
        var items: [LedgerItem]
    }

    public let url: URL

    public init(url: URL) { self.url = url }

    /// 尚未存過檔時回傳 nil；檔案存在但讀不懂時丟出錯誤，避免被空白帳本覆蓋。
    public func load() throws -> Ledger? {
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        return Ledger(itemValues: try items().compactMap(\.value))
    }

    /// App 啟動時用：尚未存過檔就以預設帳本開始並立刻存檔，之後刪掉預設項目才留得下刪除標記。
    public func loadOrStart() throws -> Ledger {
        if let ledger = try load() { return ledger }
        let starter = Ledger.starter()
        try save(starter)
        return starter
    }

    /// 存檔裡的所有項目，含刪除標記。尚未存過檔時是空的。
    public func items() throws -> [LedgerItem] {
        guard FileManager.default.fileExists(atPath: url.path) else { return [] }
        let data = try Data(contentsOf: url)
        let decoder = JSONDecoder()
        let version = try decoder.decode(FormatStamp.self, from: data).version ?? 1
        guard version <= Self.formatVersion else { throw NewerFormatError(version: version) }
        guard version >= 2 else {
            // 第 1 版是整本帳一個物件、沒有逐項目的時間；用檔案修改時間，各項目不會晚於它。
            let written = try FileManager.default.attributesOfItem(atPath: url.path)[.modificationDate] as? Date
            return try decoder.decode(Ledger.self, from: data).itemValues
                .map { LedgerItem(id: $0.id, modifiedAt: written ?? .distantPast, value: $0.value, order: LedgerItem.unordered) }
                .fillingOrder()
        }
        return try decoder.decode(Document.self, from: data).items.fillingOrder()
    }

    /// 和存檔裡的版本比對：新增或改過的項目記為 `now` 修改，拿掉的項目留下刪除標記。
    public func save(_ ledger: Ledger, at now: Date = .now) throws {
        let previous = try items()
        var unmatched = Dictionary(previous.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        // 原封不動的預設項目不算任何人的修改，不可蓋掉別台裝置改過或刪掉的版本。
        let defaults = Dictionary(uniqueKeysWithValues: Ledger.starter().itemValues.map { ($0.id, $0.value) })
        var counts: [LedgerItem.Kind: Int] = [:]
        // 排程排在紀錄前面，入帳紀錄處理到時它的排程時間已經知道了。
        var scheduleTimes: [UUID: Date] = [:]
        var items = ledger.itemValues.map { id, value -> LedgerItem in
            let position = counts[id.kind, default: 0]
            counts[id.kind] = position + 1
            let old = unmatched.removeValue(forKey: id)
            if let old, old.value == value {
                if id.kind == .schedule { scheduleTimes[id.uuid] = old.modifiedAt }
                return old
            }
            // 原封不動的預設項目，以及第一次出現的自動入帳紀錄，視為最舊：
            // 別台裝置的修改與刪除才不會被它蓋掉。
            var autoPosted: Record?
            if old == nil, case .record(let record) = value, record.isAutoPosted { autoPosted = record }
            let modifiedAt = if let scheduleID = autoPosted?.scheduleID {
                Self.postingStamp(scheduleModifiedAt: scheduleTimes[scheduleID])
            } else if old == nil && defaults[id] == value {
                Date.distantPast
            } else {
                Self.stamp(now, after: old)
            }
            if id.kind == .schedule { scheduleTimes[id.uuid] = modifiedAt }
            // 改過的項目留在原位；新的（含刪掉又加回來的）排在建立的時間點。
            let kept = old?.isDeleted == false ? old : nil
            return LedgerItem(id: id, modifiedAt: modifiedAt, value: value,
                              createdAt: kept?.createdAt ?? autoPosted?.date, order: kept?.order ?? position)
        }
        // 帳本裡不見了的項目留下刪除標記。
        items += previous.filter { unmatched[$0.id] != nil }
            .map {
                guard !$0.isDeleted else { return $0 }
                let modifiedAt = Self.stamp(now, after: $0)
                guard $0.id.kind == .account else { return LedgerItem(id: $0.id, modifiedAt: modifiedAt, value: nil) }
                return LedgerItem(id: $0.id, modifiedAt: modifiedAt, value: nil, deletedValue: $0.value,
                                  createdAt: $0.createdAt, order: $0.order)
            }
        try write(items)
    }

    /// 自動入帳紀錄的時間：遠早於任何實際時間，使用者的修改與刪除一定勝出；
    /// 同一期的兩個版本之間，用較新排程條件入帳的勝出。
    private static func postingStamp(scheduleModifiedAt: Date?) -> Date {
        Date.distantPast.addingTimeInterval(max(0, scheduleModifiedAt?.timeIntervalSinceReferenceDate ?? 0))
    }

    /// 看著舊版本改出來的版本一定比它新，即使舊版本來自時鐘較快的裝置。
    private static func stamp(_ now: Date, after old: LedgerItem?) -> Date {
        guard let old else { return now }
        return max(now, old.modifiedAt.addingTimeInterval(0.001))
    }

    /// 併入別處來的項目。有改到存檔時回傳併入後的帳本。
    func merge(_ remote: [LedgerItem]) throws -> Ledger? {
        let local = try items()
        let merged = LedgerItem.merge(local, remote)
        guard merged != local else { return nil }
        try write(merged)
        return Ledger(itemValues: merged.compactMap(\.value))
    }

    private func write(_ items: [LedgerItem]) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(Document(version: Self.formatVersion, items: items)).write(to: url, options: .atomic)
    }
}
