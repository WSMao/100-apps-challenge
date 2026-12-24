import Foundation

/// 本機 JSON 存檔，逐項目保存。
public struct LedgerStore: Sendable {
    /// 目前的存檔格式版本。改動資料結構時，舊檔需要轉換、或舊版 App 重存會丟資料，才加一，並在 `items()` 補上轉換。
    public static let formatVersion = 3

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
                .map { LedgerItem(id: $0.id, modifiedAt: written ?? .distantPast, value: $0.value) }
        }
        return try decoder.decode(Document.self, from: data).items
    }

    /// 和存檔裡的版本比對：新增或改過的項目記為 `now` 修改，拿掉的項目留下刪除標記。
    public func save(_ ledger: Ledger, at now: Date = .now) throws {
        let previous = try items()
        var unmatched = Dictionary(previous.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var items = ledger.itemValues.map { id, value in
            if let old = unmatched.removeValue(forKey: id), old.value == value { return old }
            // 第一次出現的自動入帳紀錄視為最舊，另一台裝置的修改與刪除才不會被它蓋掉。
            if unmatched.removeValue(forKey: id) == nil, !previous.contains(where: { $0.id == id }),
               case .record(let record) = value, record.isAutoPosted {
                return LedgerItem(id: id, modifiedAt: .distantPast, value: value)
            }
            return LedgerItem(id: id, modifiedAt: now, value: value)
        }
        // 帳本裡不見了的項目留下刪除標記。
        items += previous.filter { unmatched[$0.id] != nil }
            .map { $0.isDeleted ? $0 : LedgerItem(id: $0.id, modifiedAt: now, value: nil) }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(Document(version: Self.formatVersion, items: items)).write(to: url, options: .atomic)
    }
}
