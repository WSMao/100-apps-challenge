import Foundation
import LedgerCore
import Observation

/// 啟動結果。帳本讀不出來時沒有 `AppModel`，也就沒有任何記帳或寫檔的途徑。
enum Launch {
    case ready(AppModel)
    case unreadable(reason: String)
}

@MainActor
@Observable
final class AppModel {
    private(set) var ledger: Ledger
    /// 手動更新的匯率。本機快取，不進帳本。
    private(set) var quotes: [ExchangeRate]
    private let rateCache: RateCache?
    var errorMessage: String?
    /// nil 代表不寫入磁碟（展示用資料）。
    private let store: LedgerStore?
    /// 不寫入磁碟時，用它記住刪過哪些紀錄；有存檔時由刪除標記負責。
    private var removedRecordIDs: Set<UUID> = []

    init(ledger: Ledger, store: LedgerStore?) {
        self.ledger = ledger
        self.store = store
        rateCache = store.map { RateCache(url: $0.url.deletingPathExtension().appendingPathExtension("rates.json")) }
        quotes = rateCache?.load() ?? []
    }

    func updateRate(_ currency: String, to rate: Decimal) {
        quotes = RateCache.replacing(ExchangeRate(currency: currency, rate: rate, date: .now), in: quotes)
        do {
            try rateCache?.save(quotes)
        } catch {
            errorMessage = "匯率儲存失敗：\(error.localizedDescription)"
        }
    }

    var netWorth: NetWorth { ledger.netWorthSummary(quotes: quotes) }

    static func launch() -> Launch {
        #if DEBUG
        if DebugOptions.useSampleData { return .ready(AppModel(ledger: .sample(), store: nil)) }
        if DebugOptions.useEmptyData { return .ready(AppModel(ledger: .starter(), store: nil)) }
        #endif
        #if os(macOS)
        // Mac 沒有沙盒時 Application Support 是所有 App 共用的，要有自己的子資料夾。
        let standard = URL.applicationSupportDirectory.appending(path: "com.wsmao.finwell/ledger.json")
        #else
        let standard = URL.applicationSupportDirectory.appending(path: "ledger.json")
        #endif
        #if DEBUG
        let store = LedgerStore(url: DebugOptions.ledgerFile ?? standard)
        #else
        let store = LedgerStore(url: standard)
        #endif
        do {
            let model = AppModel(ledger: try store.loadOrStart(), store: store)
            model.postDueRecords()
            return .ready(model)
        } catch {
            // 解碼錯誤的系統訊息看不出所以然，換成自己的說法；其他錯誤照原訊息。
            return .unreadable(reason: error is DecodingError ? "帳本檔案已損壞，內容無法解讀。" : error.localizedDescription)
        }
    }

    func update(_ change: (inout Ledger) -> Void) {
        let before = ledger.records
        change(&ledger)
        if store == nil {
            removedRecordIDs.formUnion(Set(before.map(\.id)).subtracting(ledger.records.map(\.id)))
        }
        do {
            try store?.save(ledger)
        } catch {
            errorMessage = "儲存失敗：\(error.localizedDescription)"
        }
    }

    /// 把排程到期的期別入帳。啟動、回到前景、換日和改排程時呼叫。
    func postDueRecords() {
        do {
            let deleted = try store?.deletedRecordIDs() ?? removedRecordIDs
            var posted = ledger
            if posted.postDueRecords(on: .now, deleted: deleted, quotes: quotes) > 0 { update { $0 = posted } }
        } catch {
            errorMessage = "週期收支入帳失敗：\(error.localizedDescription)"
        }
    }

    func changeSchedules(_ change: (inout Ledger) -> Void) {
        postDueRecords()
        update(change)
        postDueRecords()
    }

    func category(_ id: UUID?) -> LedgerCore.Category? { ledger.categories.first { $0.id == id } }
    func account(_ id: UUID?) -> Account? { ledger.accounts.first { $0.id == id } }
}
