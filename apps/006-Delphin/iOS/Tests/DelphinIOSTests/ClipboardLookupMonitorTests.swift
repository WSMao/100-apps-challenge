import Foundation
import Testing
@testable import DelphinIOSKit

final class StubClipboardReader: ClipboardReading, @unchecked Sendable {
    var text: String?
    var count: Int

    init(text: String? = nil, changeCount: Int = 1) {
        self.text = text
        self.count = changeCount
    }

    func set(_ newText: String?) {
        self.text = newText
        self.count += 1
    }

    func currentText() -> String? { text }
    func changeCount() -> Int { count }
}

@Suite("Slice 2 (#304): Clipboard English Word Detection & Non-Intrusive Prompt")
struct ClipboardLookupMonitorTests {

    @Test("Detects English word and short phrase when clipboard is checked")
    @MainActor
    func detectsEnglishWordAndShortPhrase() throws {
        let reader = StubClipboardReader(text: "  ubiquitous  ")
        let monitor = ClipboardLookupMonitor(reader: reader)

        monitor.checkClipboard()
        let first = try #require(monitor.candidate)
        #expect(first.text == "ubiquitous")
        #expect(first.sourceApp == "Clipboard")

        reader.set("break the ice")
        monitor.checkClipboard()
        let second = try #require(monitor.candidate)
        #expect(second.text == "break the ice")
        #expect(second.sourceApp == "Clipboard")
    }

    @Test("Rejects URLs, emails, code snippets, numbers, non-English text, and long paragraphs")
    @MainActor
    func ignoresNonEnglishUrlsAndCode() {
        let invalidSamples = [
            "https://apple.com/ios",
            "www.example.com/news",
            "user@example.com",
            "func lookup(_ query: String) -> Bool { return true }",
            "const x = items.map(i => i.id);",
            "foo_bar_baz",
            "1234567890",
            "這是繁體中文句子",
            "A",
            "This sentence has far too many words to be treated as a quick clipboard word lookup prompt."
        ]

        let reader = StubClipboardReader()
        let monitor = ClipboardLookupMonitor(reader: reader)

        for sample in invalidSamples {
            reader.set(sample)
            monitor.checkClipboard()
            #expect(monitor.candidate == nil, "Expected clipboard monitor to ignore: \(sample)")
        }
    }

    @Test("Avoids re-prompting on dismissed or accepted clipboard content until clipboard changes")
    @MainActor
    func suppressesDuplicatePromptsUntilClipboardChanges() throws {
        let reader = StubClipboardReader(text: "ephemeral")
        let monitor = ClipboardLookupMonitor(reader: reader)

        monitor.checkClipboard()
        #expect(monitor.candidate?.text == "ephemeral")

        monitor.dismissCandidate()
        #expect(monitor.candidate == nil)

        // Checking again with same clipboard content must not re-prompt
        monitor.checkClipboard()
        #expect(monitor.candidate == nil)

        // New clipboard text prompts again
        reader.set("resilient")
        monitor.checkClipboard()
        let accepted = try #require(monitor.acceptCandidate())
        #expect(accepted.text == "resilient")
        #expect(monitor.candidate == nil)

        // Re-checking after accepting must not re-prompt for the same word
        monitor.checkClipboard()
        #expect(monitor.candidate == nil)
    }
}
