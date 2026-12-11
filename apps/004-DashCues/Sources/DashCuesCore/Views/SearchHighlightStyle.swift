import SwiftUI

extension SearchHighlight {
    /// `text` with every case-insensitive occurrence of any term marked.
    static func attributed(_ text: String, terms: [String], hit: (background: Color, text: Color)? = nil) -> AttributedString {
        var result = AttributedString(text)
        for term in normalized(terms) {
            var searchStart = result.startIndex
            while searchStart < result.endIndex,
                  let range = result[searchStart...].range(of: term, options: .caseInsensitive) {
                result[range].backgroundColor = hit?.background ?? Color.yellow.opacity(0.45)
                if let hit { result[range].foregroundColor = hit.text }
                searchStart = range.upperBound
            }
        }
        return result
    }
}
