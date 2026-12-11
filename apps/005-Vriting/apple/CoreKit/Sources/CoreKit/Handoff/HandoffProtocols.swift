import Foundation

public enum HandoffStoreError: Error, Equatable, LocalizedError, Sendable {
    case appGroupUnavailable
    case encodingFailed

    public var errorDescription: String? {
        switch self {
        case .appGroupUnavailable:
            return "App Group storage is unavailable. Enable Allow Full Access for the Vriting keyboard in iOS Settings."
        case .encodingFailed:
            return "Failed to serialize handoff snapshot."
        }
    }
}

@MainActor
public protocol AppGroupHandoffStore: AnyObject {
    var isAvailable: Bool { get }
    var hasConfirmedKeyboardFullAccess: Bool { get }
    var hostHeartbeatAt: Date? { get }
    func loadSnapshot() -> HandoffSnapshot
    func saveSnapshot(_ snapshot: HandoffSnapshot) throws
    func consumePendingInsertion() -> PendingInsertionToken?
    func recordKeyboardFullAccessConfirmed()
    func enqueueKeyboardCommand(_ command: KeyboardCommand) throws
    func consumeKeyboardCommand() -> KeyboardCommand?
    func recordHostHeartbeat(_ date: Date?)
}

public extension AppGroupHandoffStore {
    var hasConfirmedKeyboardFullAccess: Bool { false }
    var hostHeartbeatAt: Date? { nil }
    func recordKeyboardFullAccessConfirmed() {}
    func enqueueKeyboardCommand(_ command: KeyboardCommand) throws {}
    func consumeKeyboardCommand() -> KeyboardCommand? { nil }
    func recordHostHeartbeat(_ date: Date?) {}
}

@MainActor
public protocol TextDocumentInserting: AnyObject {
    func insertText(_ text: String)
    func deleteBackward()
}

@MainActor
public protocol URLOpening: AnyObject {
    @discardableResult
    func open(_ url: URL) -> Bool
}

@MainActor
public protocol CrossProcessNotifying: AnyObject {
    func postNotification()
    func startObserving(_ handler: @escaping @MainActor () -> Void)
    func stopObserving()
}
