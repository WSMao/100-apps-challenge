import Foundation

public struct ClipboardSnapshot: Equatable, Sendable {
    public let items: [[String: Data]]

    public init(items: [[String: Data]]) {
        self.items = items
    }
}

@MainActor
public protocol ClipboardAccessing: AnyObject {
    var changeCount: Int { get }
    func snapshot() -> ClipboardSnapshot
    func writeString(_ text: String)
    func restore(_ snapshot: ClipboardSnapshot)
}

@MainActor
public protocol AccessibilityFocusDetecting: AnyObject {
    func hasEditableTextFocus() -> Bool
}

@MainActor
public protocol PasteEventSimulating: AnyObject {
    func sendPasteCommand()
}

@MainActor
public protocol TargetInserting: AnyObject {
    func deliver(structuredOutput: String, restorePreviousClipboard: Bool) async -> DeliveryMode
}

@MainActor
public final class TargetInsertionService: TargetInserting {
    private let focusDetector: AccessibilityFocusDetecting
    private let clipboard: ClipboardAccessing
    private let pasteSimulator: PasteEventSimulating
    private let restoreDelayNanoseconds: UInt64
    private let onBeforeRestoreDelay: (@MainActor () -> Void)?

    public init(
        focusDetector: AccessibilityFocusDetecting,
        clipboard: ClipboardAccessing,
        pasteSimulator: PasteEventSimulating,
        restoreDelayNanoseconds: UInt64 = 180_000_000,
        onBeforeRestoreDelay: (@MainActor () -> Void)? = nil
    ) {
        self.focusDetector = focusDetector
        self.clipboard = clipboard
        self.pasteSimulator = pasteSimulator
        self.restoreDelayNanoseconds = restoreDelayNanoseconds
        self.onBeforeRestoreDelay = onBeforeRestoreDelay
    }

    public func deliver(structuredOutput: String, restorePreviousClipboard: Bool) async -> DeliveryMode {
        let hasFocus = focusDetector.hasEditableTextFocus()

        guard hasFocus else {
            clipboard.writeString(structuredOutput)
            return .copied
        }

        let previousSnapshot = restorePreviousClipboard ? clipboard.snapshot() : nil
        clipboard.writeString(structuredOutput)
        let changeCountAfterWrite = clipboard.changeCount
        pasteSimulator.sendPasteCommand()

        if let previousSnapshot {
            onBeforeRestoreDelay?()
            if restoreDelayNanoseconds > 0 {
                try? await Task.sleep(nanoseconds: restoreDelayNanoseconds)
            }
            if clipboard.changeCount == changeCountAfterWrite {
                clipboard.restore(previousSnapshot)
            }
        }

        return .pasted
    }
}
