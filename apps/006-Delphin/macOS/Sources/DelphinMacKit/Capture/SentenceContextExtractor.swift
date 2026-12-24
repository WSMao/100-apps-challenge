import Foundation

/// Result of extracting a hovered word and its surrounding sentence context.
public struct WordContextExtraction: Equatable, Sendable {
    public let word: String
    public let sentence: String

    public init(word: String, sentence: String) {
        self.word = word
        self.sentence = sentence
    }
}

/// Pure helper that extracts hovered English words and containing sentences from raw Accessibility text.
public enum SentenceContextExtractor {
    private static let sentenceTerminators: Set<Character> = [".", "!", "?", "\n", "\r"]

    /// Extracts the English word at `utf16Offset` along with its containing sentence.
    /// Returns `nil` when the offset is out of bounds or not inside an English word.
    public static func extractWordAndSentence(
        from text: String,
        atUTF16Offset utf16Offset: Int
    ) -> WordContextExtraction? {
        let utf16 = text.utf16
        guard utf16Offset >= 0, utf16Offset < utf16.count else { return nil }

        let targetUTF16Index = utf16.index(utf16.startIndex, offsetBy: utf16Offset)
        guard let targetIndex = targetUTF16Index.samePosition(in: text)
            ?? text.index(before: text.index(after: targetUTF16Index)) as String.Index? else {
            return nil
        }

        guard isWordCharacter(text[targetIndex]) else { return nil }

        var wordStart = targetIndex
        while wordStart > text.startIndex {
            let previous = text.index(before: wordStart)
            if isWordCharacter(text[previous]) {
                wordStart = previous
            } else {
                break
            }
        }

        var wordEnd = text.index(after: targetIndex)
        while wordEnd < text.endIndex, isWordCharacter(text[wordEnd]) {
            wordEnd = text.index(after: wordEnd)
        }

        // Trim leading/trailing hyphens or apostrophes so "--word'" becomes "word".
        while wordStart < wordEnd, !isASCIILetter(text[wordStart]) {
            wordStart = text.index(after: wordStart)
        }
        while wordEnd > wordStart {
            let beforeEnd = text.index(before: wordEnd)
            if !isASCIILetter(text[beforeEnd]) {
                wordEnd = beforeEnd
            } else {
                break
            }
        }

        guard wordStart < wordEnd else { return nil }
        let rawWord = String(text[wordStart..<wordEnd])
        guard rawWord.contains(where: isASCIILetter) else { return nil }

        let nsRange = NSRange(wordStart..<wordEnd, in: text)
        let sentence = extractSentence(from: text, aroundUTF16Range: nsRange) ?? rawWord
        return WordContextExtraction(word: rawWord, sentence: sentence)
    }

    /// Extracts the containing sentence surrounding `utf16Range` within `text`.
    public static func extractSentence(
        from text: String,
        aroundUTF16Range utf16Range: NSRange
    ) -> String? {
        guard !text.isEmpty,
              utf16Range.location != NSNotFound,
              let range = Range(utf16Range, in: text) else {
            return nil
        }

        var sentenceStart = range.lowerBound
        while sentenceStart > text.startIndex {
            let previous = text.index(before: sentenceStart)
            if sentenceTerminators.contains(text[previous]) {
                break
            }
            sentenceStart = previous
        }

        var sentenceEnd = range.upperBound
        while sentenceEnd < text.endIndex {
            let ch = text[sentenceEnd]
            if ch == "\n" || ch == "\r" {
                break
            }
            sentenceEnd = text.index(after: sentenceEnd)
            if ch == "." || ch == "!" || ch == "?" {
                break
            }
        }

        let trimmed = normalizeWhitespace(String(text[sentenceStart..<sentenceEnd]))
        return trimmed.isEmpty ? nil : trimmed
    }

    /// Normalizes captured text by trimming and collapsing whitespace/newlines into single spaces.
    public static func normalizeWhitespace(_ text: String) -> String {
        text
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { !$0.isEmpty }
            .joined(separator: " ")
    }

    private static func isASCIILetter(_ character: Character) -> Bool {
        guard let scalar = character.unicodeScalars.first, character.unicodeScalars.count == 1 else {
            return false
        }
        return (scalar.value >= 65 && scalar.value <= 90) || (scalar.value >= 97 && scalar.value <= 122)
    }

    private static func isWordCharacter(_ character: Character) -> Bool {
        isASCIILetter(character) || character == "-" || character == "'" || character == "’"
    }
}
