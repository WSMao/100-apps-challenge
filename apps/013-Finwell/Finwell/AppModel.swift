import Foundation
import LedgerCore
import Observation

@MainActor
@Observable
final class AppModel {
    private(set) var ledger: Ledger
    var errorMessage: String?
    /// nil 代表不寫入磁碟（讀檔失敗、或展示用資料）。
    private let store: LedgerStore?

    init(ledger: Ledger, store: LedgerStore?, errorMessage: String? = nil) {
        self.ledger = ledger
        self.store = store
        self.errorMessage = errorMessage
    }

    static func launch() -> AppModel {
        #if DEBUG
        if DebugOptions.useSampleData { return AppModel(ledger: .sample(), store: nil) }
        if DebugOptions.useEmptyData { return AppModel(ledger: .starter(), store: nil) }
        #endif
        let store = LedgerStore(url: URL.applicationSupportDirectory.appending(path: "ledger.json"))
        do {
            return AppModel(ledger: try store.load() ?? .starter(), store: store)
        } catch {
            return AppModel(ledger: .starter(), store: nil,
                            errorMessage: "帳本讀取失敗，原始檔案已保留。本次的變更不會儲存。\n\(error.localizedDescription)")
        }
    }

    func update(_ change: (inout Ledger) -> Void) {
        change(&ledger)
        do {
            try store?.save(ledger)
        } catch {
            errorMessage = "儲存失敗：\(error.localizedDescription)"
        }
    }

    func category(_ id: UUID?) -> LedgerCore.Category? { ledger.categories.first { $0.id == id } }
    func account(_ id: UUID?) -> Account? { ledger.accounts.first { $0.id == id } }
}
