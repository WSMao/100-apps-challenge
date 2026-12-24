import CryptoKit
import Foundation

extension UUID {
    /// 由內容決定的識別碼（SHA-256、UUID 版本 8），各裝置各自產生也是同一個。已經寫進帳本，算法不可改。
    init(derivedFrom text: String) {
        var bytes = Array(SHA256.hash(data: Data(text.utf8)).prefix(16))
        bytes[6] = bytes[6] & 0x0F | 0x80  // UUID 版本 8
        bytes[8] = bytes[8] & 0x3F | 0x80
        self = bytes.withUnsafeBytes { UUID(uuid: $0.load(as: uuid_t.self)) }
    }
}
