import Foundation

extension Ledger {
    /// 首次開啟時的預設帳戶與類別。
    public static func starter() -> Ledger {
        func expense(_ name: String, _ symbol: String, _ color: Int, _ subs: [String]) -> Category {
            Category(kind: .expense, name: name, symbol: symbol, color: color, subcategories: subs)
        }
        func income(_ name: String, _ symbol: String, _ color: Int) -> Category {
            Category(kind: .income, name: name, symbol: symbol, color: color)
        }
        var ledger = Ledger(
            accounts: [
                Account(name: "現金", kind: .cash),
                Account(name: "銀行帳戶", kind: .bank),
                Account(name: "信用卡", kind: .creditCard, statementDay: 5, dueDay: 20),
            ],
            categories: [
                expense("飲食", "fork.knife", 0xF2994A, ["早餐", "午餐", "晚餐", "飲料", "點心"]),
                expense("交通", "tram.fill", 0x2D9CDB, ["大眾運輸", "加油", "停車", "計程車"]),
                expense("購物", "bag.fill", 0xEB5757, ["服飾", "3C", "雜貨"]),
                expense("居家", "house.fill", 0x27AE60, ["房租", "水電", "網路", "日用品"]),
                expense("娛樂", "gamecontroller.fill", 0x9B51E0, ["電影", "遊戲", "旅遊"]),
                expense("醫療", "cross.case.fill", 0x56CCF2, ["門診", "藥品", "保健"]),
                expense("學習", "book.fill", 0xF2C94C, ["書籍", "課程"]),
                expense("其他", "ellipsis", 0x828282, []),
                income("薪資", "dollarsign.circle.fill", 0x27AE60),
                income("獎金", "gift.fill", 0xF2994A),
                income("投資", "chart.line.uptrend.xyaxis", 0x2D9CDB),
                income("其他", "ellipsis", 0x828282),
            ],
            projects: [Project(name: "生活開銷", monthlyBudget: 20000), Project(name: "旅行")]
        )
        // 每台裝置的預設項目識別碼相同，同步後才不會變成兩份。順序就是識別碼，預設清單只能往後加。
        for index in ledger.accounts.indices { ledger.accounts[index].id = starterID(1, index) }
        for index in ledger.categories.indices { ledger.categories[index].id = starterID(2, index) }
        for index in ledger.projects.indices { ledger.projects[index].id = starterID(3, index) }
        return ledger
    }

    private static func starterID(_ group: Int, _ index: Int) -> UUID {
        UUID(uuidString: String(format: "F1A70000-0000-4000-8000-%04X%08X", group, index + 1))!
    }
}
