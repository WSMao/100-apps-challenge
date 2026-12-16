import Foundation
import SwiftData
import DelphinCore

/// Shared CloudKit and App Group identifiers and unified SwiftData schema definition
/// for the iOS application and its extensions (#301, #304).
public enum DelphinSyncConfiguration {
    /// CloudKit Private Database container shared across macOS (#300) and iOS (#301).
    public static let cloudKitContainerIdentifier = "iCloud.com.wsmao.delphin"

    /// App Group shared between the iOS host app and Share Sheet / capture extensions (#304).
    public static let appGroupIdentifier = "group.com.wsmao.delphin"

    /// Unified CloudKit-safe SwiftData models persisted in the single private store.
    public static var unifiedModels: [any PersistentModel.Type] {
        FlashcardSchema.models + [CustomDictionaryEntry.self]
    }
}

/// Factory for constructing the unified SwiftData `ModelContainer` with CloudKit Private Database
/// synchronization (production) or isolated in-memory storage (tests and previews).
public enum DelphinSyncContainerFactory {
    /// Builds the unified `Schema` registering `Flashcard`, `ContextEntry`, `ReviewLog`,
    /// and `CustomDictionaryEntry`.
    public static func makeSchema() -> Schema {
        Schema(DelphinSyncConfiguration.unifiedModels)
    }

    /// Builds a `ModelConfiguration` backed by the user's iCloud Private Database with zero login screens.
    public static func makeProductionConfiguration(
        cloudKitContainerIdentifier: String = DelphinSyncConfiguration.cloudKitContainerIdentifier,
        appGroupIdentifier: String? = DelphinSyncConfiguration.appGroupIdentifier
    ) -> ModelConfiguration {
        let schema = makeSchema()
        if let appGroupIdentifier, !appGroupIdentifier.isEmpty {
            return ModelConfiguration(
                "DelphinCloudStore",
                schema: schema,
                isStoredInMemoryOnly: false,
                allowsSave: true,
                groupContainer: .identifier(appGroupIdentifier),
                cloudKitDatabase: .private(cloudKitContainerIdentifier)
            )
        }
        return ModelConfiguration(
            "DelphinCloudStore",
            schema: schema,
            isStoredInMemoryOnly: false,
            allowsSave: true,
            cloudKitDatabase: .private(cloudKitContainerIdentifier)
        )
    }

    /// Constructs the production `ModelContainer` backed by CloudKit Private Database.
    public static func makeProductionContainer(
        cloudKitContainerIdentifier: String = DelphinSyncConfiguration.cloudKitContainerIdentifier,
        appGroupIdentifier: String? = DelphinSyncConfiguration.appGroupIdentifier
    ) throws -> ModelContainer {
        let schema = makeSchema()
        let configuration = makeProductionConfiguration(
            cloudKitContainerIdentifier: cloudKitContainerIdentifier,
            appGroupIdentifier: appGroupIdentifier
        )
        return try ModelContainer(for: schema, configurations: [configuration])
    }

    /// Constructs an isolated in-memory `ModelContainer` with CloudKit disabled for fast deterministic tests.
    public static func makeInMemoryContainer() throws -> ModelContainer {
        let schema = makeSchema()
        let configuration = ModelConfiguration(
            schema: schema,
            isStoredInMemoryOnly: true,
            cloudKitDatabase: .none
        )
        return try ModelContainer(for: schema, configurations: [configuration])
    }
}
