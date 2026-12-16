import Foundation
import SwiftData
import Testing
@testable import DelphinIOSKit
import DelphinCore

@Suite("Slice 1 (#304): Share Sheet Capture Handler & App Group Handoff")
struct ShareSheetCaptureTests {

    @Test("Extracts selected English word, containing sentence, source URL, and source app from SharePayload")
    func extractsWordAndContainingSentence() throws {
        let handler = ShareSheetCaptureHandler()
        let payload = SharePayload(
            selectedText: "  \"serendipity,\" ",
            surroundingText: "We met in Paris last spring. Discovering that tiny bookshop was pure serendipity! We stayed until dusk.",
            sourceURL: URL(string: "https://news.example.com/paris-bookshops"),
            sourceApp: "Safari"
        )

        let request = try #require(handler.makeCaptureRequest(from: payload))
        #expect(request.text == "serendipity")
        #expect(request.contextSentence == "Discovering that tiny bookshop was pure serendipity!")
        #expect(request.sourceURL == "https://news.example.com/paris-bookshops")
        #expect(request.sourceApp == "Safari")
    }

    @Test("Defaults sourceApp to Share Sheet and handles phrase selection without surrounding text")
    func defaultsSourceAppAndHandlesPhraseOnly() throws {
        let handler = ShareSheetCaptureHandler()
        let payload = SharePayload(
            selectedText: "take off",
            surroundingText: nil,
            sourceURL: nil,
            sourceApp: nil
        )

        let request = try #require(handler.makeCaptureRequest(from: payload))
        #expect(request.text == "take off")
        #expect(request.contextSentence == nil)
        #expect(request.sourceApp == "Share Sheet")
        #expect(request.sourceURL == nil)
    }

    @Test("Returns nil for empty or punctuation-only share payloads")
    func rejectsEmptyPayload() {
        let handler = ShareSheetCaptureHandler()
        #expect(handler.makeCaptureRequest(from: SharePayload(selectedText: "   \n\t  ")) == nil)
        #expect(handler.makeCaptureRequest(from: SharePayload(selectedText: "!!!...")) == nil)
    }

    @Test("CaptureHandoffStore enqueues and consumes pending DelphinCaptureRequest once")
    func appGroupHandoffRoundTrip() throws {
        let suiteName = "com.wsmao.delphin.tests.handoff.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = CaptureHandoffStore(userDefaults: defaults)
        let request = DelphinCaptureRequest(
            text: "algorithm",
            contextSentence: "The routing algorithm runs locally.",
            sourceApp: "Safari",
            sourceURL: "https://example.com/routing"
        )

        try store.enqueue(request)
        let consumed = store.consumePendingRequest()
        #expect(consumed == request)
        #expect(store.consumePendingRequest() == nil)
    }

    @Test("Share Sheet capture drives IOSLookupViewModel lookup and one-tap flashcard save with context")
    @MainActor
    func sharePayloadDrivesLookupAndFlashcardSave() async throws {
        let environment = try DelphinIOSEnvironment.inMemory(
            accountChecker: StubCloudAccountChecker(result: .available)
        )
        let handler = ShareSheetCaptureHandler()
        let payload = SharePayload(
            selectedText: "apple",
            surroundingText: "Morning walks are refreshing. An apple a day keeps the doctor away.",
            sourceURL: URL(string: "https://example.com/health"),
            sourceApp: "Safari"
        )

        let request = try #require(handler.makeCaptureRequest(from: payload))
        await environment.lookupViewModel.lookup(
            request.text,
            contextSentence: request.contextSentence,
            sourceApp: request.sourceApp,
            sourceURL: request.sourceURL
        )

        #expect(environment.lookupViewModel.currentEntry?.word.lowercased() == "apple")
        let saved = environment.lookupViewModel.saveCurrentEntryToFlashcards()
        #expect(saved != nil)
        #expect(saved?.contexts?.first?.sentence == "An apple a day keeps the doctor away.")
        #expect(saved?.contexts?.first?.sourceURL == "https://example.com/health")
        #expect(saved?.contexts?.first?.sourceApp == "Safari")
    }
}
