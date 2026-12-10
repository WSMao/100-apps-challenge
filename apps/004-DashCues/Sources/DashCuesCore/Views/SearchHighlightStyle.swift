import SwiftUI

extension SearchHighlight {
    /// `text` with every case-insensitive occurrence of any term marked.
    static func attributed(_ text: String, terms: [String]) -> AttributedString {
        var result = AttributedString(text)
        for term in normalized(terms) {
            var searchStart = result.startIndex
            while searchStart < result.endIndex,
                  let range = result[searchStart...].range(of: term, options: .caseInsensitive) {
                result[range].backgroundColor = Color.yellow.opacity(0.45)
                searchStart = range.upperBound
            }
        }
        return result
    }
}
