import CloudKit

/// `SyncReplica` 和 iCloud 私人資料庫之間的 CKSyncEngine 接線。
///
/// 尚未在真實 iCloud 上驗證，App 也還沒有建立它：需要 CloudKit 與遠端通知授權（付費開發者帳號），見 #424。
/// 每個項目是一筆 `CKRecord`，刪除標記也是（不刪 `CKRecord`），衝突一律交給 `SyncReplica` 合併。
@MainActor
public final class CloudKitLedgerSync: CKSyncEngineDelegate {
    public enum Failure: String, Error, Codable {
        /// iCloud 帳號登出或換人。停止同步，避免把這本帳上傳到另一個帳號。
        case accountChanged
        /// 雲端的帳本被整個刪除。停止同步，避免自作主張重新上傳或清掉本機。
        case cloudDataRemoved
    }

    private struct State: Codable {
        var engine: CKSyncEngine.State.Serialization?
        /// 各筆 `CKRecord` 在雲端的系統欄位；存檔時帶著它，iCloud 才知道我們看過哪個版本。
        var systemFields: [String: Data] = [:]
        var stopped: Failure?
    }

    private static let zoneID = CKRecordZone.ID(zoneName: "Ledger")

    private let replica: SyncReplica
    private let stateURL: URL
    private var state: State
    /// 取回的內容沒能併入（檔案寫不進去、較新版本的格式）。這次執行期間不再上傳，也不保存取回進度，下次啟動重取。
    private var receiveError: (any Error)?
    private var sendError: (any Error)?
    private var engine: CKSyncEngine!

    /// 目前無法同步的原因。
    public var failure: (any Error)? { state.stopped ?? receiveError ?? sendError }

    public init(replica: SyncReplica, database: CKDatabase, stateURL: URL) {
        self.replica = replica
        self.stateURL = stateURL
        state = (try? Data(contentsOf: stateURL)).flatMap { try? JSONDecoder().decode(State.self, from: $0) } ?? State()
        engine = CKSyncEngine(.init(database: database, stateSerialization: state.engine, delegate: self))
        if state.engine == nil {
            engine.state.add(pendingDatabaseChanges: [.saveZone(CKRecordZone(zoneID: Self.zoneID))])
        }
        scheduleUploads()
    }

    /// 本機存檔後呼叫，把還沒上傳的項目排進佇列。
    public func scheduleUploads() {
        guard state.stopped == nil else { return }
        do {
            enqueue(try replica.pendingItems().map(\.id))
        } catch {
            sendError = error
        }
    }

    private func enqueue(_ ids: [LedgerItem.ID]) {
        engine.state.add(pendingRecordZoneChanges: ids.map { .saveRecord(Self.recordID($0)) })
    }

    // MARK: - CKSyncEngineDelegate

    public func handleEvent(_ event: CKSyncEngine.Event, syncEngine: CKSyncEngine) async {
        switch event {
        case .stateUpdate(let update):
            guard receiveError == nil else { return }
            state.engine = update.stateSerialization
            persist()
        case .accountChange(let change):
            switch change.changeType {
            case .signIn: scheduleUploads()
            case .signOut, .switchAccounts: stop(.accountChanged)
            @unknown default: stop(.accountChanged)
            }
        case .fetchedDatabaseChanges(let changes):
            if changes.deletions.contains(where: { $0.zoneID == Self.zoneID }) { stop(.cloudDataRemoved) }
        case .fetchedRecordZoneChanges(let changes):
            receive(changes.modifications.map(\.record))
        case .sentRecordZoneChanges(let changes):
            sendError = nil
            confirm(changes.savedRecords)
            changes.failedRecordSaves.forEach(retry)
        case .sentDatabaseChanges(let changes):
            if let failed = changes.failedZoneSaves.first { sendError = failed.error }
        default:
            break
        }
    }

    public func nextRecordZoneChangeBatch(_ context: CKSyncEngine.SendChangesContext, syncEngine: CKSyncEngine) async -> CKSyncEngine.RecordZoneChangeBatch? {
        guard state.stopped == nil, receiveError == nil else { return nil }
        let queued = syncEngine.state.pendingRecordZoneChanges.filter { context.options.scope.contains($0) }
        var records: [CKRecord.ID: CKRecord] = [:]
        do {
            for item in try replica.pendingItems() {
                records[Self.recordID(item.id)] = try record(for: item)
            }
        } catch {
            sendError = error
            return nil
        }
        // 排進佇列之後已經不需要上傳的項目。
        syncEngine.state.remove(pendingRecordZoneChanges: queued.filter {
            if case .saveRecord(let id) = $0 { records[id] == nil } else { false }
        })
        let ready = records
        return await CKSyncEngine.RecordZoneChangeBatch(pendingChanges: queued) { ready[$0] }
    }

    // MARK: - 轉換

    private static func recordID(_ id: LedgerItem.ID) -> CKRecord.ID {
        CKRecord.ID(recordName: "\(id.kind.rawValue).\(id.uuid.uuidString)", zoneID: zoneID)
    }

    private func record(for item: LedgerItem) throws -> CKRecord {
        let id = Self.recordID(item.id)
        let cached = state.systemFields[id.recordName].flatMap { data -> CKRecord? in
            guard let coder = try? NSKeyedUnarchiver(forReadingFrom: data) else { return nil }
            coder.requiresSecureCoding = true
            return CKRecord(coder: coder)
        }
        let record = cached ?? CKRecord(recordType: "Item", recordID: id)
        record["format"] = LedgerStore.formatVersion
        record.encryptedValues["item"] = try JSONEncoder().encode(item)
        return record
    }

    private static func item(in record: CKRecord) throws -> LedgerItem {
        let format = record["format"] as? Int ?? LedgerStore.formatVersion
        guard format <= LedgerStore.formatVersion else { throw LedgerStore.NewerFormatError(version: format) }
        guard let data = record.encryptedValues["item"] as? Data else { throw CocoaError(.coderValueNotFound) }
        return try JSONDecoder().decode(LedgerItem.self, from: data)
    }

    private func remember(_ record: CKRecord) {
        let coder = NSKeyedArchiver(requiringSecureCoding: true)
        record.encodeSystemFields(with: coder)
        state.systemFields[record.recordID.recordName] = coder.encodedData
    }

    // MARK: - 取回與上傳結果

    private func receive(_ records: [CKRecord]) {
        do {
            try replica.receive(records.map(Self.item(in:)))
            records.forEach(remember)
            persist()
            scheduleUploads()
        } catch {
            receiveError = error
        }
    }

    private func confirm(_ records: [CKRecord]) {
        records.forEach(remember)
        persist()
        do {
            // 以實際送出的版本為準：上傳途中又改過的項目仍是待上傳。
            try replica.confirmSent(records.map(Self.item(in:)))
        } catch {
            sendError = error
        }
    }

    private func retry(_ failed: CKSyncEngine.Event.SentRecordZoneChanges.FailedRecordSave) {
        let name = failed.record.recordID.recordName
        switch failed.error.code {
        case .serverRecordChanged:
            // 併入雲端版本；本機版本較新時仍是待上傳，下一批帶著新的系統欄位重送。
            if let server = failed.error.serverRecord { receive([server]) }
            return
        case .zoneNotFound:
            engine.state.add(pendingDatabaseChanges: [.saveZone(CKRecordZone(zoneID: Self.zoneID))])
            state.systemFields[name] = nil
        case .unknownItem:
            state.systemFields[name] = nil
        default:
            // 網路、流量限制等暫時性錯誤由 CKSyncEngine 自行重試；其他留待下次 `scheduleUploads()`。
            sendError = failed.error
            return
        }
        persist()
        engine.state.add(pendingRecordZoneChanges: [.saveRecord(failed.record.recordID)])
    }

    private func stop(_ failure: Failure) {
        state.stopped = failure
        persist()
    }

    private func persist() {
        do {
            try FileManager.default.createDirectory(at: stateURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(state).write(to: stateURL, options: .atomic)
        } catch {
            sendError = error
        }
    }
}
