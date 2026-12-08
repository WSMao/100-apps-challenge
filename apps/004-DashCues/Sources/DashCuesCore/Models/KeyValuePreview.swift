import Foundation

/// Collapsed-row preview text for Key-Value cells.
enum KeyValuePreview {
    /// Joins all lines with single spaces so the cell's own width-based
    /// truncation decides where the trailing "…" goes.
    static func singleLine(_ text: String) -> String {
        text.split(whereSeparator: \.isNewline)
            .joined(separator: " ")
    }
}
