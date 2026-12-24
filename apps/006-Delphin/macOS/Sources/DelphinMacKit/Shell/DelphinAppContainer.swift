import AppKit
import Foundation
import SwiftData
import DelphinCore

/// Composition root for the Delphin macOS application.
/// Exposes `lookupCoordinator` and `settingsStore` as primary integration seams for #302 (Global Capture) & #303 (Local OCR).
@MainActor
public final class DelphinAppContainer {
    public let modelContainer: ModelContainer
    public let isCloudSyncEnabled: Bool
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
        self.isCloudSyncEnabled = !inMemory && DelphinModelContainerFactory.hasCloudKitEntitlement()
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
            pronunciationService: pronunciationService,
            customDictionaryRepository: customDictionaryRepository
        )
        self.customDictionaryViewModel = CustomDictionaryViewModel(repository: customDictionaryRepository)
        self.flashcardReviewViewModel = FlashcardReviewViewModel(
            repository: flashcardRepository,
            pronunciationService: pronunciationService
        )

        let customDictVM = self.customDictionaryViewModel
        self.lookupViewModel.onCustomDictionaryUpdated = {
            Task { @MainActor in
                await customDictVM.refresh()
            }
        }

        let flashcardVM = self.flashcardReviewViewModel
        self.panelController = FloatingLookupPanelController(
            viewModel: lookupViewModel,
            settingsStore: settingsStore,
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

    /// Builds the production CloudKit Private Database configuration shared with iOS via `DelphinCore`.
    public static func makeProductionModelConfiguration() -> ModelConfiguration {
        DelphinModelContainerFactory.makeProductionConfiguration()
    }

    /// Unified SwiftData schema combining Flashcards, ContextEntries, ReviewLogs, and CustomDictionaryEntries.
    public static func makeUnifiedModelContainer(inMemory: Bool = false) -> ModelContainer {
        DelphinModelContainerFactory.makeContainerWithFallback(inMemory: inMemory)
    }

    private static func makePipeline(
        proxyURL: URL?,
        customProvider: any CustomDictionaryProviding
    ) -> any DictionaryLookingUp {
        let directFallback = FreeDictionaryDirectClient()
        let enricher: any CloudDictionaryEnriching = if let proxyURL {
            FallbackCloudEnricher(
                primary: CloudDictionaryProxyClient(baseURL: proxyURL),
                fallback: directFallback
            )
        } else {
            directFallback
        }
        if let pipeline = try? DictionaryPipeline.defaultOffline(
            customProvider: customProvider,
            cloudEnricher: enricher,
            sentenceTranslator: FreeSentenceTranslationClient()
        ) {
            return pipeline
        }
        return EmptyFallbackLookup()
    }
}

private struct EmptyFallbackLookup: DictionaryLookingUp {
    func lookup(query: String) async -> DictionaryLookupResult {
        .notFound(query: query, suggestions: [])
    }
}
