import Foundation
import SwiftData
import DelphinCore

/// Shared CloudKit and App Group identifiers and unified SwiftData schema definition
/// for the iOS application and its extensions (#301, #304), backed by `DelphinCore`.
public enum DelphinSyncConfiguration {
    /// CloudKit Private Database container shared across macOS (#300) and iOS (#301).
    public static let cloudKitContainerIdentifier = DelphinCloudConfiguration.cloudKitContainerIdentifier

    /// Unified SwiftData persistent store name shared across macOS and iOS.
    public static let storeName = DelphinCloudConfiguration.storeName

    /// App Group shared between the iOS host app and Share Sheet / capture extensions (#304).
    public static let appGroupIdentifier = DelphinCloudConfiguration.appGroupIdentifier

    /// Unified CloudKit-safe SwiftData models persisted in the single private store.
    public static var unifiedModels: [any PersistentModel.Type] {
        DelphinCloudConfiguration.unifiedModels
    }
}

/// Factory for constructing the unified SwiftData `ModelContainer` with CloudKit Private Database
/// synchronization (production) or isolated in-memory storage (tests and previews).
/// Delegates directly to `DelphinCore.DelphinModelContainerFactory`.
public enum DelphinSyncContainerFactory {
    /// Builds the unified `Schema` registering `Flashcard`, `ContextEntry`, `ReviewLog`,
    /// and `CustomDictionaryEntry`.
    public static func makeSchema() -> Schema {
        DelphinModelContainerFactory.makeSchema()
    }

    /// Builds a `ModelConfiguration` backed by the user's iCloud Private Database with zero login screens.
    public static func makeProductionConfiguration(
        cloudKitContainerIdentifier: String = DelphinSyncConfiguration.cloudKitContainerIdentifier,
        appGroupIdentifier: String? = DelphinSyncConfiguration.appGroupIdentifier
    ) -> ModelConfiguration {
        DelphinModelContainerFactory.makeProductionConfiguration(
            cloudKitContainerIdentifier: cloudKitContainerIdentifier,
            storeName: DelphinSyncConfiguration.storeName,
            appGroupIdentifier: appGroupIdentifier
        )
    }

    /// Constructs the production `ModelContainer` backed by CloudKit Private Database.
    public static func makeProductionContainer(
        cloudKitContainerIdentifier: String = DelphinSyncConfiguration.cloudKitContainerIdentifier,
        appGroupIdentifier: String? = DelphinSyncConfiguration.appGroupIdentifier
    ) throws -> ModelContainer {
        try DelphinModelContainerFactory.makeProductionContainer(
            cloudKitContainerIdentifier: cloudKitContainerIdentifier,
            storeName: DelphinSyncConfiguration.storeName,
            appGroupIdentifier: appGroupIdentifier
        )
    }

    /// Constructs an isolated in-memory `ModelContainer` with CloudKit disabled for fast deterministic tests.
    public static func makeInMemoryContainer() throws -> ModelContainer {
        try DelphinModelContainerFactory.makeInMemoryContainer()
    }
}
