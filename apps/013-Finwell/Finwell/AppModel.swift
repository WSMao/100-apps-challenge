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
    /// 抓到或手動更新的匯率。本機快取，不進帳本。
    private(set) var quotes: [ExchangeRate]
    private let rateCache: RateCache?
    /// nil 代表不連網抓匯率（展示資料與測試）。
    private let rateProvider: (any ExchangeRateProvider)?
    /// 最近一次更新抓不到的幣別。
    private(set) var staleCurrencies: [String] = []
    private var ratesFetched: Date?
    var errorMessage: String?
    /// nil 代表不寫入磁碟（展示用資料）。
    private let store: LedgerStore?
    /// 不寫入磁碟時，用它記住刪過哪些紀錄；有存檔時由刪除標記負責。
    private var removedRecordIDs: Set<UUID> = []

    init(ledger: Ledger, store: LedgerStore?, rateProvider: (any ExchangeRateProvider)? = nil) {
        self.ledger = ledger
        self.rateProvider = rateProvider
        self.store = store
        rateCache = store.map { RateCache(url: $0.url.deletingPathExtension().appendingPathExtension("rates.json")) }
        quotes = rateCache?.load() ?? []
    }

    func updateRate(_ currency: String, to rate: Decimal) {
        quotes = RateCache.replacing(ExchangeRate(currency: currency, rate: rate, date: .now), in: quotes)
        staleCurrencies.removeAll { $0 == currency }
        saveRates()
    }

    /// 抓各幣別的最新匯率。六小時內抓過就不再抓。
    func refreshRates() async {
        guard let rateProvider, ratesFetched.map({ Date.now.timeIntervalSince($0) > 6 * 3600 }) ?? true else { return }
        ratesFetched = .now
        let currencies = Ledger.supportedCurrencies.filter { $0 != Ledger.homeCurrency }
        let result = await RateCache.refresh(quotes, currencies: currencies, from: rateProvider)
        // 抓的期間可能手動改過，以現在手上較新的為準。
        for quote in result.quotes where !quotes.contains(where: { $0.currency == quote.currency && $0.date > quote.date }) {
            quotes = RateCache.replacing(quote, in: quotes)
        }
        staleCurrencies = result.failed
        // 一個都沒抓到多半是沒網路，下次回到前景再試。
        if result.failed.count == currencies.count { ratesFetched = nil }
        saveRates()
    }

    private func saveRates() {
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
        var rates: (any ExchangeRateProvider)? = FrankfurterRates()
        #if DEBUG
        if DebugOptions.ledgerFile != nil { rates = nil }
        #endif
        do {
            let model = AppModel(ledger: try store.loadOrStart(), store: store, rateProvider: rates)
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
