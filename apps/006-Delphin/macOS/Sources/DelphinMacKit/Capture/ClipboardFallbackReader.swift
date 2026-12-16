import AppKit
import CoreGraphics
import Foundation

/// Seam abstracting clipboard fallback capture when an application does not expose Accessibility selected text.
@MainActor
public protocol ClipboardFallbackReading: Sendable {
    func captureSelectedTextViaClipboard() async -> String?
}

/// Low-level pasteboard seam enabling deterministic unit testing of snapshot/restore behavior.
@MainActor
public protocol PasteboardAccessing: AnyObject {
    var changeCount: Int { get }
    func snapshotItems() -> [[NSPasteboard.PasteboardType: Data]]
    func restoreItems(_ snapshot: [[NSPasteboard.PasteboardType: Data]])
    func readString() -> String?
}

/// Live `NSPasteboard.general` adapter preserving all pasteboard item types and payloads.
@MainActor
public final class SystemPasteboardAdapter: PasteboardAccessing {
    private let pasteboard: NSPasteboard

    public init(pasteboard: NSPasteboard = .general) {
        self.pasteboard = pasteboard
    }

    public var changeCount: Int {
        pasteboard.changeCount
    }

    public func snapshotItems() -> [[NSPasteboard.PasteboardType: Data]] {
        guard let pasteboardItems = pasteboard.pasteboardItems else { return [] }
        return pasteboardItems.compactMap { item in
            var entry: [NSPasteboard.PasteboardType: Data] = [:]
            for type in item.types {
                if let data = item.data(forType: type) {
                    entry[type] = data
                }
            }
            return entry.isEmpty ? nil : entry
        }
    }

    public func restoreItems(_ snapshot: [[NSPasteboard.PasteboardType: Data]]) {
        pasteboard.clearContents()
        guard !snapshot.isEmpty else { return }
        let items: [NSPasteboardItem] = snapshot.map { dict in
            let item = NSPasteboardItem()
            for (type, data) in dict {
                item.setData(data, forType: type)
            }
            return item
        }
        pasteboard.writeObjects(items)
    }

    public func readString() -> String? {
        pasteboard.string(forType: .string)
    }
}

/// Live clipboard fallback that snapshots the user's pasteboard, synthesizes `Cmd+C`,
/// waits briefly for the frontmost app to populate the clipboard, and restores the original pasteboard contents.
@MainActor
public final class LiveClipboardFallbackReader: ClipboardFallbackReading {
    private let pasteboard: any PasteboardAccessing
    private let synthesizeCopy: @MainActor () -> Void
    private let pollIntervalNanoseconds: UInt64
    private let maxPollAttempts: Int

    public init(
        pasteboard: (any PasteboardAccessing)? = nil,
        synthesizeCopy: (@MainActor () -> Void)? = nil,
        pollIntervalNanoseconds: UInt64 = 20_000_000,
        maxPollAttempts: Int = 8
    ) {
        self.pasteboard = pasteboard ?? SystemPasteboardAdapter()
        self.synthesizeCopy = synthesizeCopy ?? Self.postCommandC
        self.pollIntervalNanoseconds = pollIntervalNanoseconds
        self.maxPollAttempts = max(1, maxPollAttempts)
    }

    public func captureSelectedTextViaClipboard() async -> String? {
        let originalSnapshot = pasteboard.snapshotItems()
        let initialChangeCount = pasteboard.changeCount

        synthesizeCopy()

        var didUpdate = false
        for _ in 0..<maxPollAttempts {
            if pasteboard.changeCount != initialChangeCount {
                didUpdate = true
                break
            }
            try? await Task.sleep(nanoseconds: pollIntervalNanoseconds)
            if pasteboard.changeCount != initialChangeCount {
                didUpdate = true
                break
            }
        }

        guard didUpdate else {
            return nil
        }

        let rawCopied = pasteboard.readString()
        pasteboard.restoreItems(originalSnapshot)

        guard let rawCopied else { return nil }
        let normalized = SentenceContextExtractor.normalizeWhitespace(rawCopied)
        return normalized.isEmpty ? nil : normalized
    }

    /// Synthesizes a hardware-level `Cmd+C` (`kVK_ANSI_C` = 8) key down + key up event pair.
    public static func postCommandC() {
        let keyCodeC: CGKeyCode = 8
        guard let source = CGEventSource(stateID: .hidSystemState),
              let keyDown = CGEvent(keyboardEventSource: source, virtualKey: keyCodeC, keyDown: true),
              let keyUp = CGEvent(keyboardEventSource: source, virtualKey: keyCodeC, keyDown: false) else {
            return
        }
        keyDown.flags = .maskCommand
        keyUp.flags = .maskCommand
        keyDown.post(tap: .cghidEventTap)
        keyUp.post(tap: .cghidEventTap)
    }
}
