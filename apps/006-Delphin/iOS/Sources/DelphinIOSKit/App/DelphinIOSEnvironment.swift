import Foundation
import Observation
import SwiftData
import DelphinCore

/// Top-level navigation tabs for the iOS 18+ application shell.
public enum DelphinIOSTab: Hashable, Sendable {
    case lookup
    case reader
    case review
    case customDictionary
}

/// Capture payload handoff seam for #304 (Share Sheet, Clipboard detector, Live Text OCR, PDF & Web Reader).
public struct DelphinCaptureRequest: Sendable, Equatable, Hashable, Codable {
    public let text: String
    public let contextSentence: String?
    public let sourceApp: String?
    public let sourceURL: String?

    public init(
        text: String,
        contextSentence: String? = nil,
        sourceApp: String? = nil,
        sourceURL: String? = nil
    ) {
        self.text = text
        self.contextSentence = contextSentence
        self.sourceApp = sourceApp
        self.sourceURL = sourceURL
    }
}

/// Composition root wiring the unified CloudKit-ready SwiftData container, `DelphinCore` services,
/// `SyncStatusMonitor`, and all three iOS feature ViewModels with zero login screens.
@MainActor
@Observable
public final class DelphinIOSEnvironment {
    public let modelContainer: ModelContainer
    public let flashcardRepository: FlashcardRepository
    public let customDictionaryRepository: CustomDictionaryRepository
    public let dictionaryPipeline: DictionaryPipeline
    public let pronunciationService: PronunciationService
    public let syncStatusMonitor: SyncStatusMonitor

    public let lookupViewModel: IOSLookupViewModel
    public let reviewViewModel: IOSReviewViewModel
    public let customDictionaryViewModel: IOSCustomDictionaryViewModel
    public let clipboardMonitor: ClipboardLookupMonitor
    public let photoOCRCoordinator: PhotoOCRCoordinator
    public let pdfReaderViewModel: PDFReaderViewModel
    public let webReaderViewModel: WebReaderViewModel
    public let handoffStore: CaptureHandoffStore

    public var selectedTab: DelphinIOSTab = .lookup

    public init(
        modelContainer: ModelContainer,
        dictionaryPipeline: DictionaryPipeline,
        pronunciationService: PronunciationService = PronunciationService(),
        syncStatusMonitor: SyncStatusMonitor = SyncStatusMonitor(),
        clipboardReader: any ClipboardReading = SystemPasteboardReader(),
        imageTextRecognizer: any ImageTextRecognizing = VisionImageTextRecognizer(),
        handoffStore: CaptureHandoffStore = CaptureHandoffStore(),
        clock: @escaping @Sendable () -> Date = { Date() }
    ) {
        self.modelContainer = modelContainer
        let flashcardRepo = FlashcardRepository(modelContainer: modelContainer)
        let customRepo = CustomDictionaryRepository(modelContainer: modelContainer)

        self.flashcardRepository = flashcardRepo
        self.customDictionaryRepository = customRepo
        self.dictionaryPipeline = dictionaryPipeline
        self.pronunciationService = pronunciationService
        self.syncStatusMonitor = syncStatusMonitor

        self.lookupViewModel = IOSLookupViewModel(
            pipeline: dictionaryPipeline,
            flashcardRepository: flashcardRepo,
            pronunciationService: pronunciationService
        )
        self.reviewViewModel = IOSReviewViewModel(
            flashcardRepository: flashcardRepo,
            pronunciationService: pronunciationService,
            clock: clock
        )
        self.customDictionaryViewModel = IOSCustomDictionaryViewModel(
            repository: customRepo
        )
        self.clipboardMonitor = ClipboardLookupMonitor(reader: clipboardReader)
        self.photoOCRCoordinator = PhotoOCRCoordinator(recognizer: imageTextRecognizer)
        self.pdfReaderViewModel = PDFReaderViewModel()
        self.webReaderViewModel = WebReaderViewModel()
        self.handoffStore = handoffStore
    }

    /// Creates the production iOS environment backed by CloudKit Private Database + bundled offline SQLite dictionary
    /// and zero-config Cloudflare Workers proxy enrichment (degrading gracefully to offline when unreachable).
    public static func live(
        cloudProxyBaseURL: URL? = DelphinProxyDefaults.resolvedBaseURL(),
        cloudKitContainerIdentifier: String = DelphinSyncConfiguration.cloudKitContainerIdentifier,
        appGroupIdentifier: String? = DelphinSyncConfiguration.appGroupIdentifier
    ) throws -> DelphinIOSEnvironment {
        let container = try DelphinSyncContainerFactory.makeProductionContainer(
            cloudKitContainerIdentifier: cloudKitContainerIdentifier,
            appGroupIdentifier: appGroupIdentifier
        )
        let customProvider = SwiftDataCustomDictionaryProvider(modelContainer: container)
        let pipeline: DictionaryPipeline
        if let cloudProxyBaseURL {
            pipeline = try DictionaryPipeline.defaultWithCloudProxy(
                baseURL: cloudProxyBaseURL,
                customProvider: customProvider
            )
        } else {
            pipeline = try DictionaryPipeline.defaultOffline(customProvider: customProvider)
        }

        let monitor = SyncStatusMonitor(
            accountChecker: CKContainerAccountStatusChecker(containerIdentifier: cloudKitContainerIdentifier)
        )
        return DelphinIOSEnvironment(
            modelContainer: container,
            dictionaryPipeline: pipeline,
            syncStatusMonitor: monitor
        )
    }

    /// Creates an isolated in-memory environment for tests and SwiftUI previews.
    public static func inMemory(
        cloudEnricher: (any CloudDictionaryEnriching)? = nil,
        pronunciationService: PronunciationService = PronunciationService(),
        accountChecker: any CloudAccountStatusChecking = CKContainerAccountStatusChecker(),
        clipboardReader: any ClipboardReading = SystemPasteboardReader(),
        imageTextRecognizer: any ImageTextRecognizing = VisionImageTextRecognizer(),
        handoffStore: CaptureHandoffStore = CaptureHandoffStore(),
        clock: @escaping @Sendable () -> Date = { Date() }
    ) throws -> DelphinIOSEnvironment {
        let container = try DelphinSyncContainerFactory.makeInMemoryContainer()
        let customProvider = SwiftDataCustomDictionaryProvider(modelContainer: container)
        let pipeline = try DictionaryPipeline.defaultOffline(
            customProvider: customProvider,
            cloudEnricher: cloudEnricher
        )
        let monitor = SyncStatusMonitor(accountChecker: accountChecker)
        return DelphinIOSEnvironment(
            modelContainer: container,
            dictionaryPipeline: pipeline,
            pronunciationService: pronunciationService,
            syncStatusMonitor: monitor,
            clipboardReader: clipboardReader,
            imageTextRecognizer: imageTextRecognizer,
            handoffStore: handoffStore,
            clock: clock
        )
    }

    /// Refreshes the FSRS review queue and daily progress stats (called after saving a flashcard or switching to Review).
    public func refreshReviewQueue() {
        reviewViewModel.loadQueue()
    }

    /// Public handoff seam for #304 capture channels (Share Sheet, Clipboard, Live Text OCR, PDF/Web Reader).
    /// Switches to the Lookup tab and immediately queries the captured term with its surrounding context.
    public func handleCapture(_ request: DelphinCaptureRequest) async {
        selectedTab = .lookup
        await lookupViewModel.lookup(
            request.text,
            contextSentence: request.contextSentence,
            sourceApp: request.sourceApp,
            sourceURL: request.sourceURL
        )
    }

    /// Consumes a pending Share Sheet App Group handoff request if present and routes it to lookup.
    @discardableResult
    public func consumePendingHandoffIfNeeded() async -> Bool {
        guard let pending = handoffStore.consumePendingRequest() else {
            return false
        }
        await handleCapture(pending)
        return true
    }
}
