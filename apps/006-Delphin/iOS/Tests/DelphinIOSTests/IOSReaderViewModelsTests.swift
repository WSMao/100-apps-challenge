import CoreGraphics
import CoreText
import Foundation
import PDFKit
import Testing
@testable import DelphinIOSKit

/// Helper that generates a real single-page PDF in memory containing selectable English text.
private func makeSamplePDFData(text: String) throws -> Data {
    let data = NSMutableData()
    var mediaBox = CGRect(x: 0, y: 0, width: 612, height: 792)
    guard let consumer = CGDataConsumer(data: data as CFMutableData),
          let context = CGContext(consumer: consumer, mediaBox: &mediaBox, nil) else {
        throw NSError(domain: "PDFTestHelper", code: 1)
    }

    context.beginPDFPage(nil)
    let font = CTFontCreateWithName("Helvetica" as CFString, 14, nil)
    let attrString = NSAttributedString(
        string: text,
        attributes: [kCTFontAttributeName as NSAttributedString.Key: font]
    )
    let framesetter = CTFramesetterCreateWithAttributedString(attrString as CFAttributedString)
    let path = CGPath(rect: CGRect(x: 40, y: 40, width: 532, height: 700), transform: nil)
    let frame = CTFramesetterCreateFrame(framesetter, CFRange(location: 0, length: 0), path, nil)
    CTFrameDraw(frame, context)
    context.endPDFPage()
    context.closePDF()

    return data as Data
}

@Suite("Slice 4 (#304): Built-in PDF & Web Article Reader + Reader Tab Integration")
struct IOSReaderViewModelsTests {

    @Test("PDFReaderViewModel loads PDF document and extracts tapped word with surrounding sentence")
    @MainActor
    func pdfLoadsAndCapturesTappedWordWithContext() throws {
        let sampleText = "Reading expands perspective. The swift algorithm processes documents effortlessly."
        let pdfData = try makeSamplePDFData(text: sampleText)
        let vm = PDFReaderViewModel()

        let loaded = vm.load(data: pdfData, title: "Algorithms.pdf", sourceURL: "file:///Algorithms.pdf")
        #expect(loaded == true)
        #expect(vm.isLoaded == true)
        #expect(vm.pageCount == 1)
        #expect(vm.documentTitle == "Algorithms.pdf")

        let pageText = try #require(vm.text(forPage: 0))
        let wordRange = try #require(pageText.range(of: "algorithm"))
        let charIndex = pageText.distance(from: pageText.startIndex, to: wordRange.lowerBound)

        let capture = try #require(vm.captureWord(at: charIndex, onPage: 0))
        #expect(capture.text == "algorithm")
        #expect(capture.contextSentence?.contains("algorithm") == true)
        #expect(capture.sourceApp == "PDF Reader")
        #expect(capture.sourceURL == "file:///Algorithms.pdf")
    }

    @Test("PDFReaderViewModel reports error when given invalid PDF data")
    @MainActor
    func pdfRejectsCorruptedData() {
        let vm = PDFReaderViewModel()
        let loaded = vm.load(data: Data("not a pdf".utf8), title: "Broken.pdf")

        #expect(loaded == false)
        #expect(vm.isLoaded == false)
        #expect(vm.errorMessage != nil)
    }

    @Test("WebReaderViewModel normalizes URLs, rejects unsafe schemes, and handles JS word-tap messages")
    @MainActor
    func webReaderUrlValidationAndJsBridge() throws {
        let vm = WebReaderViewModel()

        // Scheme-less URL defaults to https
        let normalized = try #require(vm.loadURL("example.com/articles/swift"))
        #expect(normalized.absoluteString == "https://example.com/articles/swift")
        #expect(vm.currentURL == normalized)
        #expect(vm.errorMessage == nil)

        // Unsafe scheme is rejected
        #expect(vm.loadURL("javascript:alert(1)") == nil)
        #expect(vm.errorMessage != nil)

        // Valid JS bridge message triggers capture request
        let payload: [String: Any] = [
            "word": "  \"resilience\" ",
            "sentence": "Daily reading builds vocabulary resilience over time.",
            "url": "https://example.com/articles/swift",
            "title": "Swift Reading"
        ]
        let capture = try #require(vm.handleWebMessage(payload))
        #expect(capture.text == "resilience")
        #expect(capture.contextSentence == "Daily reading builds vocabulary resilience over time.")
        #expect(capture.sourceApp == "Web Reader")
        #expect(capture.sourceURL == "https://example.com/articles/swift")

        // Malformed JS message is ignored
        #expect(vm.handleWebMessage(["word": "   "]) == nil)
        #expect(vm.handleWebMessage("invalid") == nil)
    }

    @Test("DelphinIOSEnvironment integrates Reader tab, Clipboard monitor, and App Group handoff consumption")
    @MainActor
    func environmentIntegratesCaptureChannelsAndReaderTab() async throws {
        let suiteName = "com.wsmao.delphin.tests.env.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let handoff = CaptureHandoffStore(userDefaults: defaults)
        let clipboardStub = StubClipboardReader(text: "apple")
        let environment = try DelphinIOSEnvironment.inMemory(
            accountChecker: StubCloudAccountChecker(result: .available),
            clipboardReader: clipboardStub,
            handoffStore: handoff
        )

        // Reader tab exists and can be selected
        environment.selectedTab = .reader
        #expect(environment.selectedTab == .reader)

        // Clipboard check surfaces candidate
        environment.clipboardMonitor.checkClipboard()
        #expect(environment.clipboardMonitor.candidate?.text == "apple")

        // Enqueued Share Sheet handoff request routes into Lookup tab
        let queued = DelphinCaptureRequest(
            text: "apple",
            contextSentence: "She ate a crisp apple.",
            sourceApp: "Safari",
            sourceURL: "https://example.com/fruit"
        )
        try handoff.enqueue(queued)

        let handled = await environment.consumePendingHandoffIfNeeded()
        #expect(handled == true)
        #expect(environment.selectedTab == .lookup)
        #expect(environment.lookupViewModel.query == "apple")
        #expect(environment.lookupViewModel.contextSentence == "She ate a crisp apple.")
        #expect(environment.lookupViewModel.currentEntry != nil)
    }
}
