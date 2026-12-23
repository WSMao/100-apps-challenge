import Foundation

/// 本機 JSON 存檔。
public struct LedgerStore: Sendable {
    public let url: URL

    public init(url: URL) { self.url = url }

    /// 尚未存過檔時回傳 nil；檔案存在但讀不懂時丟出錯誤，避免被空白帳本覆蓋。
    public func load() throws -> Ledger? {
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        return try JSONDecoder().decode(Ledger.self, from: Data(contentsOf: url))
    }

    public func save(_ ledger: Ledger) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(ledger).write(to: url, options: .atomic)
    }
}
