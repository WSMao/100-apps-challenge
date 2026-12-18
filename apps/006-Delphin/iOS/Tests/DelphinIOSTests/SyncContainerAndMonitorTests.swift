import Foundation
import SwiftData
import Testing
@testable import DelphinIOSKit
import DelphinCore

struct StubCloudAccountChecker: CloudAccountStatusChecking {
    let result: CloudAccountAvailability

    func checkAccountAvailability() async -> CloudAccountAvailability {
        result
    }
}

@Suite("Slice 1: Unified CloudKit-ready SwiftData Container & SyncStatusMonitor")
struct SyncContainerAndMonitorTests {

    @Test("Unified schema registers Flashcard, ContextEntry, ReviewLog, and CustomDictionaryEntry")
    @MainActor
    func unifiedContainerPersistsAllFourModels() async throws {
        #expect(DelphinSyncConfiguration.cloudKitContainerIdentifier == "iCloud.com.wsmao.delphin")
        #expect(DelphinSyncConfiguration.appGroupIdentifier == "group.com.wsmao.delphin")
        #expect(DelphinSyncConfiguration.unifiedModels.count == 4)

        let container = try DelphinSyncContainerFactory.makeInMemoryContainer()
        let flashcardRepo = FlashcardRepository(modelContainer: container)
        let customRepo = CustomDictionaryRepository(modelContainer: container)

        // Persist a custom dictionary entry
        let customItem = try await customRepo.create(
            term: "Delphin",
            phonetic: "[ˈdɛlfɪn]",
            definition: "跨平台智慧英文學習系統",
            examples: ["Delphin syncs across macOS and iOS."]
        )
        #expect(customItem.term == "Delphin")

        // Persist a flashcard with context and review log in the same container
        let entry = DictionaryEntry(
            word: "running",
            lemma: "run",
            kkPhonetic: "[rʌn]",
            definitions: [DictionaryDefinition(partOfSpeech: "v.", meaning: "跑；運作")],
            examples: [BilingualExample(english: "She is running fast.", traditionalChinese: "她跑得很快。")],
            source: .offline
        )
        let card = try flashcardRepo.saveFromLookup(
            entry: entry,
            contextSentence: "He was running toward the station.",
            sourceApp: "Safari"
        )
        _ = try flashcardRepo.recordReview(flashcard: card, rating: .good)

        let fetchedCards = try flashcardRepo.fetchAll()
        let fetchedCustom = try await customRepo.fetchAll()
        #expect(fetchedCards.count == 1)
        #expect(fetchedCards.first?.contexts?.count == 1)
        #expect(fetchedCards.first?.reviewLogs?.count == 1)
        #expect(fetchedCustom.count == 1)
    }

    @Test("Production configuration enables CloudKit private database with disk storage")
    func productionConfigurationUsesCloudKitPrivateDatabase() {
        let config = DelphinSyncContainerFactory.makeProductionConfiguration()
        #expect(config.isStoredInMemoryOnly == false)
        #expect(config.cloudKitContainerIdentifier == "iCloud.com.wsmao.delphin")
    }

    @Test("SyncStatusMonitor tracks available iCloud account and sync lifecycle transitions")
    @MainActor
    func syncStatusMonitorLifecycleWhenAvailable() async {
        let monitor = SyncStatusMonitor(
            accountChecker: StubCloudAccountChecker(result: .available)
        )
        #expect(monitor.status == .idle)

        await monitor.refreshAccountStatus()
        #expect(monitor.isCloudSyncEnabled == true)
        #expect(monitor.status == .idle)

        monitor.markSyncStarted()
        #expect(monitor.status == .syncing)

        let syncedDate = Date(timeIntervalSince1970: 1_765_000_000)
        monitor.markSyncCompleted(at: syncedDate)
        #expect(monitor.status == .synced(syncedDate))
        #expect(monitor.lastSyncedAt == syncedDate)

        monitor.markSyncFailed("Network offline")
        #expect(monitor.status == .error("Network offline"))
    }

    @Test("SyncStatusMonitor gracefully reports unavailable iCloud without blocking local usage")
    @MainActor
    func syncStatusMonitorWhenNoAccount() async {
        let monitor = SyncStatusMonitor(
            accountChecker: StubCloudAccountChecker(result: .noAccount)
        )

        await monitor.refreshAccountStatus()
        #expect(monitor.isCloudSyncEnabled == false)
        if case .unavailable(let reason) = monitor.status {
            #expect(!reason.isEmpty)
        } else {
            Issue.record("Expected .unavailable status, got \(monitor.status)")
        }
    }
}
