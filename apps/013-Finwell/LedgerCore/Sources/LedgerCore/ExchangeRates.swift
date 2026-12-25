import Foundation

/// 某一天 1 單位外幣等於多少台幣。
public struct ExchangeRate: Codable, Hashable, Sendable {
    public var currency: String
    public var rate: Decimal
    public var date: Date

    public init(currency: String, rate: Decimal, date: Date) {
        self.currency = currency
        self.rate = rate
        self.date = date
    }
}

/// 淨資產，以及換算的依據。
public struct NetWorth: Equatable, Sendable {
    public var total: Decimal
    /// 用到的匯率，依幣別代碼排序。
    public var rates: [ExchangeRate]
    /// 有金額但沒有任何匯率、沒算進 `total` 的幣別。
    public var missing: [String]

    public init(total: Decimal, rates: [ExchangeRate], missing: [String]) {
        self.total = total
        self.rates = rates
        self.missing = missing
    }
}

extension Ledger {
    /// 最新的已知匯率：手動更新的 `quotes`、各筆交易當時的匯率、帳戶的開戶匯率，取日期最新的。
    /// 指定 `day` 時取那天（含）以前最新的；那天以前沒有就取之後最早的。
    public func latestRate(of currency: String, quotes: [ExchangeRate] = [], on day: Date? = nil,
                           calendar: Calendar = .current) -> ExchangeRate? {
        // 同一時間以手動更新的為準，所以排在最後。
        var known = accounts.compactMap { account -> ExchangeRate? in
            guard account.currency == currency, let rate = account.openingRate else { return nil }
            return ExchangeRate(currency: currency, rate: rate, date: account.openingRateDate ?? .distantPast)
        }
        for record in records {
            if record.currency == currency, let rate = record.rate {
                known.append(.init(currency: currency, rate: rate, date: record.rateDate ?? record.date))
            }
            // 轉入外幣帳戶時，成交匯率要用兩邊金額回推。
            if record.kind == .transfer, let received = record.toAmount, received > 0,
               self.currency(of: record.toAccountID) == currency, let paid = record.homeAmount {
                let observed = [record.rateDate, record.receiptRateDate].compactMap { $0 }.min()
                known.append(.init(currency: currency, rate: paid / received, date: observed ?? record.date))
            }
        }
        known += quotes.filter { $0.currency == currency }
        let newestLast = known.enumerated().sorted { ($0.element.date, $0.offset) < ($1.element.date, $1.offset) }.map(\.element)
        guard let day else { return newestLast.last }
        let end = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: day))!
        return newestLast.last { $0.date < end } ?? newestLast.first
    }

    /// 手上股票的總成本（台幣）。
    public var holdingsCost: Decimal { holdings().reduce(0) { $0 + $1.cost } }

    /// 帳戶餘額、持股、應收減應付，外幣用最新匯率換成台幣。還沒有行情，持股以成本計。
    public func netWorthSummary(quotes: [ExchangeRate] = []) -> NetWorth {
        var amounts: [String: Decimal] = [:]
        for account in accounts { amounts[account.currency, default: 0] += balance(of: account.id) }
        // 持股的買賣只能用台幣帳戶，成本就是台幣。
        amounts[Self.homeCurrency, default: 0] += holdingsCost
        for loan in outstandingLoans() { amounts[loan.currency, default: 0] += loan.receivable - loan.payable }
        return converted(amounts, quotes: quotes)
    }

    /// 各幣別金額換算成台幣的合計。
    func converted(_ amounts: [String: Decimal], quotes: [ExchangeRate]) -> NetWorth {
        var result = NetWorth(total: amounts[Self.homeCurrency] ?? 0, rates: [], missing: [])
        for (currency, amount) in amounts.sorted(by: { $0.key < $1.key }) where currency != Self.homeCurrency && amount != 0 {
            guard let latest = latestRate(of: currency, quotes: quotes) else {
                result.missing.append(currency)
                continue
            }
            result.total += amount * latest.rate
            result.rates.append(latest)
        }
        return result
    }
}

/// 匯率來源。
public protocol ExchangeRateProvider: Sendable {
    func rate(for currency: String) async throws -> ExchangeRate
}

/// Frankfurter 的公開匯率（各國央行資料），免金鑰。
/// 台灣銀行牌告的下載網址擋自動程式，所以沒有用它。
public struct FrankfurterRates: ExchangeRateProvider {
    public typealias Fetch = @Sendable (URL) async throws -> (data: Data, status: Int)

    private let fetch: Fetch

    public init(fetch: @escaping Fetch = { url in
        let (data, response) = try await URLSession.shared.data(for: URLRequest(url: url, timeoutInterval: 15))
        return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }) {
        self.fetch = fetch
    }

    private struct Unavailable: Error {}

    private struct Reply: Decodable {
        let date: String
        let rate: Decimal
    }

    public func rate(for currency: String) async throws -> ExchangeRate {
        let url = URL(string: "https://api.frankfurter.dev/v2/rate/\(currency)/\(Ledger.homeCurrency)")!
        let (data, status) = try await fetch(url)
        guard status == 200 else { throw Unavailable() }
        let reply = try JSONDecoder().decode(Reply.self, from: data)
        let parts = reply.date.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, reply.rate > 0,
              let date = Calendar(identifier: .gregorian)
                .date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
        else { throw Unavailable() }
        return ExchangeRate(currency: currency, rate: reply.rate, date: date)
    }
}

/// 手動更新或抓到的最新匯率。本機快取，不進帳本、不同步。
public struct RateCache: Sendable {
    public let url: URL

    public init(url: URL) { self.url = url }

    /// 沒有檔案或讀不懂時是空的；帳本裡各筆交易的匯率仍在。
    public func load() -> [ExchangeRate] {
        (try? JSONDecoder().decode([ExchangeRate].self, from: Data(contentsOf: url))) ?? []
    }

    public func save(_ quotes: [ExchangeRate]) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(quotes).write(to: url, options: .atomic)
    }

    /// 換掉同幣別的匯率，依幣別代碼排序。
    public static func replacing(_ quote: ExchangeRate, in quotes: [ExchangeRate]) -> [ExchangeRate] {
        (quotes.filter { $0.currency != quote.currency } + [quote]).sorted { $0.currency < $1.currency }
    }

    /// 抓不到的幣別沿用最後一次的匯率（日期不變），並列在 `failed`。
    /// 抓到的匯率比手上的舊（例如今天手動改過），保留手上的。
    public static func refresh(_ quotes: [ExchangeRate], currencies: [String],
                               from provider: some ExchangeRateProvider) async -> (quotes: [ExchangeRate], failed: [String]) {
        var quotes = quotes, failed: [String] = []
        for currency in currencies {
            do {
                let fetched = try await provider.rate(for: currency)
                if !quotes.contains(where: { $0.currency == currency && $0.date > fetched.date }) {
                    quotes = replacing(fetched, in: quotes)
                }
            } catch {
                failed.append(currency)
            }
        }
        return (quotes, failed)
    }
}
