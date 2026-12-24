import Foundation
import Testing
@testable import DelphinMacKit

@Suite("SentenceContextExtractor")
struct SentenceContextExtractorTests {

    @Test("Extracts hovered English word and containing sentence at character offset")
    func extractsWordAndSentenceAtOffset() {
        let paragraph = "Dolphins communicate with clicks. They are remarkably intelligent marine mammals! Humans study them closely."
        // Offset inside "remarkably"
        let nsParagraph = paragraph as NSString
        let targetRange = nsParagraph.range(of: "remarkably")
        let hoverOffset = targetRange.location + 3

        let extraction = SentenceContextExtractor.extractWordAndSentence(
            from: paragraph,
            atUTF16Offset: hoverOffset
        )

        #expect(extraction?.word == "remarkably")
        #expect(extraction?.sentence == "They are remarkably intelligent marine mammals!")
    }

    @Test("Supports hyphenated words and contractions when hovering")
    func supportsHyphenatedAndContractionWords() {
        let text = "It's a well-known fact about oceanic life."
        let nsText = text as NSString
        let offset = nsText.range(of: "well-known").location + 2

        let extraction = SentenceContextExtractor.extractWordAndSentence(
            from: text,
            atUTF16Offset: offset
        )

        #expect(extraction?.word == "well-known")
        #expect(extraction?.sentence == "It's a well-known fact about oceanic life.")
    }

    @Test("Returns nil when hovering over whitespace, punctuation, or non-English tokens")
    func ignoresWhitespacePunctuationAndNonEnglish() {
        let text = "Hello,   12345 世界!"
        #expect(SentenceContextExtractor.extractWordAndSentence(from: text, atUTF16Offset: 7) == nil)
        #expect(SentenceContextExtractor.extractWordAndSentence(from: text, atUTF16Offset: 10) == nil)
        #expect(SentenceContextExtractor.extractWordAndSentence(from: text, atUTF16Offset: 16) == nil)
        #expect(SentenceContextExtractor.extractWordAndSentence(from: text, atUTF16Offset: 999) == nil)
    }

    @Test("Extracts containing sentence for a selected range spanning a multi-word phrase")
    func extractsContainingSentenceForSelectedRange() {
        let document = """
        First line introduces the topic.
        In the second paragraph, the researcher took a deep breath before diving into the data. Then she smiled.
        """
        let nsDoc = document as NSString
        let phraseRange = nsDoc.range(of: "took a deep breath")

        let sentence = SentenceContextExtractor.extractSentence(
            from: document,
            aroundUTF16Range: phraseRange
        )

        #expect(sentence == "In the second paragraph, the researcher took a deep breath before diving into the data.")
    }
}
