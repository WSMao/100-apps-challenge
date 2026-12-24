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
    var errorMessage: String?
    /// nil 代表不寫入磁碟（展示用資料）。
    private let store: LedgerStore?

    init(ledger: Ledger, store: LedgerStore?) {
        self.ledger = ledger
        self.store = store
    }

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
            return .ready(AppModel(ledger: try store.load() ?? .starter(), store: store))
        } catch {
            // 解碼錯誤的系統訊息看不出所以然，換成自己的說法；其他錯誤照原訊息。
            return .unreadable(reason: error is DecodingError ? "帳本檔案已損壞，內容無法解讀。" : error.localizedDescription)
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
