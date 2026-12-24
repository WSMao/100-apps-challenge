import Foundation

public enum RecordKind: String, Codable, CaseIterable, Sendable {
    case expense, income, transfer
}

public struct Record: Codable, Identifiable, Hashable, Sendable {
    public var id = UUID()
    public var kind: RecordKind
    public var amount: Decimal
    public var date: Date
    public var accountID: UUID
    public var toAccountID: UUID?
    public var categoryID: UUID?
    public var subcategory: String?
    public var projectID: UUID?
    public var name = ""
    public var merchant = ""
    public var note = ""
    /// 排程自動入帳的紀錄才有：來自哪個排程的哪一期。
    public var scheduleID: UUID?
    public var period: String?
    /// 代墊、借入、收回、償還才有。`kind` 依 `loan.action.kind`。
    public var loan: Loan?
    /// `amount` 的原幣別；nil 是本位幣。
    public var currency: String?
    /// 這筆交易當時的匯率：1 單位原幣等於多少台幣。本位幣沒有。
    public var rate: Decimal?
    /// `rate` 是沿用以前的匯率時，它實際看到或輸入的日期；nil 就是這筆交易當天。
    public var rateDate: Date?
    /// `toAmount` 是照以前的匯率估的時候，那個匯率的日期；nil 就是這筆交易當天。
    public var receiptRateDate: Date?
    /// 跨幣別轉帳時，轉入帳戶實際收到的金額（轉入帳戶的幣別）。
    public var toAmount: Decimal?

    public init(kind: RecordKind, amount: Decimal, date: Date, accountID: UUID, toAccountID: UUID? = nil, categoryID: UUID? = nil) {
        self.kind = kind
        self.amount = amount
        self.date = date
        self.accountID = accountID
        self.toAccountID = toAccountID
        self.categoryID = categoryID
    }
}

public enum AccountKind: String, Codable, CaseIterable, Sendable {
    case cash, bank, eWallet, creditCard

    public var title: String {
        switch self {
        case .cash: "現金"
        case .bank: "銀行"
        case .eWallet: "電子支付"
        case .creditCard: "信用卡"
        }
    }
}

public struct Account: Codable, Identifiable, Hashable, Sendable {
    public var id = UUID()
    public var name: String
    public var kind: AccountKind
    public var initialBalance: Decimal
    /// 信用卡結帳日與繳款日（每月幾號）。
    public var statementDay: Int?
    public var dueDay: Int?
    /// 外幣帳戶的幣別代碼；nil 是本位幣，既有帳戶都是。
    public var currencyCode: String?
    /// 外幣帳戶開戶時填的匯率與日期，初始餘額換算用；之後有更新的匯率就用更新的。
    public var openingRate: Decimal?
    public var openingRateDate: Date?

    public var currency: String { currencyCode ?? Ledger.homeCurrency }

    public init(name: String, kind: AccountKind, initialBalance: Decimal = 0, statementDay: Int? = nil, dueDay: Int? = nil,
                currencyCode: String? = nil, openingRate: Decimal? = nil, openingRateDate: Date? = nil) {
        if currencyCode != Ledger.homeCurrency {
            self.currencyCode = currencyCode
            self.openingRate = openingRate
            self.openingRateDate = openingRateDate
        }
        self.name = name
        self.kind = kind
        self.initialBalance = initialBalance
        self.statementDay = statementDay
        self.dueDay = dueDay
    }
}

public struct Category: Codable, Identifiable, Hashable, Sendable {
    public var id = UUID()
    public var kind: RecordKind
    public var name: String
    /// SF Symbol 名稱。
    public var symbol: String
    /// 0xRRGGBB。
    public var color: Int
    public var subcategories: [String]

    public init(kind: RecordKind, name: String, symbol: String, color: Int, subcategories: [String] = []) {
        self.kind = kind
        self.name = name
        self.symbol = symbol
        self.color = color
        self.subcategories = subcategories
    }
}

public struct Project: Codable, Identifiable, Hashable, Sendable {
    public var id = UUID()
    public var name: String
    public var monthlyBudget: Decimal?

    public init(name: String, monthlyBudget: Decimal? = nil) {
        self.name = name
        self.monthlyBudget = monthlyBudget
    }
}

/// 快速記帳範本。
public struct Template: Codable, Identifiable, Hashable, Sendable {
    public var id = UUID()
    public var title: String
    public var record: Record

    public init(title: String, record: Record) {
        self.title = title
        self.record = record
    }
}
