#if DEBUG
import Foundation
import LedgerCore

/// 供截圖與 UI 測試使用的啟動參數，例如 `-sampleData -screen reports`。
/// `-ledgerFile <路徑>` 改讀寫指定的帳本檔。
enum DebugOptions {
    static var useSampleData: Bool { ProcessInfo.processInfo.arguments.contains("-sampleData") }
    static var useEmptyData: Bool { ProcessInfo.processInfo.arguments.contains("-emptyData") }
    static var screen: String? { UserDefaults.standard.string(forKey: "screen") }
    static var ledgerFile: URL? { UserDefaults.standard.string(forKey: "ledgerFile").map { URL(filePath: $0) } }
}

extension Ledger {
    static func sample(now: Date = .now) -> Ledger {
        var ledger = Ledger.starter()
        ledger.accounts[0].initialBalance = 3000
        ledger.accounts[1].initialBalance = 85000
        let cash = ledger.accounts[0].id, bank = ledger.accounts[1].id, card = ledger.accounts[2].id
        let calendar = Calendar.current

        func add(_ daysAgo: Int, _ categoryName: String, _ sub: String?, _ amount: Decimal, _ account: UUID, _ name: String = "") {
            let category = ledger.categories.first { $0.name == categoryName }!
            var record = Record(kind: category.kind, amount: amount,
                                date: calendar.date(byAdding: .day, value: -daysAgo, to: now)!,
                                accountID: account, categoryID: category.id)
            record.subcategory = sub
            record.name = name
            record.projectID = category.kind == .expense ? ledger.projects[0].id : nil
            ledger.records.append(record)
        }


        add(0, "飲食", "早餐", 65, cash, "蛋餅豆漿")
        add(0, "飲食", "午餐", 120, card)
        add(0, "交通", "大眾運輸", 40, cash)
        add(1, "購物", "雜貨", 458, card, "超市採買")
        add(2, "娛樂", "電影", 320, card)
        add(3, "居家", "網路", 899, bank)
        add(4, "學習", "書籍", 380, card)
        add(5, "薪資", nil, 52000, bank, "十二月薪水")
        add(6, "醫療", "門診", 200, cash)
        add(8, "居家", "房租", 12000, bank)

        func trade(_ daysAgo: Int, _ side: TradeSide, _ symbol: String, _ name: String, _ shares: Decimal, _ price: Decimal, _ fee: Decimal, _ tax: Decimal = 0) {
            var trade = StockTrade(side: side, symbol: symbol, shares: shares, price: price, fee: fee, tax: tax,
                                   date: calendar.date(byAdding: .day, value: -daysAgo, to: now)!, accountID: bank)
            trade.name = name
            ledger.trades.append(trade)
        }

        trade(30, .buy, "0050", "元大台灣50", 100, 180, 20)
        trade(20, .buy, "2330", "台積電", 20, 1000, 28)
        trade(7, .sell, "0050", "元大台灣50", 40, 195, 20, 7)

        ledger.records[0].merchant = "早安美芝城"
        let lunch = ledger.records[1]
        ledger.templates = [Template(title: "午餐", record: lunch)]
        return ledger
    }
}
#endif
