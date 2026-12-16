import CoreGraphics
import Foundation
import Testing
@testable import DelphinMacKit

@Suite("OCRWordHitTester")
struct OCRWordHitTesterTests {

    private let hitTester = OCRWordHitTester()

    @Test("Maps Vision normalized bottom-left bounding box to AppKit screen coordinates including multi-monitor negative origins")
    func mapsNormalizedBoxToScreenCoordinates() {
        // Secondary monitor located to the left of primary display (negative X origin)
        let regionRect = CGRect(x: -1200, y: 200, width: 400, height: 100)
        // Vision bottom-left normalized box: x=0.25, y=0.50, w=0.20, h=0.30
        let normalized = CGRect(x: 0.25, y: 0.50, width: 0.20, height: 0.30)

        let screenRect = hitTester.screenRect(forNormalizedBox: normalized, in: regionRect)

        #expect(abs(screenRect.origin.x - (-1100)) < 0.001)
        #expect(abs(screenRect.origin.y - 250) < 0.001)
        #expect(abs(screenRect.width - 80) < 0.001)
        #expect(abs(screenRect.height - 30) < 0.001)
    }

    @Test("Maps Vision normalized bottom-left bounding box to top-left overlay local coordinates")
    func mapsNormalizedBoxToOverlayLocalCoordinates() {
        let overlaySize = CGSize(width: 400, height: 100)
        let normalized = CGRect(x: 0.10, y: 0.70, width: 0.25, height: 0.20)

        let localRect = hitTester.overlayLocalRect(forNormalizedBox: normalized, in: overlaySize)

        // Top-left Y = (1 - 0.70 - 0.20) * 100 = 10
        #expect(abs(localRect.origin.x - 40) < 0.001)
        #expect(abs(localRect.origin.y - 10) < 0.001)
        #expect(abs(localRect.width - 100) < 0.001)
        #expect(abs(localRect.height - 20) < 0.001)
    }

    @Test("Hit-tests clicked screen point to the exact word, cleans punctuation, and assembles surrounding paragraph context")
    func hitTestsWordAndAssemblesContextParagraph() {
        let regionRect = CGRect(x: 100, y: 300, width: 400, height: 120)

        let word1 = RecognizedOCRWord(
            text: "Dolphins",
            normalizedBoundingBox: CGRect(x: 0.05, y: 0.60, width: 0.20, height: 0.25),
            screenBoundingBox: hitTester.screenRect(
                forNormalizedBox: CGRect(x: 0.05, y: 0.60, width: 0.20, height: 0.25),
                in: regionRect
            ),
            blockIndex: 0
        )
        let word2 = RecognizedOCRWord(
            text: "\"navigate\"",
            normalizedBoundingBox: CGRect(x: 0.30, y: 0.60, width: 0.25, height: 0.25),
            screenBoundingBox: hitTester.screenRect(
                forNormalizedBox: CGRect(x: 0.30, y: 0.60, width: 0.25, height: 0.25),
                in: regionRect
            ),
            blockIndex: 0
        )
        let word3 = RecognizedOCRWord(
            text: "oceans.",
            normalizedBoundingBox: CGRect(x: 0.05, y: 0.20, width: 0.22, height: 0.25),
            screenBoundingBox: hitTester.screenRect(
                forNormalizedBox: CGRect(x: 0.05, y: 0.20, width: 0.22, height: 0.25),
                in: regionRect
            ),
            blockIndex: 1
        )

        let block0 = RecognizedOCRBlock(
            text: "Dolphins \"navigate\"",
            normalizedBoundingBox: CGRect(x: 0.05, y: 0.60, width: 0.50, height: 0.25),
            screenBoundingBox: hitTester.screenRect(
                forNormalizedBox: CGRect(x: 0.05, y: 0.60, width: 0.50, height: 0.25),
                in: regionRect
            ),
            words: [word1, word2]
        )
        let block1 = RecognizedOCRBlock(
            text: "oceans.",
            normalizedBoundingBox: CGRect(x: 0.05, y: 0.20, width: 0.22, height: 0.25),
            screenBoundingBox: hitTester.screenRect(
                forNormalizedBox: CGRect(x: 0.05, y: 0.20, width: 0.22, height: 0.25),
                in: regionRect
            ),
            words: [word3]
        )

        let result = OCRRecognitionResult(
            regionRect: regionRect,
            blocks: [block0, block1],
            fullText: "Dolphins \"navigate\"\noceans.",
            elapsedMilliseconds: 42
        )

        // Click inside word2 ("navigate"): screenRect is x: 220..320, y: 372..402
        let clickPoint = CGPoint(x: 260, y: 385)
        let hit = hitTester.hitTest(screenPoint: clickPoint, in: result)

        #expect(hit != nil)
        #expect(hit?.word.text == "\"navigate\"")
        #expect(hit?.cleanedQuery == "navigate")
        #expect(hit?.contextSentence == "Dolphins \"navigate\" oceans.")
        #expect(hit?.anchorPoint == CGPoint(x: word2.screenBoundingBox.midX, y: word2.screenBoundingBox.minY))
    }

    @Test("Preserves internal apostrophes and hyphens while stripping surrounding punctuation")
    func cleansWordPreservingInternalPunctuation() {
        #expect(hitTester.cleanWordForLookup("well-known,") == "well-known")
        #expect(hitTester.cleanWordForLookup("(don't!)") == "don't")
        #expect(hitTester.cleanWordForLookup("...") == "")
    }

    @Test("Returns nil when clicking outside all recognized word boxes")
    func returnsNilOnMiss() {
        let regionRect = CGRect(x: 0, y: 0, width: 200, height: 100)
        let word = RecognizedOCRWord(
            text: "hello",
            normalizedBoundingBox: CGRect(x: 0.1, y: 0.1, width: 0.2, height: 0.2),
            screenBoundingBox: CGRect(x: 20, y: 10, width: 40, height: 20),
            blockIndex: 0
        )
        let block = RecognizedOCRBlock(
            text: "hello",
            normalizedBoundingBox: CGRect(x: 0.1, y: 0.1, width: 0.2, height: 0.2),
            screenBoundingBox: CGRect(x: 20, y: 10, width: 40, height: 20),
            words: [word]
        )
        let result = OCRRecognitionResult(
            regionRect: regionRect,
            blocks: [block],
            fullText: "hello",
            elapsedMilliseconds: 15
        )

        #expect(hitTester.hitTest(screenPoint: CGPoint(x: 180, y: 90), in: result) == nil)
    }
}
