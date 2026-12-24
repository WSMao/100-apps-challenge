import Foundation

public struct Totals: Equatable, Sendable {
    public var expense: Decimal = 0
    public var income: Decimal = 0
    public var net: Decimal { income - expense }
    public init() {}
}

public struct CategorySlice: Equatable, Sendable {
    public let categoryID: UUID?
    public let total: Decimal
    public let share: Double
}

public struct Ledger: Codable, Equatable, Sendable {
    public var accounts: [Account]
    public var categories: [Category]
    public var projects: [Project]
    public var templates: [Template]
    public var records: [Record]
    public var trades: [StockTrade]
    public var stockActions: [StockAction]
    public var schedules: [Schedule]

    public init(accounts: [Account] = [], categories: [Category] = [], projects: [Project] = [], templates: [Template] = [], records: [Record] = [], trades: [StockTrade] = [], stockActions: [StockAction] = [], schedules: [Schedule] = []) {
        self.accounts = accounts
        self.categories = categories
        self.projects = projects
        self.templates = templates
        self.records = records
        self.trades = trades
        self.stockActions = stockActions
        self.schedules = schedules
    }

    /// 第 1 版存檔沒有後來加入的集合。
    public init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        accounts = try box.decode([Account].self, forKey: .accounts)
        categories = try box.decode([Category].self, forKey: .categories)
        projects = try box.decode([Project].self, forKey: .projects)
        templates = try box.decode([Template].self, forKey: .templates)
        records = try box.decode([Record].self, forKey: .records)
        trades = try box.decodeIfPresent([StockTrade].self, forKey: .trades) ?? []
        stockActions = try box.decodeIfPresent([StockAction].self, forKey: .stockActions) ?? []
        schedules = try box.decodeIfPresent([Schedule].self, forKey: .schedules) ?? []
    }

    public func balance(of accountID: UUID) -> Decimal {
        var balance = accounts.first { $0.id == accountID }?.initialBalance ?? 0
        for record in records {
            if record.accountID == accountID {
                balance += record.kind == .income ? record.amount : -record.amount
            }
            if record.kind == .transfer && record.toAccountID == accountID {
                balance += record.amount
            }
        }
        for trade in trades where trade.accountID == accountID {
            balance += trade.cashFlow
        }
        for action in stockActions where action.accountID == accountID {
            balance += action.cashFlow
        }
        return balance
    }

    /// 帳戶餘額、持股、應收減應付。還沒有行情，持股以成本計。
    public var netWorth: Decimal {
        accounts.reduce(0) { $0 + balance(of: $1.id) } + holdings().reduce(0) { $0 + $1.cost }
            + outstandingLoans().reduce(0) { $0 + $1.receivable - $1.payable }
    }

    public func records(onDayOf date: Date, calendar: Calendar = .current) -> [Record] {
        records.filter { calendar.isDate($0.date, inSameDayAs: date) }.sorted { $0.date > $1.date }
    }

    public func records(inMonthOf date: Date, calendar: Calendar = .current) -> [Record] {
        records.filter { calendar.isDate($0.date, equalTo: date, toGranularity: .month) }
    }

    public static func totals(of records: [Record]) -> Totals {
        records.reduce(into: Totals()) { totals, record in
            guard record.loan == nil else { return }
            switch record.kind {
            case .expense: totals.expense += record.amount
            case .income: totals.income += record.amount
            case .transfer: break
            }
        }
    }

    public func totals(inMonthOf date: Date, calendar: Calendar = .current) -> Totals {
        Self.totals(of: records(inMonthOf: date, calendar: calendar))
    }

    public func breakdown(_ kind: RecordKind, inMonthOf date: Date, calendar: Calendar = .current) -> [CategorySlice] {
        let matching = records(inMonthOf: date, calendar: calendar).filter { $0.kind == kind && $0.loan == nil }
        let sum = matching.reduce(Decimal(0)) { $0 + $1.amount }
        guard sum != 0 else { return [] }
        return Dictionary(grouping: matching, by: \.categoryID)
            .map { id, group in
                let total = group.reduce(Decimal(0)) { $0 + $1.amount }
                return CategorySlice(categoryID: id, total: total, share: NSDecimalNumber(decimal: total / sum).doubleValue)
            }
            .sorted { ($0.total, $1.categoryID?.uuidString ?? "") > ($1.total, $0.categoryID?.uuidString ?? "") }
    }

    public func spending(on accountID: UUID, in cycle: BillingCycle, calendar: Calendar = .current) -> Decimal {
        let end = calendar.date(byAdding: .day, value: 1, to: cycle.statementDate)!
        return records
            .filter { $0.kind == .expense && $0.accountID == accountID && $0.date >= cycle.start && $0.date < end }
            .reduce(0) { $0 + $1.amount }
    }

    public func spending(inProject projectID: UUID, monthOf date: Date, calendar: Calendar = .current) -> Decimal {
        Self.totals(of: records(inMonthOf: date, calendar: calendar).filter { $0.projectID == projectID }).expense
    }

    /// 最近用過的金額（新到舊、不重複），供鍵盤上方快速帶入。
    public func recentAmounts(_ kind: RecordKind, limit: Int) -> [Decimal] {
        var seen = Set<Decimal>()
        let newest = records.filter { $0.kind == kind }.sorted { $0.date > $1.date }
        return Array(newest.map(\.amount).filter { seen.insert($0).inserted }.prefix(limit))
    }

    /// 專案今日剩餘預算：月預算扣掉今天以前的花費，平均分給含今天在內的剩餘天數，再扣今天已花的。
    public func allowance(for project: Project, on date: Date, calendar: Calendar = .current) -> Decimal? {
        guard let budget = project.monthlyBudget else { return nil }
        let today = calendar.startOfDay(for: date)
        let tomorrow = calendar.date(byAdding: .day, value: 1, to: today)!
        let spent = records(inMonthOf: date, calendar: calendar).filter { $0.projectID == project.id }
        let before = Self.totals(of: spent.filter { $0.date < today }).expense
        let todaySpent = Self.totals(of: spent.filter { $0.date >= today && $0.date < tomorrow }).expense
        let length = calendar.range(of: .day, in: .month, for: date)!.count
        let daysLeft = length - calendar.component(.day, from: date) + 1
        var daily = (budget - before) / Decimal(daysLeft)
        var rounded = Decimal()
        NSDecimalRound(&rounded, &daily, 0, .down)
        return rounded - todaySpent
    }

    public mutating func save(_ record: Record) {
        if let index = records.firstIndex(where: { $0.id == record.id }) {
            records[index] = record
        } else {
            records.append(record)
        }
    }

    public mutating func removeRecord(_ id: UUID) {
        records.removeAll { $0.id == id }
    }

    /// 仍有紀錄、股票買賣、現金股利或排程使用的帳戶不可刪除。
    @discardableResult
    public mutating func removeAccount(_ id: UUID) -> Bool {
        guard !records.contains(where: { $0.accountID == id || $0.toAccountID == id }),
              !trades.contains(where: { $0.accountID == id }),
              !stockActions.contains(where: { $0.accountID == id }),
              !schedules.contains(where: { $0.record.accountID == id }) else { return false }
        accounts.removeAll { $0.id == id }
        templates.removeAll { $0.record.accountID == id || $0.record.toAccountID == id }
        return true
    }
}
