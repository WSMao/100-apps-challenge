import Foundation

/// 雲端上自某個時間點之後變過的項目。
public struct CloudChanges: Sendable {
    public let items: [LedgerItem]
    /// 下次從這裡接著取。內容由端點自己決定。
    public let token: Data?

    public init(items: [LedgerItem], token: Data?) {
        self.items = items
        self.token = token
    }
}

/// 雲端端點：每個項目一筆，刪除標記也是一筆。
public protocol LedgerCloud: Sendable {
    func changes(since token: Data?) async throws -> CloudChanges
    /// 寫入項目。取得 `token` 之後雲端上被改過的項目不寫入，回傳它們的識別碼。
    func save(_ items: [LedgerItem], since token: Data?) async throws -> Set<LedgerItem.ID>
}

/// 這台裝置的帳本副本在同步中的角色：併入雲端的項目、算出還沒上傳的項目。
///
/// 和 App 的存檔在同一個 actor 上，併入與換掉記憶體帳本之間不會插進另一次存檔。
@MainActor
public final class SyncReplica {
    private struct State: Codable {
        var token: Data?
        /// 每個項目雲端上目前的版本。和存檔不同的就是待上傳。
        var known: [LedgerItem] = []
    }

    private let store: LedgerStore
    private let stateURL: URL
    private var state: State
    private var known: [LedgerItem.ID: LedgerItem]
    /// 併入改到帳本後呼叫。持有記憶體帳本的一方要在這裡換掉它，否則下次存檔會把併入的項目當成刪除。
    public var onChange: ((Ledger) -> Void)?

    public init(store: LedgerStore, stateURL: URL) {
        self.store = store
        self.stateURL = stateURL
        // 同步狀態讀不到時從頭取一次即可，併入是冪等的。
        let state = (try? Data(contentsOf: stateURL)).flatMap { try? JSONDecoder().decode(State.self, from: $0) } ?? State()
        self.state = state
        known = Dictionary(state.known.map { ($0.id, $0) }, uniquingKeysWith: { _, last in last })
    }

    /// 併入從雲端取得的項目。
    public func receive(_ items: [LedgerItem]) throws {
        if let ledger = try store.merge(items) { onChange?(ledger) }
        for item in items { known[item.id] = item }
        try persist()
    }

    /// 雲端還沒有目前版本的項目。
    public func pendingItems() throws -> [LedgerItem] {
        try store.items().filter { known[$0.id] != $0 }
    }

    /// 雲端已收下這些版本。
    public func confirmSent(_ items: [LedgerItem]) throws {
        for item in items { known[item.id] = item }
        try persist()
    }

    /// 和雲端對齊：先取回再上傳。上傳途中被別台搶先時重來。
    public func sync(with cloud: any LedgerCloud) async throws {
        for _ in 0..<5 {
            let changes = try await cloud.changes(since: state.token)
            try receive(changes.items)
            state.token = changes.token
            try persist()

            let pending = try pendingItems()
            if pending.isEmpty { return }
            let rejected = try await cloud.save(pending, since: changes.token)
            try confirmSent(pending.filter { !rejected.contains($0.id) })
            if rejected.isEmpty { return }
        }
        throw SyncBusyError()
    }

    private func persist() throws {
        state.known = Array(known.values)
        try FileManager.default.createDirectory(at: stateURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(state).write(to: stateURL, options: .atomic)
    }
}

public struct SyncBusyError: LocalizedError {
    public var errorDescription: String? { "其他裝置正在同步，請稍後再試。" }
}
