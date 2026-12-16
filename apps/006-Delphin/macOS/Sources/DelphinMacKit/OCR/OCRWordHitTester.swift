import CoreGraphics
import Foundation

/// Pure coordinate-mapping, word hit-testing, and context-paragraph assembly helper for local OCR overlays.
public struct OCRWordHitTester: Sendable {
    private static let trimCharacterSet: CharacterSet = {
        var set = CharacterSet.whitespacesAndNewlines
        set.formUnion(.punctuationCharacters)
        set.formUnion(.symbols)
        return set
    }()

    public init() {}

    /// Maps a Vision normalized bounding box (origin at bottom-left, 0...1) into AppKit global screen coordinates
    /// (also bottom-left origin, supporting negative origins on multi-monitor setups).
    public func screenRect(forNormalizedBox normalizedBox: CGRect, in regionRect: CGRect) -> CGRect {
        CGRect(
            x: regionRect.origin.x + normalizedBox.origin.x * regionRect.width,
            y: regionRect.origin.y + normalizedBox.origin.y * regionRect.height,
            width: normalizedBox.width * regionRect.width,
            height: normalizedBox.height * regionRect.height
        )
    }

    /// Maps a Vision normalized bounding box (origin at bottom-left, 0...1) into SwiftUI / top-left local coordinates
    /// within an overlay canvas of `overlaySize`.
    public func overlayLocalRect(forNormalizedBox normalizedBox: CGRect, in overlaySize: CGSize) -> CGRect {
        let x = normalizedBox.origin.x * overlaySize.width
        let y = (1.0 - normalizedBox.origin.y - normalizedBox.height) * overlaySize.height
        let width = normalizedBox.width * overlaySize.width
        let height = normalizedBox.height * overlaySize.height
        return CGRect(x: x, y: y, width: width, height: height)
    }

    /// Strips leading and trailing punctuation/symbols while preserving internal apostrophes and hyphens
    /// (e.g. `"well-known,"` -> `"well-known"`, `"(don't!)"` -> `"don't"`).
    public func cleanWordForLookup(_ rawText: String) -> String {
        rawText.trimmingCharacters(in: Self.trimCharacterSet)
    }

    /// Assembles the surrounding recognized text blocks into a clean single-paragraph context string.
    public func assembleContextParagraph(for word: RecognizedOCRWord, in result: OCRRecognitionResult) -> String {
        let joined = result.blocks
            .map { $0.text.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: " ")

        return joined
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { !$0.isEmpty }
            .joined(separator: " ")
    }

    /// Hit-tests `screenPoint` (AppKit screen coordinates) against recognized word bounding boxes.
    /// Prefers exact containment over `hitSlop` expansion and resolves overlaps by smallest bounding area.
    public func hitTest(
        screenPoint: CGPoint,
        in result: OCRRecognitionResult,
        hitSlop: CGFloat = 2.0
    ) -> OCRWordHit? {
        let words = result.allWords
        guard !words.isEmpty else { return nil }

        let exactMatches = words.filter { $0.screenBoundingBox.contains(screenPoint) }
        let candidates: [RecognizedOCRWord]
        if !exactMatches.isEmpty {
            candidates = exactMatches
        } else if hitSlop > 0 {
            candidates = words.filter {
                $0.screenBoundingBox.insetBy(dx: -hitSlop, dy: -hitSlop).contains(screenPoint)
            }
        } else {
            candidates = []
        }

        guard let matchedWord = candidates.min(by: { lhs, rhs in
            let lhsArea = lhs.screenBoundingBox.width * lhs.screenBoundingBox.height
            let rhsArea = rhs.screenBoundingBox.width * rhs.screenBoundingBox.height
            return lhsArea < rhsArea
        }) else {
            return nil
        }

        let cleaned = cleanWordForLookup(matchedWord.text)
        guard !cleaned.isEmpty else { return nil }

        let context = assembleContextParagraph(for: matchedWord, in: result)
        let anchor = CGPoint(
            x: matchedWord.screenBoundingBox.midX,
            y: matchedWord.screenBoundingBox.minY
        )

        return OCRWordHit(
            word: matchedWord,
            cleanedQuery: cleaned,
            contextSentence: context,
            anchorPoint: anchor
        )
    }

    /// Builds an `OCRWordHit` directly from a tapped `RecognizedOCRWord` (e.g., button tap in SwiftUI overlay).
    public func makeHit(for word: RecognizedOCRWord, in result: OCRRecognitionResult) -> OCRWordHit? {
        let cleaned = cleanWordForLookup(word.text)
        guard !cleaned.isEmpty else { return nil }

        let context = assembleContextParagraph(for: word, in: result)
        let anchor = CGPoint(
            x: word.screenBoundingBox.midX,
            y: word.screenBoundingBox.minY
        )

        return OCRWordHit(
            word: word,
            cleanedQuery: cleaned,
            contextSentence: context,
            anchorPoint: anchor
        )
    }
}
