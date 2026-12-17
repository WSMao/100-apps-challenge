import CoreGraphics
import Foundation
import Testing
import DelphinCore
@testable import DelphinMacKit

@MainActor
private final class SpyLookupPanelPresenter: FloatingLookupPanelPresenting {
    var presentedPoints: [CGPoint] = []
    var dismissCount = 0
    var isVisible: Bool = false

    func show(at screenPoint: CGPoint) {
        presentedPoints.append(screenPoint)
        isVisible = true
    }

    func dismiss() {
        dismissCount += 1
        isVisible = false
    }
}

private struct StubDictionaryLookup: DictionaryLookingUp {
    let entry: DictionaryEntry
    func lookup(query: String) async -> DictionaryLookupResult {
        .found(entry)
    }
}

private final class StubScreenRegionCapturer: ScreenRegionCapturing, @unchecked Sendable {
    var permissionGranted: Bool
    var requestPermissionCallCount = 0
    var capturedRegions: [CGRect] = []
    var captureError: Error?

    init(permissionGranted: Bool = true) {
        self.permissionGranted = permissionGranted
    }

    func hasScreenRecordingPermission() -> Bool {
        permissionGranted
    }

    @discardableResult
    func requestScreenRecordingPermission() -> Bool {
        requestPermissionCallCount += 1
        return permissionGranted
    }

    func capture(region: CGRect) async throws -> CGImage {
        capturedRegions.append(region)
        if let captureError {
            throw captureError
        }
        guard let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(
                data: nil,
                width: 4,
                height: 4,
                bitsPerComponent: 8,
                bytesPerRow: 16,
                space: colorSpace,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              ),
              let image = context.makeImage() else {
            throw ScreenCaptureError.captureFailed("Unable to allocate stub CGImage")
        }
        return image
    }
}

private final class StubVisionOCRRecognizer: LocalVisionOCRRecognizing, @unchecked Sendable {
    var stubResult: OCRRecognitionResult
    var recognizeCallCount = 0

    init(stubResult: OCRRecognitionResult) {
        self.stubResult = stubResult
    }

    func recognize(image: CGImage, regionRect: CGRect) async throws -> OCRRecognitionResult {
        recognizeCallCount += 1
        return stubResult
    }
}

@MainActor
private final class SpyOCRClipboardWriter: OCRClipboardWriting {
    var copiedStrings: [String] = []

    func copyText(_ text: String) {
        copiedStrings.append(text)
    }
}

@MainActor
private final class SpyOCROverlayPresenter: OCROverlayPresenting {
    var regionSelectionShownCount = 0
    var recognizingRegions: [CGRect] = []
    var presentedResults: [OCRRecognitionResult] = []
    var permissionRequiredShownCount = 0
    var dismissCount = 0

    func showRegionSelection(
        onRegionSelected: @escaping @MainActor (CGRect) -> Void,
        onCancel: @escaping @MainActor () -> Void
    ) {
        regionSelectionShownCount += 1
    }

    func showRecognizing(in regionRect: CGRect) {
        recognizingRegions.append(regionRect)
    }

    func showResultOverlay(
        _ result: OCRRecognitionResult,
        onWordClicked: @escaping @MainActor (OCRWordHit) -> Void,
        onTextLookup: @escaping @MainActor (_ query: String, _ contextSentence: String?, _ screenPoint: CGPoint) -> Void,
        onTranslateAll: @escaping @MainActor (_ screenPoint: CGPoint) -> Void,
        onCopyAll: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        presentedResults.append(result)
    }

    func showPermissionRequired(
        onOpenSystemSettings: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        permissionRequiredShownCount += 1
    }

    func dismissOverlay() {
        dismissCount += 1
    }
}

@Suite("RegionOCRCoordinator")
@MainActor
struct RegionOCRCoordinatorTests {

    private func makeFixture(
        permissionGranted: Bool = true
    ) throws -> (
        coordinator: RegionOCRCoordinator,
        lookupCoordinator: LookupPopupCoordinator,
        lookupViewModel: LookupPopupViewModel,
        lookupPanelSpy: SpyLookupPanelPresenter,
        capturer: StubScreenRegionCapturer,
        recognizer: StubVisionOCRRecognizer,
        clipboard: SpyOCRClipboardWriter,
        overlay: SpyOCROverlayPresenter,
        sampleResult: OCRRecognitionResult,
        cleanup: () -> Void
    ) {
        let suiteName = "com.wsmao.delphin.ocr.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!

        let entry = DictionaryEntry(
            word: "subtitles",
            lemma: "subtitle",
            kkPhonetic: "[ˋsʌb͵taɪt!z]",
            definitions: [DictionaryDefinition(partOfSpeech: "n.", meaning: "字幕")],
            examples: [BilingualExample(english: "Read video subtitles easily.", traditionalChinese: "輕鬆閱讀影片字幕。")],
            source: .offline
        )
        let container = try FlashcardRepository.makeInMemoryContainer()
        let flashcardRepo = FlashcardRepository(modelContainer: container)
        let lookupVM = LookupPopupViewModel(
            dictionaryLookup: StubDictionaryLookup(entry: entry),
            flashcardRepository: flashcardRepo,
            pronunciationService: PronunciationService()
        )
        let settings = DelphinSettingsStore(userDefaults: defaults)
        let lookupPanelSpy = SpyLookupPanelPresenter()
        let lookupCoordinator = LookupPopupCoordinator(
            viewModel: lookupVM,
            settingsStore: settings,
            panelPresenter: lookupPanelSpy
        )

        let regionRect = CGRect(x: 100, y: 200, width: 300, height: 80)
        let word = RecognizedOCRWord(
            text: "subtitles,",
            normalizedBoundingBox: CGRect(x: 0.4, y: 0.25, width: 0.3, height: 0.5),
            screenBoundingBox: CGRect(x: 220, y: 220, width: 90, height: 40),
            blockIndex: 0
        )
        let block = RecognizedOCRBlock(
            text: "Read video subtitles, easily.",
            normalizedBoundingBox: CGRect(x: 0.05, y: 0.25, width: 0.9, height: 0.5),
            screenBoundingBox: CGRect(x: 115, y: 220, width: 270, height: 40),
            words: [word]
        )
        let sampleResult = OCRRecognitionResult(
            regionRect: regionRect,
            blocks: [block],
            fullText: "Read video subtitles, easily.",
            elapsedMilliseconds: 35
        )

        let capturer = StubScreenRegionCapturer(permissionGranted: permissionGranted)
        let recognizer = StubVisionOCRRecognizer(stubResult: sampleResult)
        let clipboard = SpyOCRClipboardWriter()
        let overlay = SpyOCROverlayPresenter()

        let coordinator = RegionOCRCoordinator(
            screenCapturer: capturer,
            ocrRecognizer: recognizer,
            clipboardWriter: clipboard,
            overlayPresenter: overlay,
            lookupCoordinator: lookupCoordinator
        )

        return (
            coordinator,
            lookupCoordinator,
            lookupVM,
            lookupPanelSpy,
            capturer,
            recognizer,
            clipboard,
            overlay,
            sampleResult,
            { defaults.removePersistentDomain(forName: suiteName) }
        )
    }

    @Test("Requests Screen Recording permission and enters .permissionRequired when permission is missing")
    func transitionsToPermissionRequiredWhenDenied() throws {
        let fixture = try makeFixture(permissionGranted: false)
        defer { fixture.cleanup() }

        fixture.coordinator.beginRegionSelection()

        #expect(fixture.coordinator.state == .permissionRequired)
        #expect(fixture.capturer.requestPermissionCallCount == 1)
        #expect(fixture.overlay.permissionRequiredShownCount == 1)
        #expect(fixture.overlay.regionSelectionShownCount == 0)
    }

    @Test("Transitions through .selectingRegion -> .recognizing -> .showingOverlay and opens lookup card on word click")
    func fullOCRSelectionAndWordLookupFlow() async throws {
        let fixture = try makeFixture(permissionGranted: true)
        defer { fixture.cleanup() }

        fixture.coordinator.beginRegionSelection()
        #expect(fixture.coordinator.state == .selectingRegion)
        #expect(fixture.overlay.regionSelectionShownCount == 1)

        let region = fixture.sampleResult.regionRect
        await fixture.coordinator.handleRegionSelected(region)

        #expect(fixture.capturer.capturedRegions == [region])
        #expect(fixture.recognizer.recognizeCallCount == 1)
        #expect(fixture.overlay.recognizingRegions == [region])
        #expect(fixture.overlay.presentedResults == [fixture.sampleResult])
        #expect(fixture.coordinator.state == .showingOverlay(fixture.sampleResult))

        // Click inside the recognized word "subtitles," (x: 220..310, y: 220..260)
        let didHit = await fixture.coordinator.handleOverlayClick(at: CGPoint(x: 250, y: 240))
        #expect(didHit == true)
        #expect(fixture.lookupPanelSpy.presentedPoints.count == 1)
        #expect(fixture.lookupViewModel.lookupHistory.first?.query == "subtitles")
        #expect(fixture.lookupViewModel.currentContextSentence == "Read video subtitles, easily.")
        #expect(fixture.lookupViewModel.currentSourceApp == RegionOCRCoordinator.ocrSourceAppIdentifier)
        if case .found(let entry) = fixture.lookupViewModel.state {
            #expect(entry.word == "subtitles")
        } else {
            Issue.record("Expected lookup popup to resolve recognized OCR word")
        }
    }

    @Test("Copies full recognized paragraph in one action and dismisses cleanly on Esc")
    func copyFullTextAndDismiss() async throws {
        let fixture = try makeFixture(permissionGranted: true)
        defer { fixture.cleanup() }

        fixture.coordinator.beginRegionSelection()
        await fixture.coordinator.handleRegionSelected(fixture.sampleResult.regionRect)

        let copied = fixture.coordinator.copyFullText()
        #expect(copied == true)
        #expect(fixture.coordinator.didCopyFullText == true)
        #expect(fixture.clipboard.copiedStrings == ["Read video subtitles, easily."])

        fixture.coordinator.dismiss()
        #expect(fixture.coordinator.state == .idle)
        #expect(fixture.coordinator.didCopyFullText == false)
        #expect(fixture.overlay.dismissCount == 1)
    }

    @Test("Ignores tiny accidental drags and returns to .idle")
    func ignoresTinySelectionRegion() async throws {
        let fixture = try makeFixture(permissionGranted: true)
        defer { fixture.cleanup() }

        fixture.coordinator.beginRegionSelection()
        await fixture.coordinator.handleRegionSelected(CGRect(x: 10, y: 10, width: 3, height: 3))

        #expect(fixture.coordinator.state == .idle)
        #expect(fixture.capturer.capturedRegions.isEmpty)
        #expect(fixture.recognizer.recognizeCallCount == 0)
        #expect(fixture.overlay.dismissCount == 1)
    }

    @Test("Routes highlighted sentence lookup from OCR reader text view to lookup coordinator")
    func handlesHighlightedSentenceLookupFromReader() async throws {
        let fixture = try makeFixture(permissionGranted: true)
        defer { fixture.cleanup() }

        fixture.coordinator.beginRegionSelection()
        await fixture.coordinator.handleRegionSelected(fixture.sampleResult.regionRect)

        let anchor = CGPoint(x: 320, y: 260)
        await fixture.coordinator.handleTextLookup(
            query: "  Read video subtitles, easily.  ",
            contextSentence: "Read video subtitles, easily.",
            at: anchor
        )

        #expect(fixture.lookupPanelSpy.presentedPoints == [anchor])
        #expect(fixture.lookupViewModel.lookupHistory.first?.query == "Read video subtitles, easily.")
        #expect(fixture.lookupViewModel.currentContextSentence == "Read video subtitles, easily.")
        #expect(fixture.lookupViewModel.currentSourceApp == RegionOCRCoordinator.ocrSourceAppIdentifier)
    }

    @Test("Translates full OCR paragraph in one action via translateFullText")
    func translatesFullOCRParagraph() async throws {
        let fixture = try makeFixture(permissionGranted: true)
        defer { fixture.cleanup() }

        fixture.coordinator.beginRegionSelection()
        await fixture.coordinator.handleRegionSelected(fixture.sampleResult.regionRect)

        let anchor = CGPoint(x: 410, y: 310)
        let didTranslate = await fixture.coordinator.translateFullText(at: anchor)

        #expect(didTranslate == true)
        #expect(fixture.lookupPanelSpy.presentedPoints == [anchor])
        #expect(fixture.lookupViewModel.lookupHistory.first?.query == "Read video subtitles, easily.")
        #expect(fixture.lookupViewModel.currentContextSentence == "Read video subtitles, easily.")
        #expect(fixture.lookupViewModel.currentSourceApp == RegionOCRCoordinator.ocrSourceAppIdentifier)
    }
}
