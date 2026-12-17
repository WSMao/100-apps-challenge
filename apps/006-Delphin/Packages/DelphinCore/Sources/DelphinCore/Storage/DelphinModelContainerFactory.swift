import Foundation
import SwiftData
#if os(macOS)
import Security
#endif

/// Unified CloudKit & SwiftData configuration shared across macOS and iOS so both platforms
/// synchronize against the exact same iCloud Private Database container and store name.
public enum DelphinCloudConfiguration {
    /// CloudKit Private Database container shared across macOS and iOS.
    public static let cloudKitContainerIdentifier = "iCloud.com.wsmao.delphin"

    /// Unified SwiftData persistent store name shared across macOS and iOS.
    public static let storeName = "DelphinCloudStore"

    /// App Group shared between the iOS host app and Share Sheet / capture extensions.
    public static let appGroupIdentifier = "group.com.wsmao.delphin"

    /// Unified CloudKit-safe SwiftData models persisted in the single private store.
    public static var unifiedModels: [any PersistentModel.Type] {
        [
            Flashcard.self,
            ContextEntry.self,
            ReviewLog.self,
            CustomDictionaryEntry.self
        ]
    }
}

/// Shared factory constructing the unified SwiftData `ModelContainer` backed by the user's
/// CloudKit Private Database (production) or isolated in-memory storage (tests and previews).
public enum DelphinModelContainerFactory {
    /// Builds the unified `Schema` registering `Flashcard`, `ContextEntry`, `ReviewLog`,
    /// and `CustomDictionaryEntry`.
    public static func makeSchema() -> Schema {
        Schema(DelphinCloudConfiguration.unifiedModels)
    }

    /// Builds a `ModelConfiguration` targeting the shared iCloud Private Database container.
    public static func makeProductionConfiguration(
        cloudKitContainerIdentifier: String = DelphinCloudConfiguration.cloudKitContainerIdentifier,
        storeName: String = DelphinCloudConfiguration.storeName,
        appGroupIdentifier: String? = nil
    ) -> ModelConfiguration {
        let schema = makeSchema()
        if let appGroupIdentifier, !appGroupIdentifier.isEmpty {
            return ModelConfiguration(
                storeName,
                schema: schema,
                isStoredInMemoryOnly: false,
                allowsSave: true,
                groupContainer: .identifier(appGroupIdentifier),
                cloudKitDatabase: .private(cloudKitContainerIdentifier)
            )
        }
        return ModelConfiguration(
            storeName,
            schema: schema,
            isStoredInMemoryOnly: false,
            allowsSave: true,
            cloudKitDatabase: .private(cloudKitContainerIdentifier)
        )
    }

    /// Constructs the production `ModelContainer` backed by CloudKit Private Database.
    public static func makeProductionContainer(
        cloudKitContainerIdentifier: String = DelphinCloudConfiguration.cloudKitContainerIdentifier,
        storeName: String = DelphinCloudConfiguration.storeName,
        appGroupIdentifier: String? = nil
    ) throws -> ModelContainer {
        let schema = makeSchema()
        let configuration = makeProductionConfiguration(
            cloudKitContainerIdentifier: cloudKitContainerIdentifier,
            storeName: storeName,
            appGroupIdentifier: appGroupIdentifier
        )
        return try ModelContainer(for: schema, configurations: [configuration])
    }

    /// Constructs an isolated in-memory `ModelContainer` with CloudKit disabled for deterministic tests.
    public static func makeInMemoryContainer() throws -> ModelContainer {
        let schema = makeSchema()
        let configuration = ModelConfiguration(
            schema: schema,
            isStoredInMemoryOnly: true,
            cloudKitDatabase: .none
        )
        return try ModelContainer(for: schema, configurations: [configuration])
    }

    /// Checks whether the running process carries the `com.apple.developer.icloud-container-identifiers`
    /// entitlement for the target CloudKit container.
    ///
    /// Unsigned SwiftPM binaries (e.g., `swift run DelphinMac`) lack embedded CloudKit entitlements;
    /// calling `CKContainer` without this entitlement causes `CloudKit.framework` to abort with `SIGTRAP`.
    public static func hasCloudKitEntitlement(
        for containerIdentifier: String = DelphinCloudConfiguration.cloudKitContainerIdentifier
    ) -> Bool {
        #if os(macOS)
        guard let task = SecTaskCreateFromSelf(nil) else {
            return false
        }
        guard let rawValue = SecTaskCopyValueForEntitlement(
            task,
            "com.apple.developer.icloud-container-identifiers" as CFString,
            nil
        ) else {
            return false
        }
        if let containers = rawValue as? [String] {
            return containers.contains(containerIdentifier)
        }
        return false
        #else
        return Bundle.main.bundlePath.hasSuffix(".app")
        #endif
    }

    /// Selects the CloudKit Private Database configuration when the binary is entitled,
    /// or falls back to a local on-disk SwiftData store (`cloudKitDatabase: .none`) when unsigned.
    public static func makePreferredDiskConfiguration(
        cloudKitContainerIdentifier: String = DelphinCloudConfiguration.cloudKitContainerIdentifier,
        storeName: String = DelphinCloudConfiguration.storeName,
        appGroupIdentifier: String? = nil,
        isCloudKitEntitled: (String) -> Bool = Self.hasCloudKitEntitlement(for:)
    ) -> ModelConfiguration {
        if isCloudKitEntitled(cloudKitContainerIdentifier) {
            return makeProductionConfiguration(
                cloudKitContainerIdentifier: cloudKitContainerIdentifier,
                storeName: storeName,
                appGroupIdentifier: appGroupIdentifier
            )
        }
        return ModelConfiguration(
            "DelphinLocalStore",
            schema: makeSchema(),
            isStoredInMemoryOnly: false,
            allowsSave: true,
            cloudKitDatabase: .none
        )
    }

    /// Constructs a `ModelContainer` with graceful degradation:
    /// CloudKit Private Database (only when entitled) -> local on-disk fallback -> in-memory fallback.
    public static func makeContainerWithFallback(
        inMemory: Bool = false,
        cloudKitContainerIdentifier: String = DelphinCloudConfiguration.cloudKitContainerIdentifier,
        storeName: String = DelphinCloudConfiguration.storeName,
        appGroupIdentifier: String? = nil,
        isCloudKitEntitled: (String) -> Bool = Self.hasCloudKitEntitlement(for:)
    ) -> ModelContainer {
        let schema = makeSchema()

        if !inMemory {
            let preferredConfig = makePreferredDiskConfiguration(
                cloudKitContainerIdentifier: cloudKitContainerIdentifier,
                storeName: storeName,
                appGroupIdentifier: appGroupIdentifier,
                isCloudKitEntitled: isCloudKitEntitled
            )
            if let preferredContainer = try? ModelContainer(for: schema, configurations: [preferredConfig]) {
                return preferredContainer
            }

            let localFallbackConfig = ModelConfiguration(
                "DelphinLocalStore",
                schema: schema,
                isStoredInMemoryOnly: false,
                cloudKitDatabase: .none
            )
            if let localContainer = try? ModelContainer(for: schema, configurations: [localFallbackConfig]) {
                return localContainer
            }
        }

        do {
            return try makeInMemoryContainer()
        } catch {
            fatalError("Failed to initialize Delphin ModelContainer: \(error)")
        }
    }
}
