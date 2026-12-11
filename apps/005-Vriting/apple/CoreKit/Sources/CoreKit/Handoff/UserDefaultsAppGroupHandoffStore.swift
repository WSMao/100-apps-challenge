import Foundation

@MainActor
public final class UserDefaultsAppGroupHandoffStore: AppGroupHandoffStore {
    public static let snapshotStorageKey = "vriting.handoff.snapshot.v1"
    public static let keyboardFullAccessHeartbeatKey = "vriting.handoff.keyboardFullAccessAt.v1"
    public static let keyboardCommandStorageKey = "vriting.handoff.keyboardCommand.v1"
    public static let hostHeartbeatStorageKey = "vriting.handoff.hostHeartbeatAt.v1"

    private let userDefaults: UserDefaults?
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    public init(appGroupIdentifier: String = VritingAppGroup.defaultIdentifier) {
        self.userDefaults = UserDefaults(suiteName: appGroupIdentifier)
    }

    public init(userDefaults: UserDefaults?) {
        self.userDefaults = userDefaults
    }

    public var isAvailable: Bool {
        userDefaults != nil
    }

    public var hasConfirmedKeyboardFullAccess: Bool {
        guard let userDefaults else { return false }
        return userDefaults.object(forKey: Self.keyboardFullAccessHeartbeatKey) != nil
    }

    public func recordKeyboardFullAccessConfirmed() {
        guard let userDefaults else { return }
        userDefaults.set(Date().timeIntervalSince1970, forKey: Self.keyboardFullAccessHeartbeatKey)
    }

    public func loadSnapshot() -> HandoffSnapshot {
        guard let userDefaults,
              let data = userDefaults.data(forKey: Self.snapshotStorageKey),
              let decoded = try? decoder.decode(HandoffSnapshot.self, from: data)
        else {
            return .empty
        }
        return decoded.bounded()
    }

    public func saveSnapshot(_ snapshot: HandoffSnapshot) throws {
        guard let userDefaults else {
            throw HandoffStoreError.appGroupUnavailable
        }
        guard let data = try? encoder.encode(snapshot.bounded()) else {
            throw HandoffStoreError.encodingFailed
        }
        userDefaults.set(data, forKey: Self.snapshotStorageKey)
    }

    public func consumePendingInsertion() -> PendingInsertionToken? {
        guard isAvailable else { return nil }
        var snapshot = loadSnapshot()
        guard let token = snapshot.pendingInsertion else {
            return nil
        }
        snapshot.pendingInsertion = nil
        snapshot.updatedAt = Date()
        try? saveSnapshot(snapshot)
        return token
    }

    public var hostHeartbeatAt: Date? {
        guard let userDefaults,
              let interval = userDefaults.object(forKey: Self.hostHeartbeatStorageKey) as? TimeInterval
        else {
            return nil
        }
        return Date(timeIntervalSince1970: interval)
    }

    public func recordHostHeartbeat(_ date: Date?) {
        guard let userDefaults else { return }
        if let date {
            userDefaults.set(date.timeIntervalSince1970, forKey: Self.hostHeartbeatStorageKey)
        } else {
            userDefaults.removeObject(forKey: Self.hostHeartbeatStorageKey)
        }
    }

    public func enqueueKeyboardCommand(_ command: KeyboardCommand) throws {
        guard let userDefaults else {
            throw HandoffStoreError.appGroupUnavailable
        }
        guard let data = try? encoder.encode(command) else {
            throw HandoffStoreError.encodingFailed
        }
        userDefaults.set(data, forKey: Self.keyboardCommandStorageKey)
    }

    public func consumeKeyboardCommand() -> KeyboardCommand? {
        guard let userDefaults,
              let data = userDefaults.data(forKey: Self.keyboardCommandStorageKey),
              let command = try? decoder.decode(KeyboardCommand.self, from: data)
        else {
            return nil
        }
        userDefaults.removeObject(forKey: Self.keyboardCommandStorageKey)
        return command
    }
}
