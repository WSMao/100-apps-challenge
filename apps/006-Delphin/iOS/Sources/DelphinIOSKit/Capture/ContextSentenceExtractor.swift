import Foundation

/// Utility for cleaning captured English terms and extracting the containing sentence
/// from surrounding text (used by Share Sheet, Live Text OCR, PDF Reader, and Web Reader).
public enum ContextSentenceExtractor {
    /// Trims surrounding whitespace and non-word edge punctuation while keeping internal hyphens/apostrophes.
    public static func cleanCapturedTerm(_ raw: String) -> String? {
        let collapsed = raw
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)

        guard !collapsed.isEmpty else { return nil }

        let edgeTrimSet = CharacterSet.punctuationCharacters
            .union(.symbols)
            .union(.whitespacesAndNewlines)
            .subtracting(CharacterSet(charactersIn: "'’-"))

        let trimmed = collapsed.trimmingCharacters(in: edgeTrimSet)
            .trimmingCharacters(in: CharacterSet(charactersIn: "'’-"))

        guard !trimmed.isEmpty else { return nil }
        guard trimmed.rangeOfCharacter(from: .letters) != nil else { return nil }
        return trimmed
    }

    /// Extracts the sentence from `surroundingText` that contains `term`, or returns a trimmed
    /// snippet if no explicit sentence boundary matches.
    public static func extractContainingSentence(for term: String, in surroundingText: String?) -> String? {
        guard let surroundingText else { return nil }
        let normalized = surroundingText
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !normalized.isEmpty else { return nil }

        var sentences: [String] = []
        normalized.enumerateSubstrings(in: normalized.startIndex..<normalized.endIndex, options: .bySentences) { substring, _, _, _ in
            if let s = substring?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty {
                sentences.append(s)
            }
        }

        if let match = sentences.first(where: { $0.localizedCaseInsensitiveContains(term) }) {
            return clampSentence(match)
        }

        return clampSentence(normalized)
    }

    /// Extracts the word and containing sentence around `characterIndex` in a plain text block.
    public static func extractWordAndSentence(at characterIndex: Int, in text: String) -> (word: String, sentence: String)? {
        let nsText = text as NSString
        guard characterIndex >= 0, characterIndex < nsText.length else { return nil }

        let wordChars = CharacterSet.letters.union(CharacterSet(charactersIn: "'-’"))
        var start = characterIndex
        var end = characterIndex

        // If tapped on whitespace/punctuation, don't guess randomly
        guard let scalarAtTap = UnicodeScalar(nsText.character(at: characterIndex)),
              wordChars.contains(scalarAtTap) else {
            return nil
        }

        while start > 0,
              let prev = UnicodeScalar(nsText.character(at: start - 1)),
              wordChars.contains(prev) {
            start -= 1
        }
        while end < nsText.length,
              let next = UnicodeScalar(nsText.character(at: end)),
              wordChars.contains(next) {
            end += 1
        }

        let rawWord = nsText.substring(with: NSRange(location: start, length: end - start))
        guard let word = cleanCapturedTerm(rawWord) else { return nil }

        let sentence = extractContainingSentence(for: word, in: text) ?? word
        return (word: word, sentence: sentence)
    }

    private static func clampSentence(_ sentence: String, maxLength: Int = 280) -> String {
        guard sentence.count > maxLength else { return sentence }
        let idx = sentence.index(sentence.startIndex, offsetBy: maxLength)
        return String(sentence[..<idx]).trimmingCharacters(in: .whitespacesAndNewlines) + "…"
    }
}
