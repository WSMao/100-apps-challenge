import Testing
@testable import DelphinCore

@Suite("FSRSIntervalFormatter")
struct FSRSIntervalFormatterTests {

    @Test("Formats sub-day, day, month, and year intervals consistently across macOS and iOS")
    func formatsIntervalsAcrossRanges() {
        #expect(FSRSIntervalFormatter.format(days: 0.0) == "1m")
        #expect(FSRSIntervalFormatter.format(days: 10.0 / 1440.0) == "10m")
        #expect(FSRSIntervalFormatter.format(days: 1.0) == "1d")
        #expect(FSRSIntervalFormatter.format(days: 14.4) == "14d")
        #expect(FSRSIntervalFormatter.format(days: 30.0) == "1.0mo")
        #expect(FSRSIntervalFormatter.format(days: 45.0) == "1.5mo")
        #expect(FSRSIntervalFormatter.format(days: 365.0) == "1.0y")
        #expect(FSRSIntervalFormatter.format(days: 548.0) == "1.5y")
    }
}
