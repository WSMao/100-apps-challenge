import CloudKit
import Foundation
import Observation

/// Availability of the device's system Apple ID iCloud account (zero custom login required).
public enum CloudAccountAvailability: Sendable, Equatable {
    case available
    case noAccount
    case restricted
    case temporarilyUnavailable
    case couldNotDetermine(String)
}

/// External boundary seam for querying CloudKit account availability.
public protocol CloudAccountStatusChecking: Sendable {
    func checkAccountAvailability() async -> CloudAccountAvailability
}

/// Production `CloudAccountStatusChecking` backed by `CKContainer`.
public struct CKContainerAccountStatusChecker: CloudAccountStatusChecking {
    private let containerIdentifier: String

    public init(containerIdentifier: String = DelphinSyncConfiguration.cloudKitContainerIdentifier) {
        self.containerIdentifier = containerIdentifier
    }

    public func checkAccountAvailability() async -> CloudAccountAvailability {
        let container = CKContainer(identifier: containerIdentifier)
        do {
            let status = try await container.accountStatus()
            switch status {
            case .available:
                return .available
            case .noAccount:
                return .noAccount
            case .restricted:
                return .restricted
            case .temporarilyUnavailable:
                return .temporarilyUnavailable
            case .couldNotDetermine:
                return .couldNotDetermine("iCloud account status could not be determined.")
            @unknown default:
                return .couldNotDetermine("Unknown iCloud account status.")
            }
        } catch {
            return .couldNotDetermine(error.localizedDescription)
        }
    }
}

/// Observable CloudKit synchronization state presented in the iOS shell.
public enum SyncStatus: Sendable, Equatable {
    case idle
    case syncing
    case synced(Date)
    case unavailable(String)
    case error(String)
}

/// Observable monitor reporting iCloud Private Database sync state without gating local usage.
@MainActor
@Observable
public final class SyncStatusMonitor {
    public private(set) var status: SyncStatus = .idle
    public private(set) var lastSyncedAt: Date?
    public private(set) var isCloudSyncEnabled: Bool = false

    private let accountChecker: any CloudAccountStatusChecking

    public init(accountChecker: any CloudAccountStatusChecking = CKContainerAccountStatusChecker()) {
        self.accountChecker = accountChecker
    }

    /// Refreshes iCloud account availability using the device's system Apple ID.
    public func refreshAccountStatus() async {
        let availability = await accountChecker.checkAccountAvailability()
        switch availability {
        case .available:
            isCloudSyncEnabled = true
            if case .unavailable = status {
                status = .idle
            }
        case .noAccount:
            isCloudSyncEnabled = false
            status = .unavailable("尚未登入 iCloud，資料將儲存在本機")
        case .restricted:
            isCloudSyncEnabled = false
            status = .unavailable("iCloud 存取受限，資料將儲存在本機")
        case .temporarilyUnavailable:
            isCloudSyncEnabled = false
            status = .unavailable("iCloud 暫時無法使用，稍後自動重試")
        case .couldNotDetermine(let reason):
            isCloudSyncEnabled = false
            status = .unavailable(reason)
        }
    }

    public func markSyncStarted() {
        status = .syncing
    }

    public func markSyncCompleted(at date: Date = Date()) {
        lastSyncedAt = date
        status = .synced(date)
    }

    public func markSyncFailed(_ message: String) {
        status = .error(message)
    }
}
