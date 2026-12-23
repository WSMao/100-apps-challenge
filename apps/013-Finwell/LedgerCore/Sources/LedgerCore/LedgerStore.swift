import Foundation

/// 本機 JSON 存檔。
public struct LedgerStore: Sendable {
    /// 目前的存檔格式版本。改動資料結構、讓舊檔需要轉換時才加一，並在 `load()` 補上轉換。
    public static let formatVersion = 1

    public struct NewerFormatError: LocalizedError {
        public let version: Int
        public var errorDescription: String? { "帳本是較新版本的 App 存的（格式 \(version)），請先更新 App。" }
    }

    /// 存檔裡的版本號欄位，讀寫共用；加入版本號之前存的檔案沒有這個欄位，視為第 1 版。
    private struct FormatStamp: Codable { var version: Int? }

    public let url: URL

    public init(url: URL) { self.url = url }

    /// 尚未存過檔時回傳 nil；檔案存在但讀不懂時丟出錯誤，避免被空白帳本覆蓋。
    public func load() throws -> Ledger? {
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        let data = try Data(contentsOf: url)
        let decoder = JSONDecoder()
        let version = try decoder.decode(FormatStamp.self, from: data).version ?? 1
        guard version <= Self.formatVersion else { throw NewerFormatError(version: version) }
        return try decoder.decode(Ledger.self, from: data)
    }

    public func save(_ ledger: Ledger) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(VersionedLedger(ledger: ledger)).write(to: url, options: .atomic)
    }

    /// 版本號和帳本欄位寫在同一層，舊版 App 仍讀得懂第 1 版。
    private struct VersionedLedger: Encodable {
        let ledger: Ledger

        func encode(to encoder: Encoder) throws {
            try ledger.encode(to: encoder)
            try FormatStamp(version: LedgerStore.formatVersion).encode(to: encoder)
        }
    }
}
