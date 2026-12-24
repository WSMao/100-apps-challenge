import Foundation
import Observation
#if os(iOS)
import UIKit
#endif

/// Injectable seam for reading the system clipboard so `ClipboardLookupMonitor` is deterministically testable.
public protocol ClipboardReading: Sendable {
    func currentText() -> String?
    func changeCount() -> Int
}

/// Default system pasteboard reader backed by `UIPasteboard.general` on iOS.
public struct SystemPasteboardReader: ClipboardReading {
    public init() {}

    public func currentText() -> String? {
        #if os(iOS)
        guard UIPasteboard.general.hasStrings else { return nil }
        return UIPasteboard.general.string
        #else
        return nil
        #endif
    }

    public func changeCount() -> Int {
        #if os(iOS)
        return UIPasteboard.general.changeCount
        #else
        return 0
        #endif
    }
}

/// Monitors the clipboard when the app becomes active and surfaces a non-intrusive
/// one-tap lookup candidate when a new English word or short phrase is copied.
@MainActor
@Observable
public final class ClipboardLookupMonitor {
    public static let sourceAppName = "Clipboard"

    public private(set) var candidate: DelphinCaptureRequest?

    private let reader: any ClipboardReading
    private var lastProcessedChangeCount: Int?
    private var suppressedNormalizedTexts: Set<String> = []

    public init(reader: any ClipboardReading = SystemPasteboardReader()) {
        self.reader = reader
    }

    /// Inspects the clipboard and updates `candidate` if a new, valid English word or short phrase is present.
    public func checkClipboard() {
        let currentChangeCount = reader.changeCount()
        if let lastProcessedChangeCount, lastProcessedChangeCount == currentChangeCount {
            return
        }
        self.lastProcessedChangeCount = currentChangeCount

        guard let rawText = reader.currentText(),
              let normalized = Self.extractLookupableEnglishTerm(from: rawText) else {
            candidate = nil
            return
        }

        let dedupKey = normalized.lowercased()
        guard !suppressedNormalizedTexts.contains(dedupKey) else {
            candidate = nil
            return
        }

        candidate = DelphinCaptureRequest(
            text: normalized,
            contextSentence: nil,
            sourceApp: Self.sourceAppName,
            sourceURL: nil
        )
    }

    /// Accepts the current clipboard candidate, suppresses re-prompting for it, and clears the banner.
    public func acceptCandidate() -> DelphinCaptureRequest? {
        guard let current = candidate else { return nil }
        suppressedNormalizedTexts.insert(current.text.lowercased())
        candidate = nil
        return current
    }

    /// Dismisses the current clipboard prompt without looking it up, suppressing future prompts for the same text.
    public func dismissCandidate() {
        if let current = candidate {
            suppressedNormalizedTexts.insert(current.text.lowercased())
        }
        candidate = nil
    }

    /// Validates that a clipboard string is a lookupable English word or short phrase (1–5 words),
    /// rejecting URLs, emails, code snippets, pure numbers, and non-English strings.
    public static func extractLookupableEnglishTerm(from raw: String) -> String? {
        let trimmed = raw
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)

        guard trimmed.count >= 2, trimmed.count <= 60 else { return nil }
        guard !trimmed.contains("\n"), !trimmed.contains("\r") else { return nil }

        let lowered = trimmed.lowercased()

        // Reject URLs and email addresses
        if lowered.hasPrefix("http://") || lowered.hasPrefix("https://") ||
            lowered.hasPrefix("www.") || lowered.hasPrefix("ftp://") ||
            lowered.hasPrefix("mailto:") || lowered.contains("://") ||
            trimmed.contains("@") {
            return nil
        }

        // Reject obvious code / symbol-heavy snippets
        let forbiddenCodeScalars = CharacterSet(charactersIn: "{}[]();=<>/_\\|`~$#^*+:")
        if trimmed.unicodeScalars.contains(where: { forbiddenCodeScalars.contains($0) }) {
            return nil
        }

        // Reject domain-like strings such as "example.com"
        if trimmed.contains(".") {
            return nil
        }

        // Only allow ASCII English letters, spaces, hyphens, and apostrophes
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ -'’")
        guard trimmed.unicodeScalars.allSatisfy({ allowed.contains($0) }) else {
            return nil
        }

        guard let cleaned = ContextSentenceExtractor.cleanCapturedTerm(trimmed),
              cleaned.count >= 2 else {
            return nil
        }

        let words = cleaned.split(separator: " ")
        guard (1...5).contains(words.count) else { return nil }

        // Ensure every token contains at least one ASCII letter
        let asciiLetters = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ")
        guard words.allSatisfy({ token in
            token.unicodeScalars.contains(where: { asciiLetters.contains($0) })
        }) else {
            return nil
        }

        return cleaned
    }
}
