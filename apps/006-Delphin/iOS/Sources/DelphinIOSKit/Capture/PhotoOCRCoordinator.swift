import CoreGraphics
import Foundation
import Observation
import Vision

/// A line of text recognized locally on-device from a photo or screenshot.
public struct RecognizedTextLine: Sendable, Equatable {
    public let text: String
    public let boundingBox: CGRect

    public init(text: String, boundingBox: CGRect = .zero) {
        self.text = text
        self.boundingBox = boundingBox
    }
}

/// An individual tappable English word extracted from a recognized photo/screenshot,
/// carrying its surrounding sentence context.
public struct PhotoOCRToken: Identifiable, Sendable, Equatable, Hashable {
    public let id: String
    public let word: String
    public let sentence: String
    public let normalizedBoundingBox: CGRect

    public init(
        id: String,
        word: String,
        sentence: String,
        normalizedBoundingBox: CGRect = .zero
    ) {
        self.id = id
        self.word = word
        self.sentence = sentence
        self.normalizedBoundingBox = normalizedBoundingBox
    }

    public func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }
}

/// Injectable local OCR seam so `PhotoOCRCoordinator` can be tested without real image decoding.
public protocol ImageTextRecognizing: Sendable {
    func recognizeText(in imageData: Data) async throws -> [RecognizedTextLine]
}

/// On-device Apple Vision text recognizer (never uploads images to any cloud service).
public struct VisionImageTextRecognizer: ImageTextRecognizing {
    public init() {}

    public func recognizeText(in imageData: Data) async throws -> [RecognizedTextLine] {
        try await Task.detached(priority: .userInitiated) {
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.recognitionLanguages = ["en-US"]
            request.usesLanguageCorrection = true

            let handler = VNImageRequestHandler(data: imageData, options: [:])
            try handler.perform([request])

            let observations = request.results ?? []
            return observations.compactMap { observation -> RecognizedTextLine? in
                guard let top = observation.topCandidates(1).first else { return nil }
                let trimmed = top.string.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !trimmed.isEmpty else { return nil }
                return RecognizedTextLine(text: trimmed, boundingBox: observation.boundingBox)
            }
        }.value
    }
}

/// Coordinates on-device Vision OCR and iOS VisionKit Live Text word selection,
/// converting tapped English words into `DelphinCaptureRequest` payloads.
@MainActor
@Observable
public final class PhotoOCRCoordinator {
    public static let sourceAppName = "Live Text OCR"

    public private(set) var recognizedLines: [RecognizedTextLine] = []
    public private(set) var tokens: [PhotoOCRToken] = []
    public private(set) var isAnalyzing: Bool = false
    public private(set) var errorMessage: String?
    public private(set) var lastCaptureRequest: DelphinCaptureRequest?

    private let recognizer: any ImageTextRecognizing

    public init(recognizer: any ImageTextRecognizing = VisionImageTextRecognizer()) {
        self.recognizer = recognizer
    }

    public var fullTranscript: String {
        recognizedLines.map(\.text).joined(separator: "\n")
    }

    /// Runs local OCR on the provided image data and extracts tappable English words with context.
    public func analyze(imageData: Data) async {
        isAnalyzing = true
        errorMessage = nil
        defer { isAnalyzing = false }

        do {
            let lines = try await recognizer.recognizeText(in: imageData)
            recognizedLines = lines
            tokens = Self.tokenize(lines: lines)
        } catch {
            recognizedLines = []
            tokens = []
            errorMessage = error.localizedDescription
        }
    }

    /// Converts a tapped OCR token into a `DelphinCaptureRequest` for instant lookup & flashcard save.
    public func selectToken(_ token: PhotoOCRToken) -> DelphinCaptureRequest {
        let request = DelphinCaptureRequest(
            text: token.word,
            contextSentence: token.sentence,
            sourceApp: Self.sourceAppName,
            sourceURL: nil
        )
        lastCaptureRequest = request
        return request
    }

    /// Converts a direct VisionKit Live Text selection into a `DelphinCaptureRequest`.
    public func captureLiveTextSelection(
        _ selectedText: String,
        fullTranscript: String? = nil
    ) -> DelphinCaptureRequest? {
        guard let cleaned = ContextSentenceExtractor.cleanCapturedTerm(selectedText) else {
            return nil
        }
        let transcript = fullTranscript ?? self.fullTranscript
        let sentence = ContextSentenceExtractor.extractContainingSentence(
            for: cleaned,
            in: transcript.isEmpty ? nil : transcript
        )
        let request = DelphinCaptureRequest(
            text: cleaned,
            contextSentence: sentence,
            sourceApp: Self.sourceAppName,
            sourceURL: nil
        )
        lastCaptureRequest = request
        return request
    }

    public func reset() {
        recognizedLines = []
        tokens = []
        errorMessage = nil
        lastCaptureRequest = nil
    }

    /// Splits recognized lines into tappable English word tokens while preserving each word's sentence context.
    public static func tokenize(lines: [RecognizedTextLine]) -> [PhotoOCRToken] {
        var result: [PhotoOCRToken] = []
        let asciiLetters = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ")

        for (lineIndex, line) in lines.enumerated() {
            let rawParts = line.text.components(separatedBy: .whitespacesAndNewlines)
            for (wordIndex, part) in rawParts.enumerated() {
                guard let cleaned = ContextSentenceExtractor.cleanCapturedTerm(part) else {
                    continue
                }
                // Keep English words (at least 2 chars, containing ASCII letters, no digits)
                guard cleaned.count >= 2,
                      cleaned.unicodeScalars.contains(where: { asciiLetters.contains($0) }),
                      cleaned.rangeOfCharacter(from: .decimalDigits) == nil else {
                    continue
                }
                let sentence = ContextSentenceExtractor.extractContainingSentence(
                    for: cleaned,
                    in: line.text
                ) ?? line.text

                result.append(
                    PhotoOCRToken(
                        id: "\(lineIndex)-\(wordIndex)-\(cleaned.lowercased())",
                        word: cleaned,
                        sentence: sentence,
                        normalizedBoundingBox: line.boundingBox
                    )
                )
            }
        }
        return result
    }
}
