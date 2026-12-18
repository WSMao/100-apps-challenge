import CoreGraphics
import Foundation
import Testing
@testable import DelphinIOSKit

struct StubImageTextRecognizer: ImageTextRecognizing {
    let result: Result<[RecognizedTextLine], Error>

    func recognizeText(in imageData: Data) async throws -> [RecognizedTextLine] {
        try result.get()
    }
}

enum StubOCRError: LocalizedError {
    case unreadableImage

    var errorDescription: String? { "Unable to decode photo data." }
}

@Suite("Slice 3 (#304): Photo Live Text OCR Coordinator & Word Tap Capture")
struct PhotoOCRCoordinatorTests {

    @Test("Analyzes image via ImageTextRecognizing seam into tappable English tokens with sentence context")
    @MainActor
    func analyzesImageIntoTappableEnglishTokens() async throws {
        let lines = [
            RecognizedTextLine(
                text: "Dolphins demonstrate remarkable memory.",
                boundingBox: CGRect(x: 0.1, y: 0.7, width: 0.8, height: 0.1)
            ),
            RecognizedTextLine(
                text: "2026 — 100% local OCR!",
                boundingBox: CGRect(x: 0.1, y: 0.5, width: 0.6, height: 0.1)
            )
        ]
        let coordinator = PhotoOCRCoordinator(
            recognizer: StubImageTextRecognizer(result: .success(lines))
        )

        await coordinator.analyze(imageData: Data([0x89, 0x50, 0x4E, 0x47]))

        #expect(coordinator.errorMessage == nil)
        #expect(coordinator.isAnalyzing == false)
        #expect(coordinator.recognizedLines.count == 2)

        let words = coordinator.tokens.map(\.word)
        #expect(words.contains("Dolphins"))
        #expect(words.contains("remarkable"))
        #expect(words.contains("memory"))
        #expect(words.contains("local"))
        #expect(!words.contains("2026"))
        #expect(!words.contains("100%"))

        let remarkableToken = try #require(coordinator.tokens.first(where: { $0.word == "remarkable" }))
        let request = coordinator.selectToken(remarkableToken)
        #expect(request.text == "remarkable")
        #expect(request.contextSentence == "Dolphins demonstrate remarkable memory.")
        #expect(request.sourceApp == "Live Text OCR")
    }

    @Test("Captures native Live Text selection with containing sentence from transcript")
    @MainActor
    func capturesLiveTextSelectionWithContext() throws {
        let coordinator = PhotoOCRCoordinator(
            recognizer: StubImageTextRecognizer(result: .success([]))
        )

        let transcript = "The ocean is vast. Dolphins navigate using echolocation in deep waters."
        let request = try #require(
            coordinator.captureLiveTextSelection("echolocation", fullTranscript: transcript)
        )

        #expect(request.text == "echolocation")
        #expect(request.contextSentence == "Dolphins navigate using echolocation in deep waters.")
        #expect(request.sourceApp == "Live Text OCR")
    }

    @Test("Surfaces errorMessage cleanly when OCR recognition fails")
    @MainActor
    func handlesRecognitionFailureGracefully() async {
        let coordinator = PhotoOCRCoordinator(
            recognizer: StubImageTextRecognizer(result: .failure(StubOCRError.unreadableImage))
        )

        await coordinator.analyze(imageData: Data([0x00]))

        #expect(coordinator.tokens.isEmpty)
        #expect(coordinator.errorMessage == "Unable to decode photo data.")
        #expect(coordinator.isAnalyzing == false)
    }
}
