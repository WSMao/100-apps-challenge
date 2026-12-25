import XCTest
import LedgerCore

final class FrankfurterTests: XCTestCase {
    private let calendar = Calendar.current

    private func day(_ day: Int) -> Date {
        calendar.date(from: DateComponents(year: 2026, month: 12, day: day))!
    }

    func testItAsksForOneCurrencyInTaiwanDollarsAndReadsTheDate() async throws {
        let rates = FrankfurterRates { url in
            XCTAssertEqual(url.absoluteString, "https://api.frankfurter.dev/v2/rate/USD/TWD")
            return (Data(#"{"date":"2026-12-24","base":"USD","quote":"TWD","rate":33.073}"#.utf8), 200)
        }
        let quote = try await rates.rate(for: "USD")
        XCTAssertEqual(quote, ExchangeRate(currency: "USD", rate: Decimal(string: "33.073")!, date: day(24)))
    }

    func testAnErrorResponseIsNotARate() async {
        let rates = FrankfurterRates { _ in (Data(#"{"status":422,"message":"invalid currency: XXX"}"#.utf8), 422) }
        do {
            _ = try await rates.rate(for: "XXX")
            XCTFail("應該失敗")
        } catch {}
    }

    private struct Fixed: ExchangeRateProvider {
        let quote: ExchangeRate
        func rate(for currency: String) async throws -> ExchangeRate { quote }
    }

    func testAFetchedRateDoesNotOverwriteANewerOneTypedByHand() async {
        let typed = ExchangeRate(currency: "USD", rate: 32, date: day(25))
        let older = ExchangeRate(currency: "USD", rate: 33, date: day(24))
        let kept = await RateCache.refresh([typed], currencies: ["USD"], from: Fixed(quote: older))
        XCTAssertEqual(kept.quotes, [typed])
        XCTAssertEqual(kept.failed, [])

        let newer = ExchangeRate(currency: "USD", rate: 34, date: day(26))
        let replaced = await RateCache.refresh([typed], currencies: ["USD"], from: Fixed(quote: newer))
        XCTAssertEqual(replaced.quotes, [newer])
    }
}
