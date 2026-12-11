import Foundation

public enum AppGroupContainerError: Error, Equatable, LocalizedError, Sendable {
    case containerUnavailable(identifier: String)

    public var errorDescription: String? {
        switch self {
        case let .containerUnavailable(identifier):
            return "Shared App Group container '\(identifier)' is unavailable. Verify App Group entitlements and Full Access settings."
        }
    }
}

public enum VritingAppGroup {
    public static let defaultIdentifier = "group.com.wsmao.vriting"
    public static let urlScheme = "vriting"
    public static let darwinNotificationName = "com.wsmao.vriting.handoff.updated"
    public static let hostToKeyboardNotificationName = darwinNotificationName
    public static let keyboardToHostNotificationName = "com.wsmao.vriting.handoff.keyboard.updated"

    public static func resolveContainerURL(
        identifier: String = defaultIdentifier,
        fileManager: FileManager = .default
    ) throws -> URL {
        try resolveContainerURL(identifier: identifier) { groupID in
            fileManager.containerURL(forSecurityApplicationGroupIdentifier: groupID)
        }
    }

    public static func resolveContainerURL(
        identifier: String = defaultIdentifier,
        locator: (String) -> URL?
    ) throws -> URL {
        guard let containerURL = locator(identifier) else {
            throw AppGroupContainerError.containerUnavailable(identifier: identifier)
        }
        return containerURL
    }
}
