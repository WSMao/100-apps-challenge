import Foundation

@MainActor
public final class IOSTargetInserter: TargetInserting {
    private let clipboard: ClipboardAccessing
    private let shouldMirrorToPasteboard: () -> Bool
    private let onQueueForKeyboardInsertion: ((String) -> Bool)?

    public init(
        clipboard: ClipboardAccessing,
        shouldMirrorToPasteboard: @escaping () -> Bool,
        onQueueForKeyboardInsertion: ((String) -> Bool)? = nil
    ) {
        self.clipboard = clipboard
        self.shouldMirrorToPasteboard = shouldMirrorToPasteboard
        self.onQueueForKeyboardInsertion = onQueueForKeyboardInsertion
    }

    public func deliver(structuredOutput: String, restorePreviousClipboard: Bool) async -> DeliveryMode {
        if shouldMirrorToPasteboard() {
            clipboard.writeString(structuredOutput)
        }
        if let onQueueForKeyboardInsertion, onQueueForKeyboardInsertion(structuredOutput) {
            return .pasted
        }
        return .copied
    }
}
