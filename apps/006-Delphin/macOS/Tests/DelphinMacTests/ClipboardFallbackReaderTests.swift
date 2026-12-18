import AppKit
import Foundation
import Testing
@testable import DelphinMacKit

@MainActor
private final class FakePasteboard: PasteboardAccessing {
    var changeCount: Int = 1
    var items: [[NSPasteboard.PasteboardType: Data]] = []
    var currentString: String? {
        guard let first = items.first,
              let data = first[.string] else {
            return nil
        }
        return String(data: data, encoding: .utf8)
    }

    init(initialString: String? = nil) {
        if let initialString, let data = initialString.data(using: .utf8) {
            self.items = [[.string: data]]
        }
    }

    func snapshotItems() -> [[NSPasteboard.PasteboardType: Data]] {
        items
    }

    func restoreItems(_ snapshot: [[NSPasteboard.PasteboardType: Data]]) {
        items = snapshot
        changeCount += 1
    }

    func readString() -> String? {
        currentString
    }

    func simulateCopy(_ text: String) {
        if let data = text.data(using: .utf8) {
            items = [[.string: data]]
            changeCount += 1
        }
    }
}

@Suite("ClipboardFallbackReader")
@MainActor
struct ClipboardFallbackReaderTests {

    @Test("Synthesizes Cmd+C, reads copied text, and restores original pasteboard contents")
    func capturesTextAndRestoresClipboard() async {
        let pasteboard = FakePasteboard(initialString: "original user clipboard")
        var synthesizedCopyCount = 0

        let reader = LiveClipboardFallbackReader(
            pasteboard: pasteboard,
            synthesizeCopy: {
                synthesizedCopyCount += 1
                pasteboard.simulateCopy("  ubiquitous marine mammal  ")
            },
            pollIntervalNanoseconds: 1_000_000,
            maxPollAttempts: 5
        )

        let captured = await reader.captureSelectedTextViaClipboard()

        #expect(synthesizedCopyCount == 1)
        #expect(captured == "ubiquitous marine mammal")
        #expect(pasteboard.currentString == "original user clipboard")
    }

    @Test("Returns nil and leaves clipboard intact when Cmd+C does not change pasteboard")
    func returnsNilWhenPasteboardDoesNotChange() async {
        let pasteboard = FakePasteboard(initialString: "keep me")
        let initialChangeCount = pasteboard.changeCount

        let reader = LiveClipboardFallbackReader(
            pasteboard: pasteboard,
            synthesizeCopy: { /* app ignored Cmd+C */ },
            pollIntervalNanoseconds: 1_000_000,
            maxPollAttempts: 3
        )

        let captured = await reader.captureSelectedTextViaClipboard()

        #expect(captured == nil)
        #expect(pasteboard.currentString == "keep me")
        #expect(pasteboard.changeCount == initialChangeCount)
    }
}
