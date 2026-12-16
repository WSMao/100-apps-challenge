import Foundation
import Testing
@testable import DelphinIOSKit
import DelphinCore

@Suite("Slice 5: DelphinIOSEnvironment End-to-End Integration & #304 Capture Seam")
struct DelphinIOSEnvironmentTests {

    @Test("Environment wires Custom Dictionary -> Lookup -> Flashcard -> FSRS Review on unified store")
    @MainActor
    func endToEndCrossTabFlow() async throws {
        let fixedNow = Date(timeIntervalSince1970: 1_765_000_000)
        let environment = try DelphinIOSEnvironment.inMemory(
            accountChecker: StubCloudAccountChecker(result: .available),
            clock: { fixedNow }
        )

        #expect(environment.selectedTab == .lookup)

        // 1. Add a custom dictionary entry
        let added = await environment.customDictionaryViewModel.addEntry(
            term: "DelphinCore",
            phonetic: "[ˈdɛlfɪn kɔr]",
            definition: "Delphin 跨平台共用核心模組",
            examples: ["Both macOS and iOS share DelphinCore."]
        )
        #expect(added == true)

        // 2. Lookup immediately resolves it with custom badge
        await environment.lookupViewModel.lookup(
            "DelphinCore",
            contextSentence: "DelphinCore powers the offline dictionary.",
            sourceApp: "Safari"
        )
        #expect(environment.lookupViewModel.isCurrentEntryCustom == true)
        #expect(environment.lookupViewModel.currentEntry?.word == "DelphinCore")

        // 3. Save to flashcards and refresh review queue
        let saved = environment.lookupViewModel.saveCurrentEntryToFlashcards(now: fixedNow)
        #expect(saved != nil)

        environment.refreshReviewQueue()
        #expect(environment.reviewViewModel.hasDueCards == true)
        #expect(environment.reviewViewModel.currentCard?.word == "DelphinCore")
        #expect(environment.reviewViewModel.currentContexts.count == 1)

        // 4. Rate card in FSRS review
        environment.reviewViewModel.flipCard()
        environment.reviewViewModel.rateCurrentCard(.good)
        #expect(environment.reviewViewModel.stats.reviewedTodayCount == 1)
        #expect(environment.reviewViewModel.hasDueCards == false)
    }

    @Test("handleCapture seam switches to Lookup tab and runs contextual lookup for #304 extensions")
    @MainActor
    func captureRequestHandoffSeam() async throws {
        let environment = try DelphinIOSEnvironment.inMemory(
            accountChecker: StubCloudAccountChecker(result: .available)
        )
        environment.selectedTab = .review

        let request = DelphinCaptureRequest(
            text: "apple",
            contextSentence: "An apple a day keeps the doctor away.",
            sourceApp: "Share Sheet",
            sourceURL: "https://example.com/article"
        )
        await environment.handleCapture(request)

        #expect(environment.selectedTab == .lookup)
        #expect(environment.lookupViewModel.query == "apple")
        #expect(environment.lookupViewModel.contextSentence == "An apple a day keeps the doctor away.")
        #expect(environment.lookupViewModel.sourceApp == "Share Sheet")
        #expect(environment.lookupViewModel.sourceURL == "https://example.com/article")
        #expect(environment.lookupViewModel.currentEntry != nil)
    }
}
