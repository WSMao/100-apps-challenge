import Foundation
import Testing
@testable import CoreKit

@MainActor
private final class FakeFocusDetector: AccessibilityFocusDetecting {
    var hasFocus: Bool
    init(hasFocus: Bool) { self.hasFocus = hasFocus }
    func hasEditableTextFocus() -> Bool { hasFocus }
}

@MainActor
private final class FakeClipboard: ClipboardAccessing {
    var currentString: String?
    var snapshotData: ClipboardSnapshot?
    private(set) var changeCount: Int = 0
    private(set) var restoreCount: Int = 0

    init(initial: String? = nil) {
        self.currentString = initial
        if let initial {
            self.snapshotData = ClipboardSnapshot(items: [["public.utf8-plain-text": Data(initial.utf8)]])
        }
    }

    func snapshot() -> ClipboardSnapshot {
        snapshotData ?? ClipboardSnapshot(items: [])
    }

    func writeString(_ text: String) {
        currentString = text
        snapshotData = ClipboardSnapshot(items: [["public.utf8-plain-text": Data(text.utf8)]])
        changeCount += 1
    }

    func restore(_ snapshot: ClipboardSnapshot) {
        restoreCount += 1
        snapshotData = snapshot
        if let data = snapshot.items.first?["public.utf8-plain-text"] {
            currentString = String(data: data, encoding: .utf8)
        } else {
            currentString = nil
        }
        changeCount += 1
    }

    func simulateExternalCopy(_ text: String) {
        writeString(text)
    }
}

@MainActor
private final class FakePasteSimulator: PasteEventSimulating {
    private(set) var pasteCallCount = 0
    func sendPasteCommand() {
        pasteCallCount += 1
    }
}

@Suite("Slice 3 — TargetInsertionService (Cursor Paste & Clipboard Preservation)")
@MainActor
struct TargetInsertionServiceTests {
    @Test("pastes at cursor focus and keeps Structured Output in clipboard by default")
    func pastesAndKeepsClipboardByDefault() async {
        let focus = FakeFocusDetector(hasFocus: true)
        let clipboard = FakeClipboard(initial: "previous clipboard")
        let paster = FakePasteSimulator()
        let service = TargetInsertionService(
            focusDetector: focus,
            clipboard: clipboard,
            pasteSimulator: paster,
            restoreDelayNanoseconds: 0
        )

        let mode = await service.deliver(structuredOutput: "New structured text", restorePreviousClipboard: false)

        #expect(mode == .pasted)
        #expect(paster.pasteCallCount == 1)
        #expect(clipboard.currentString == "New structured text")
        #expect(clipboard.restoreCount == 0)
    }

    @Test("pastes at cursor focus and restores previous clipboard when opt-in setting is enabled")
    func pastesAndRestoresPreviousClipboardWhenEnabled() async {
        let focus = FakeFocusDetector(hasFocus: true)
        let clipboard = FakeClipboard(initial: "original secret snippet")
        let paster = FakePasteSimulator()
        let service = TargetInsertionService(
            focusDetector: focus,
            clipboard: clipboard,
            pasteSimulator: paster,
            restoreDelayNanoseconds: 0
        )

        let mode = await service.deliver(structuredOutput: "Dictated text", restorePreviousClipboard: true)

        #expect(mode == .pasted)
        #expect(paster.pasteCallCount == 1)
        #expect(clipboard.restoreCount == 1)
        #expect(clipboard.currentString == "original secret snippet")
    }

    @Test("falls back to copying to clipboard without Cmd+V when no editable text focus exists")
    func fallsBackToClipboardWhenNoFocus() async {
        let focus = FakeFocusDetector(hasFocus: false)
        let clipboard = FakeClipboard(initial: "old item")
        let paster = FakePasteSimulator()
        let service = TargetInsertionService(
            focusDetector: focus,
            clipboard: clipboard,
            pasteSimulator: paster,
            restoreDelayNanoseconds: 0
        )

        // Even with restorePreviousClipboard == true, fallback copy MUST keep the Structured Output in clipboard.
        let mode = await service.deliver(structuredOutput: "Dictated fallback text", restorePreviousClipboard: true)

        #expect(mode == .copied)
        #expect(paster.pasteCallCount == 0)
        #expect(clipboard.restoreCount == 0)
        #expect(clipboard.currentString == "Dictated fallback text")
    }

    @Test("does not overwrite newer external clipboard content during delayed restore")
    func skipsRestoreIfClipboardChangedExternally() async {
        let focus = FakeFocusDetector(hasFocus: true)
        let clipboard = FakeClipboard(initial: "old item")
        let paster = FakePasteSimulator()
        let service = TargetInsertionService(
            focusDetector: focus,
            clipboard: clipboard,
            pasteSimulator: paster,
            restoreDelayNanoseconds: 10_000_000,
            onBeforeRestoreDelay: {
                clipboard.simulateExternalCopy("user copied something else")
            }
        )

        let mode = await service.deliver(structuredOutput: "Dictated text", restorePreviousClipboard: true)

        #expect(mode == .pasted)
        #expect(clipboard.restoreCount == 0)
        #expect(clipboard.currentString == "user copied something else")
    }
}
