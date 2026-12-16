import CoreGraphics
import Foundation
import Vision

/// Strictly on-device Apple Vision Framework OCR recognizer.
/// Runs `VNRecognizeTextRequest` locally with `.accurate` recognition and zero network/image upload.
public struct AppleVisionOCRRecognizer: LocalVisionOCRRecognizing, Sendable {
    private let hitTester: OCRWordHitTester
    private let recognitionLanguages: [String]

    public init(
        hitTester: OCRWordHitTester = OCRWordHitTester(),
        recognitionLanguages: [String] = ["en-US"]
    ) {
        self.hitTester = hitTester
        self.recognitionLanguages = recognitionLanguages
    }

    public func recognize(image: CGImage, regionRect: CGRect) async throws -> OCRRecognitionResult {
        let startTime = CFAbsoluteTimeGetCurrent()
        let languages = recognitionLanguages
        let tester = hitTester

        return try await Task.detached(priority: .userInitiated) {
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = true
            request.recognitionLanguages = languages
            request.automaticallyDetectsLanguage = false

            let handler = VNImageRequestHandler(cgImage: image, options: [:])
            try handler.perform([request])

            let observations = request.results ?? []
            // Sort in natural top-to-bottom, left-to-right reading order (Vision Y increases upward).
            let sortedObservations = observations.sorted { lhs, rhs in
                let yDiff = abs(lhs.boundingBox.midY - rhs.boundingBox.midY)
                if yDiff > 0.02 {
                    return lhs.boundingBox.midY > rhs.boundingBox.midY
                }
                return lhs.boundingBox.minX < rhs.boundingBox.minX
            }

            var blocks: [RecognizedOCRBlock] = []
            blocks.reserveCapacity(sortedObservations.count)

            for (blockIndex, observation) in sortedObservations.enumerated() {
                guard let candidate = observation.topCandidates(1).first else { continue }
                let lineText = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !lineText.isEmpty else { continue }

                let blockNormalizedBox = observation.boundingBox
                let blockScreenBox = tester.screenRect(
                    forNormalizedBox: blockNormalizedBox,
                    in: regionRect
                )

                let words = Self.extractWords(
                    from: candidate,
                    fallbackNormalizedBox: blockNormalizedBox,
                    regionRect: regionRect,
                    blockIndex: blockIndex,
                    hitTester: tester
                )

                blocks.append(
                    RecognizedOCRBlock(
                        text: lineText,
                        normalizedBoundingBox: blockNormalizedBox,
                        screenBoundingBox: blockScreenBox,
                        words: words
                    )
                )
            }

            let fullText = blocks.map(\.text).joined(separator: "\n")
            let elapsedMs = (CFAbsoluteTimeGetCurrent() - startTime) * 1000.0

            return OCRRecognitionResult(
                regionRect: regionRect,
                blocks: blocks,
                fullText: fullText,
                elapsedMilliseconds: elapsedMs
            )
        }.value
    }

    private static func extractWords(
        from candidate: VNRecognizedText,
        fallbackNormalizedBox: CGRect,
        regionRect: CGRect,
        blockIndex: Int,
        hitTester: OCRWordHitTester
    ) -> [RecognizedOCRWord] {
        let string = candidate.string
        var words: [RecognizedOCRWord] = []

        var tokenStart = string.startIndex
        while tokenStart < string.endIndex {
            // Skip whitespace
            while tokenStart < string.endIndex && string[tokenStart].isWhitespace {
                tokenStart = string.index(after: tokenStart)
            }
            guard tokenStart < string.endIndex else { break }

            var tokenEnd = tokenStart
            while tokenEnd < string.endIndex && !string[tokenEnd].isWhitespace {
                tokenEnd = string.index(after: tokenEnd)
            }

            let range = tokenStart..<tokenEnd
            let tokenText = String(string[range])
            let normalizedBox: CGRect
            if let rectObservation = try? candidate.boundingBox(for: range) {
                normalizedBox = rectObservation.boundingBox
            } else {
                normalizedBox = fallbackNormalizedBox
            }

            let screenBox = hitTester.screenRect(forNormalizedBox: normalizedBox, in: regionRect)
            words.append(
                RecognizedOCRWord(
                    text: tokenText,
                    normalizedBoundingBox: normalizedBox,
                    screenBoundingBox: screenBox,
                    blockIndex: blockIndex
                )
            )

            tokenStart = tokenEnd
        }

        return words
    }
}
