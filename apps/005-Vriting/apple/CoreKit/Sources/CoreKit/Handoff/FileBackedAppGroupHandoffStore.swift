import Foundation

@MainActor
public final class FileBackedAppGroupHandoffStore: AppGroupHandoffStore {
    private struct TimestampEnvelope: Codable {
        let timestamp: TimeInterval
    }

    private struct PromptSelectionOverride: Codable {
        let activePromptID: UUID
        let activePromptName: String
        let updatedAt: Date
    }

    private let directoryURL: URL
    private let fileManager: FileManager
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    public init(containerURL: URL, fileManager: FileManager = .default) throws {
        self.directoryURL = containerURL.appendingPathComponent("VritingHandoff", isDirectory: true)
        self.fileManager = fileManager
        try fileManager.createDirectory(at: directoryURL, withIntermediateDirectories: true)
    }

    public var isAvailable: Bool { true }

    private var snapshotURL: URL { directoryURL.appendingPathComponent("snapshot.json") }
    private var pendingInsertionURL: URL { directoryURL.appendingPathComponent("pending_insertion.json") }
    private var keyboardCommandURL: URL { directoryURL.appendingPathComponent("keyboard_command.json") }
    private var hostHeartbeatURL: URL { directoryURL.appendingPathComponent("host_heartbeat.json") }
    private var keyboardFullAccessURL: URL { directoryURL.appendingPathComponent("keyboard_full_access.json") }
    private var promptOverrideURL: URL { directoryURL.appendingPathComponent("keyboard_prompt_override.json") }

    public var hasConfirmedKeyboardFullAccess: Bool {
        fileManager.fileExists(atPath: keyboardFullAccessURL.path)
    }

    public var hostHeartbeatAt: Date? {
        guard let envelope: TimestampEnvelope = readJSON(TimestampEnvelope.self, from: hostHeartbeatURL) else {
            return nil
        }
        return Date(timeIntervalSince1970: envelope.timestamp)
    }

    public func recordKeyboardFullAccessConfirmed() {
        try? writeJSON(TimestampEnvelope(timestamp: Date().timeIntervalSince1970), to: keyboardFullAccessURL)
    }

    public func loadSnapshot() -> HandoffSnapshot {
        var snapshot = readJSON(HandoffSnapshot.self, from: snapshotURL) ?? .empty
        if let pending: PendingInsertionToken = readJSON(PendingInsertionToken.self, from: pendingInsertionURL) {
            snapshot.pendingInsertion = pending
        }
        if let heartbeat = hostHeartbeatAt {
            snapshot.hostHeartbeatAt = heartbeat
        }
        if let override: PromptSelectionOverride = readJSON(PromptSelectionOverride.self, from: promptOverrideURL),
           override.updatedAt > snapshot.updatedAt {
            snapshot.activePromptID = override.activePromptID
            snapshot.activePromptName = override.activePromptName
            snapshot.updatedAt = override.updatedAt
        }
        return snapshot.bounded()
    }

    public func saveSnapshot(_ snapshot: HandoffSnapshot) throws {
        let bounded = snapshot.bounded()
        if let pending = bounded.pendingInsertion {
            try writeJSON(pending, to: pendingInsertionURL)
        } else {
            removeFileIfPresent(pendingInsertionURL)
        }
        if let heartbeat = bounded.hostHeartbeatAt {
            try? writeJSON(TimestampEnvelope(timestamp: heartbeat.timeIntervalSince1970), to: hostHeartbeatURL)
        }
        var hostOnly = bounded
        hostOnly.pendingInsertion = nil
        try writeJSON(hostOnly, to: snapshotURL)
    }

    public func saveHostStateSnapshot(_ snapshot: HandoffSnapshot) throws {
        var hostOnly = snapshot.bounded()
        hostOnly.pendingInsertion = nil
        try writeJSON(hostOnly, to: snapshotURL)
    }

    public func consumePendingInsertion() -> PendingInsertionToken? {
        guard let token: PendingInsertionToken = readJSON(PendingInsertionToken.self, from: pendingInsertionURL) else {
            return nil
        }
        removeFileIfPresent(pendingInsertionURL)
        return token
    }

    public func recordKeyboardPromptSelection(id: UUID, name: String, updatedAt: Date) throws {
        let override = PromptSelectionOverride(
            activePromptID: id,
            activePromptName: String(name.prefix(64)),
            updatedAt: updatedAt
        )
        try writeJSON(override, to: promptOverrideURL)
    }

    public func enqueueKeyboardCommand(_ command: KeyboardCommand) throws {
        try writeJSON(command, to: keyboardCommandURL)
    }

    public func consumeKeyboardCommand() -> KeyboardCommand? {
        guard let command: KeyboardCommand = readJSON(KeyboardCommand.self, from: keyboardCommandURL) else {
            return nil
        }
        removeFileIfPresent(keyboardCommandURL)
        return command
    }

    public func recordHostHeartbeat(_ date: Date?) {
        if let date {
            try? writeJSON(TimestampEnvelope(timestamp: date.timeIntervalSince1970), to: hostHeartbeatURL)
        } else {
            removeFileIfPresent(hostHeartbeatURL)
        }
    }

    private func readJSON<T: Decodable>(_ type: T.Type, from url: URL) -> T? {
        guard let data = try? Data(contentsOf: url) else {
            return nil
        }
        return try? decoder.decode(T.self, from: data)
    }

    private func writeJSON<T: Encodable>(_ value: T, to url: URL) throws {
        let data: Data
        do {
            data = try encoder.encode(value)
        } catch {
            throw HandoffStoreError.encodingFailed
        }
        try data.write(to: url, options: .atomic)
    }

    private func removeFileIfPresent(_ url: URL) {
        try? fileManager.removeItem(at: url)
    }
}

@MainActor
public enum AppGroupHandoffStoreFactory {
    public static func makeDefault(appGroupIdentifier: String = VritingAppGroup.defaultIdentifier) -> AppGroupHandoffStore {
        if let containerURL = try? VritingAppGroup.resolveContainerURL(identifier: appGroupIdentifier),
           let fileStore = try? FileBackedAppGroupHandoffStore(containerURL: containerURL) {
            return fileStore
        }
        return UserDefaultsAppGroupHandoffStore(appGroupIdentifier: appGroupIdentifier)
    }
}
