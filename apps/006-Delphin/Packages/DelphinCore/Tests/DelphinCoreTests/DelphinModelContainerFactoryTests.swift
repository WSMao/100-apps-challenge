import Foundation
import SwiftData
import Testing
@testable import DelphinCore

@Suite("DelphinModelContainerFactory & DelphinCloudConfiguration")
struct DelphinModelContainerFactoryTests {

    @Test("DelphinCloudConfiguration exposes unified CloudKit private container, store name, and 4 models")
    func exposesUnifiedCloudConfiguration() {
        #expect(DelphinCloudConfiguration.cloudKitContainerIdentifier == "iCloud.com.wsmao.delphin")
        #expect(DelphinCloudConfiguration.storeName == "DelphinCloudStore")
        #expect(DelphinCloudConfiguration.appGroupIdentifier == "group.com.wsmao.delphin")
        #expect(DelphinCloudConfiguration.unifiedModels.count == 4)
    }

    @Test("Production configuration targets the private iCloud container and unified store name")
    func productionConfigurationTargetsPrivateCloudKitDatabase() {
        let macConfig = DelphinModelContainerFactory.makeProductionConfiguration()
        #expect(macConfig.name == "DelphinCloudStore")
        #expect(macConfig.isStoredInMemoryOnly == false)
        #expect(macConfig.cloudKitContainerIdentifier == "iCloud.com.wsmao.delphin")

        let iosConfig = DelphinModelContainerFactory.makeProductionConfiguration(
            appGroupIdentifier: DelphinCloudConfiguration.appGroupIdentifier
        )
        #expect(iosConfig.name == "DelphinCloudStore")
        #expect(iosConfig.isStoredInMemoryOnly == false)
        #expect(iosConfig.cloudKitContainerIdentifier == "iCloud.com.wsmao.delphin")
    }

    @Test("In-memory container persists Flashcard, ContextEntry, ReviewLog, and CustomDictionaryEntry together")
    @MainActor
    func inMemoryContainerPersistsAllUnifiedModels() async throws {
        let container = try DelphinModelContainerFactory.makeInMemoryContainer()
        let flashcardRepo = FlashcardRepository(modelContainer: container)
        let customRepo = CustomDictionaryRepository(modelContainer: container)

        let custom = try await customRepo.create(
            term: "UnifiedTerm",
            phonetic: "[ˈjuːnɪfaɪd]",
            definition: "統一容器測試詞條"
        )
        #expect(custom.term == "UnifiedTerm")

        let entry = DictionaryEntry(
            word: "dolphin",
            lemma: "dolphin",
            definitions: [DictionaryDefinition(partOfSpeech: "n.", meaning: "海豚")],
            source: .offline
        )
        let card = try flashcardRepo.saveFromLookup(
            entry: entry,
            contextSentence: "A dolphin jumped.",
            sourceApp: "Safari"
        )
        _ = try flashcardRepo.recordReview(flashcard: card, rating: .good)

        #expect(try flashcardRepo.fetchAll().count == 1)
        #expect(try await customRepo.fetchAll().count == 1)
    }

    @Test("Fallback disk configuration disables CloudKit when binary lacks iCloud entitlement")
    func fallbackConfigurationRespectsCloudKitEntitlement() {
        let entitledConfig = DelphinModelContainerFactory.makePreferredDiskConfiguration(
            isCloudKitEntitled: { _ in true }
        )
        #expect(entitledConfig.name == "DelphinCloudStore")
        #expect(entitledConfig.cloudKitContainerIdentifier == "iCloud.com.wsmao.delphin")

        let unentitledConfig = DelphinModelContainerFactory.makePreferredDiskConfiguration(
            isCloudKitEntitled: { _ in false }
        )
        #expect(unentitledConfig.name == "DelphinLocalStore")
        #expect(unentitledConfig.isStoredInMemoryOnly == false)
        #expect(unentitledConfig.cloudKitContainerIdentifier == nil)

        #expect(
            DelphinModelContainerFactory.hasCloudKitEntitlement(
                for: DelphinCloudConfiguration.cloudKitContainerIdentifier
            ) == false
        )
    }
}
