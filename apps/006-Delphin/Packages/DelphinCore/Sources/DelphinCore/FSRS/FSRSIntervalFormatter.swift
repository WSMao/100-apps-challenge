import Foundation

/// Shared FSRS review interval formatter used identically on macOS and iOS rating buttons.
public enum FSRSIntervalFormatter {
    /// Formats a scheduled interval in days into a compact human-readable string
    /// (e.g., `"10m"`, `"4d"`, `"1.5mo"`, `"1.0y"`).
    public static func format(days: Double) -> String {
        if days < 1.0 {
            let minutes = max(1, Int((days * 1440.0).rounded()))
            return "\(minutes)m"
        }
        let roundedDays = Int(days.rounded())
        if roundedDays < 30 {
            return "\(roundedDays)d"
        }
        let months = Double(roundedDays) / 30.0
        if months < 12 {
            return String(format: "%.1fmo", months)
        }
        let years = Double(roundedDays) / 365.0
        return String(format: "%.1fy", years)
    }
}
