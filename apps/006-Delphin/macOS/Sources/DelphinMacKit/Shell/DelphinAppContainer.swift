import AppKit
import Foundation
import SwiftData
import DelphinCore

/// Composition root for the Delphin macOS application.
/// Exposes `lookupCoordinator` and `settingsStore` as primary integration seams for #302 (Global Capture) & #303 (Local OCR).
@MainActor
public final class DelphinAppContainer {
    public let modelContainer: ModelContainer
    public let settingsStore: DelphinSettingsStore
    public let customDictionaryRepository: CustomDictionaryRepository
    public let flashcardRepository: FlashcardRepository
    public let pronunciationService: PronunciationService

    public let lookupViewModel: LookupPopupViewModel
    public let panelController: FloatingLookupPanelController
    public let lookupCoordinator: LookupPopupCoordinator
    public let captureCoordinator: WordCaptureCoordinator
    public let customDictionaryViewModel: CustomDictionaryViewModel
    public let flashcardReviewViewModel: FlashcardReviewViewModel

    /// Optional hook wired by #303 (Local OCR) to trigger region screenshot OCR from the Menu Bar.
    public var onTriggerRegionOCR: (() -> Void)?

    public init(
        inMemory: Bool = false,
        userDefaults: UserDefaults = .standard
    ) {
        let container = Self.makeUnifiedModelContainer(inMemory: inMemory)
        self.modelContainer = container
        self.settingsStore = DelphinSettingsStore(userDefaults: userDefaults)
        self.customDictionaryRepository = CustomDictionaryRepository(modelContainer: container)
        self.flashcardRepository = FlashcardRepository(modelContainer: container)
        self.pronunciationService = PronunciationService()

        let customProvider = SwiftDataCustomDictionaryProvider(repository: customDictionaryRepository)
        let pipeline = Self.makePipeline(
            proxyURL: settingsStore.cloudProxyURL,
            customProvider: customProvider
        )

        self.lookupViewModel = LookupPopupViewModel(
            dictionaryLookup: pipeline,
            flashcardRepository: flashcardRepository,
            pronunciationService: pronunciationService
        )
        self.customDictionaryViewModel = CustomDictionaryViewModel(repository: customDictionaryRepository)
        self.flashcardReviewViewModel = FlashcardReviewViewModel(
            repository: flashcardRepository,
            pronunciationService: pronunciationService
        )

        let flashcardVM = self.flashcardReviewViewModel
        self.panelController = FloatingLookupPanelController(
            viewModel: lookupViewModel,
            onFlashcardSaved: {
                flashcardVM.refresh()
            }
        )
        self.lookupCoordinator = LookupPopupCoordinator(
            viewModel: lookupViewModel,
            settingsStore: settingsStore,
            panelPresenter: panelController
        )
        self.captureCoordinator = CaptureBootstrap.makeDefaultCaptureCoordinator(
            lookupCoordinator: self.lookupCoordinator,
            settingsStore: self.settingsStore
        )
        self.wireRegionOCR(registerGlobalShortcut: !inMemory)
    }

    /// Rebuilds the 3-tier `DictionaryPipeline` when the user updates the Cloudflare Workers proxy URL.
    public func rebuildDictionaryPipeline(proxyURL: URL?) {
        let customProvider = SwiftDataCustomDictionaryProvider(repository: customDictionaryRepository)
        let pipeline = Self.makePipeline(proxyURL: proxyURL, customProvider: customProvider)
        lookupViewModel.updateDictionaryLookup(pipeline)
    }

    /// Unified SwiftData schema combining Flashcards, ContextEntries, ReviewLogs, and CustomDictionaryEntries.
    public static func makeUnifiedModelContainer(inMemory: Bool = false) -> ModelContainer {
        let models: [any PersistentModel.Type] = FlashcardSchema.models + [CustomDictionaryEntry.self]
        let schema = Schema(models)

        if !inMemory {
            let persistentConfig = ModelConfiguration(
                "DelphinStore",
                schema: schema,
                isStoredInMemoryOnly: false,
                cloudKitDatabase: .automatic
            )
            if let container = try? ModelContainer(for: schema, configurations: [persistentConfig]) {
                return container
            }

            let localFallbackConfig = ModelConfiguration(
                "DelphinLocalStore",
                schema: schema,
                isStoredInMemoryOnly: false,
                cloudKitDatabase: .none
            )
            if let container = try? ModelContainer(for: schema, configurations: [localFallbackConfig]) {
                return container
            }
        }

        let memoryConfig = ModelConfiguration(
            schema: schema,
            isStoredInMemoryOnly: true,
            cloudKitDatabase: .none
        )
        do {
            return try ModelContainer(for: schema, configurations: [memoryConfig])
        } catch {
            fatalError("Failed to initialize Delphin ModelContainer: \(error)")
        }
    }

    private static func makePipeline(
        proxyURL: URL?,
        customProvider: any CustomDictionaryProviding
    ) -> any DictionaryLookingUp {
        if let proxyURL,
           let pipeline = try? DictionaryPipeline.defaultWithCloudProxy(
               baseURL: proxyURL,
               customProvider: customProvider
           ) {
            return pipeline
        }
        if let offlinePipeline = try? DictionaryPipeline.defaultOffline(customProvider: customProvider) {
            return offlinePipeline
        }
        return EmptyFallbackLookup()
    }
}

private struct EmptyFallbackLookup: DictionaryLookingUp {
    func lookup(query: String) async -> DictionaryLookupResult {
        .notFound(query: query, suggestions: [])
    }
}
