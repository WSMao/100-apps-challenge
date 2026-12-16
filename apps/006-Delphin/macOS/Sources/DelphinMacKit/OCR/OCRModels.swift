import CoreGraphics
import Foundation

/// A single recognized word token from local Vision OCR with both Vision-normalized
/// (bottom-left origin, 0...1) and AppKit screen-mapped bounding boxes.
public struct RecognizedOCRWord: Identifiable, Equatable, Sendable {
    public let id: UUID
    public let text: String
    public let normalizedBoundingBox: CGRect
    public let screenBoundingBox: CGRect
    public let blockIndex: Int

    public init(
        id: UUID = UUID(),
        text: String,
        normalizedBoundingBox: CGRect,
        screenBoundingBox: CGRect,
        blockIndex: Int
    ) {
        self.id = id
        self.text = text
        self.normalizedBoundingBox = normalizedBoundingBox
        self.screenBoundingBox = screenBoundingBox
        self.blockIndex = blockIndex
    }
}

/// A recognized line or text block containing its word-level hit targets.
public struct RecognizedOCRBlock: Identifiable, Equatable, Sendable {
    public let id: UUID
    public let text: String
    public let normalizedBoundingBox: CGRect
    public let screenBoundingBox: CGRect
    public let words: [RecognizedOCRWord]

    public init(
        id: UUID = UUID(),
        text: String,
        normalizedBoundingBox: CGRect,
        screenBoundingBox: CGRect,
        words: [RecognizedOCRWord]
    ) {
        self.id = id
        self.text = text
        self.normalizedBoundingBox = normalizedBoundingBox
        self.screenBoundingBox = screenBoundingBox
        self.words = words
    }
}

/// Complete output of a single local Vision OCR recognition pass over a captured screen region.
public struct OCRRecognitionResult: Equatable, Sendable {
    public let regionRect: CGRect
    public let blocks: [RecognizedOCRBlock]
    public let fullText: String
    public let elapsedMilliseconds: Double

    public var allWords: [RecognizedOCRWord] {
        blocks.flatMap(\.words)
    }

    public init(
        regionRect: CGRect,
        blocks: [RecognizedOCRBlock],
        fullText: String,
        elapsedMilliseconds: Double
    ) {
        self.regionRect = regionRect
        self.blocks = blocks
        self.fullText = fullText
        self.elapsedMilliseconds = elapsedMilliseconds
    }
}

/// Resolved word hit from clicking inside the OCR interactive overlay.
public struct OCRWordHit: Equatable, Sendable {
    public let word: RecognizedOCRWord
    public let cleanedQuery: String
    public let contextSentence: String
    public let anchorPoint: CGPoint

    public init(
        word: RecognizedOCRWord,
        cleanedQuery: String,
        contextSentence: String,
        anchorPoint: CGPoint
    ) {
        self.word = word
        self.cleanedQuery = cleanedQuery
        self.contextSentence = contextSentence
        self.anchorPoint = anchorPoint
    }
}
