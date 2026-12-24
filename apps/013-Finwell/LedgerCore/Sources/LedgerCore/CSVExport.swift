import Foundation

extension Ledger {
    /// 整本帳的 CSV 備份：UTF-8（含 BOM）、CRLF 換行，每種資料一段，段落之間空一行。
    public func csv(calendar: Calendar = .current) -> String {
        var sorted = self
        sorted.records.sort { $0.date < $1.date }
        sorted.trades.sort { $0.date < $1.date }
        sorted.stockActions.sort { $0.date < $1.date }

        let export = CSVExport(ledger: self, calendar: calendar)
        var rows: [LedgerItem.Kind: [[Cell]]] = [:]
        let ticks = export.tickRows()
        // 逐一處理每種項目：帳本新增一種集合時，這裡沒補上就編譯不過，備份不會默默漏掉。
        for (id, value) in sorted.itemValues {
            let row: [Cell]? = switch value {
            case .record(let record): export.row(record)
            case .account(let account): export.row(account)
            case .category(let category): export.row(category)
            case .project(let project): export.row(project)
            case .template(let template): export.row(template)
            case .schedule(let schedule): export.row(schedule)
            case .trade(let trade): export.row(trade)
            case .stockAction(let action): export.row(action)
            case .reconciliation(let mark): ticks[mark.id]
            }
            if let row { rows[id.kind, default: []].append(row) }
        }

        // 沒有資料的段落也保留標題，看得出是空的而不是漏掉。
        let sections = CSVExport.order.map { kind in
            let layout = CSVExport.layout(kind)
            return export.section(layout.title, layout.header, rows[kind] ?? [])
        }
        return "\u{FEFF}" + sections.joined(separator: "\r\n")
    }
}

private enum Cell {
    case text(String)
    case number(String)

    static let empty = Cell.text("")

    var encoded: String {
        switch self {
        case .number(let number):
            return number
        case .text(var text):
            // 試算表會把這些開頭當公式執行（含全形），前面加單引號。原本就以單引號開頭的也加，還原時一律去掉一個即可。
            // 以 unicode scalar 判斷：Swift 把 CRLF 當成一個字元。
            if let first = text.unicodeScalars.first, "=+-@＝＋－＠\t\r\n'".unicodeScalars.contains(first) {
                text = "'" + text
            }
            guard text.unicodeScalars.contains(where: { ",\"\r\n".unicodeScalars.contains($0) }) else { return text }
            return "\"" + text.replacingOccurrences(of: "\"", with: "\"\"") + "\""
        }
    }
}

private struct CSVExport {
    let ledger: Ledger
    let calendar: Calendar

    private static let contentHeader = ["類型", "金額", "帳戶", "轉入帳戶", "類別", "子類別", "專案", "名稱", "商家", "備註", "對象"]

    /// 加在紀錄、範本與排程列的最後，原有欄位的位置不變。
    private static let currencyHeader = ["幣別", "匯率", "轉入金額"]

    /// 段落在檔案裡的順序。
    static let order: [LedgerItem.Kind] = LedgerItem.Kind.allCases.sorted { position($0) < position($1) }

    private static func position(_ kind: LedgerItem.Kind) -> Int {
        switch kind {
        case .record: 0
        case .account: 1
        case .category: 2
        case .project: 3
        case .template: 4
        case .schedule: 5
        case .trade: 6
        case .stockAction: 7
        case .reconciliation: 8
        }
    }

    static func layout(_ kind: LedgerItem.Kind) -> (title: String, header: [String]) {
        switch kind {
        case .record: (title: "紀錄", header: ["日期"] + contentHeader + ["排程入帳"] + currencyHeader)
        case .account: (title: "帳戶", header: ["名稱", "類型", "初始餘額", "結帳日", "繳款日", "幣別", "開戶匯率", "開戶匯率日期"])
        case .category: (title: "類別", header: ["類型", "名稱", "子類別", "圖示", "顏色"])
        case .project: (title: "專案", header: ["名稱", "每月預算"])
        case .template: (title: "範本", header: ["範本名稱"] + contentHeader + currencyHeader)
        case .schedule: (title: "排程", header: contentHeader + ["頻率", "間隔", "開始日", "結束日", "暫停期間", "已處理到", "分期期數", "分期利息手續費", "結清日", "結清金額"] + currencyHeader)
        case .trade: (title: "股票買賣", header: ["日期", "買賣", "市場", "幣別", "股票代號", "股票名稱", "股數", "成交價", "手續費", "稅", "帳戶"])
        case .stockAction: (title: "股利與分割", header: ["日期", "種類", "市場", "幣別", "股票代號", "股利總額", "預扣稅", "入帳帳戶", "配股股數", "分割前股數", "分割後股數"])
        case .reconciliation: (title: "對帳勾選", header: ["帳戶", "日期", "名稱", "金額", "幣別"])
        }
    }

    func section(_ title: String, _ header: [String], _ rows: [[Cell]]) -> String {
        ([[.text(title)], header.map(Cell.text)] + rows)
            .map { $0.map(\.encoded).joined(separator: ",") + "\r\n" }
            .joined()
    }

    /// 打勾的那一筆已經不在（或改到別的帳戶）的不列出。
    func tickRows() -> [UUID: [Cell]] {
        var rows: [UUID: [Cell]] = [:]
        let everything = Day(1, 1, 1)...Day(9999, 12, 31)
        for account in ledger.accounts {
            for entry in ledger.reconciliation(of: account.id, over: everything, calendar: calendar).entries where entry.isReconciled {
                rows[ReconciliationMark(entryID: entry.id, accountID: account.id).id] =
                    [.text(account.name), time(entry.date), .text(entry.title), number(entry.amount), .text(account.currency)]
            }
        }
        return rows
    }

    func row(_ record: Record) -> [Cell] {
        [time(record.date)] + content(record) + [.text(record.scheduleID == nil ? "" : "是")] + currency(record)
    }

    func row(_ account: Account) -> [Cell] {
        [.text(account.name), .text(account.kind.title), number(account.initialBalance), number(account.statementDay), number(account.dueDay),
         .text(account.currency), number(account.openingRate),
         .text(text(account.openingRateDate.map { Day($0, calendar: calendar) }))]
    }

    func row(_ category: Category) -> [Cell] {
        [.text(category.kind.csvTitle), .text(category.name), .text(category.subcategories.joined(separator: "、")),
         .text(category.symbol), .text(String(format: "#%06X", category.color))]
    }

    func row(_ project: Project) -> [Cell] {
        [.text(project.name), number(project.monthlyBudget)]
    }

    func row(_ template: Template) -> [Cell] {
        [.text(template.title)] + content(template.record) + currency(template.record)
    }

    func row(_ schedule: Schedule) -> [Cell] {
        let frequency = switch schedule.frequency {
        case .daily: "每天"
        case .weekly: "每週"
        case .monthly: "每月"
        case .yearly: "每年"
        }
        let pauses = schedule.pauses.map { "\(text($0.from))~\(text($0.to))" }.joined(separator: "、")
        return content(schedule.record) + [
            .text(frequency), number(schedule.interval), .text(text(schedule.start)), .text(text(schedule.end)),
            .text(pauses), .text(text(schedule.settledThrough)),
            number(schedule.installment?.periods), number(schedule.installment?.fee),
            .text(text(schedule.installment?.settlement?.day)), number(schedule.installment?.settlement?.amount),
        ] + currency(schedule.record)
    }

    func row(_ trade: StockTrade) -> [Cell] {
        [time(trade.date), .text(trade.side == .buy ? "買入" : "賣出")] + stock(trade.market, trade.symbol) + [
            .text(trade.name), number(trade.shares), number(trade.price), number(trade.fee), number(trade.tax), account(trade.accountID),
        ]
    }

    func row(_ action: StockAction) -> [Cell] {
        let kind: String
        var dividend = [Cell.empty, .empty, .empty], shares = Cell.empty, split = [Cell.empty, .empty]
        switch action.detail {
        case .cashDividend(let amount, let tax, let accountID):
            kind = "現金股利"
            dividend = [number(amount), number(tax), account(accountID)]
        case .stockDividend(let received):
            kind = "股票股利"
            shares = number(received)
        case .split(let from, let to):
            kind = "分割"
            split = [number(from), number(to)]
        }
        return [time(action.date), .text(kind)] + stock(action.market, action.symbol) + dividend + [shares] + split
    }

    private func stock(_ market: Market, _ symbol: String) -> [Cell] {
        let title = switch market {
        case .taiwan: "台股"
        }
        return [.text(title), .text(market.currencyCode), .text(symbol)]
    }

    /// 紀錄、範本與排程共有的欄位。
    private func content(_ record: Record) -> [Cell] {
        [
            // 代墊借還不是支出或收入，類型寫它的動作。
            .text(record.loan?.action.title ?? record.kind.csvTitle),
            number(record.amount),
            account(record.accountID),
            account(record.toAccountID),
            name(record.categoryID, in: ledger.categories, \.name),
            .text(record.subcategory ?? ""),
            name(record.projectID, in: ledger.projects, \.name),
            .text(record.name),
            .text(record.merchant),
            .text(record.note),
            .text(record.loan?.counterparty ?? ""),
        ]
    }

    /// 金額是帳戶的原幣；匯率是那筆交易當時的，台幣沒有。
    private func currency(_ record: Record) -> [Cell] {
        [.text(ledger.currency(of: record.accountID)), number(record.rate), number(record.toAmount)]
    }

    private func account(_ id: UUID?) -> Cell { name(id, in: ledger.accounts, \.name) }

    private func name<Item: Identifiable>(_ id: UUID?, in items: [Item], _ name: KeyPath<Item, String>) -> Cell where Item.ID == UUID {
        guard let id else { return .text("") }
        return .text(items.first { $0.id == id }?[keyPath: name] ?? "（已刪除）")
    }

    /// `Decimal` 與 `Int` 的字串不隨地區設定改變，小數點固定是句點。
    private func number(_ value: (some CustomStringConvertible)?) -> Cell {
        .number(value?.description ?? "")
    }

    private func text(_ day: Day?) -> String {
        day.map { String(format: "%04d-%02d-%02d", $0.year, $0.month, $0.day) } ?? ""
    }

    /// 西曆、裝置時區。系統曆法可能是民國曆等，所以只沿用時區。
    private func time(_ date: Date) -> Cell {
        let parts = Day.gregorian(calendar.timeZone).dateComponents([.year, .month, .day, .hour, .minute], from: date)
        return .text(String(format: "%04d-%02d-%02d %02d:%02d", parts.year!, parts.month!, parts.day!, parts.hour!, parts.minute!))
    }
}

private extension RecordKind {
    var csvTitle: String {
        switch self {
        case .expense: "支出"
        case .income: "收入"
        case .transfer: "轉帳"
        }
    }
}

extension Ledger {
    public static func exportFileName(on date: Date, calendar: Calendar = .current) -> String {
        let day = Day(date, calendar: calendar)
        return String(format: "Finwell-匯出-%04d-%02d-%02d.csv", day.year, day.month, day.day)
    }
}
