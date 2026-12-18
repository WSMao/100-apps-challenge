import Foundation
import SwiftData
import Testing
@testable import DelphinIOSKit
import DelphinCore

@Suite("Slice 4: iOS Custom Dictionary ViewModel (CRUD, Multiple Examples, Search, Validation)")
struct IOSCustomDictionaryViewModelTests {

    @MainActor
    private func makeViewModel() throws -> IOSCustomDictionaryViewModel {
        let container = try DelphinSyncContainerFactory.makeInMemoryContainer()
        let repository = CustomDictionaryRepository(modelContainer: container)
        return IOSCustomDictionaryViewModel(repository: repository)
    }

    @Test("Add, edit, and delete Custom Dictionary entries with multiple example sentences")
    @MainActor
    func fullCRUDLifecycle() async throws {
        let viewModel = try makeViewModel()

        let created = await viewModel.addEntry(
            term: "zero-config",
            phonetic: "[ˈzɪroʊ ˈkɑnfɪg]",
            definition: "零設定即刻上手",
            examples: [
                "Delphin offers a zero-config lookup pipeline.",
                "Users expect zero-config iCloud sync."
            ]
        )
        #expect(created == true)
        #expect(viewModel.errorMessage == nil)
        #expect(viewModel.entries.count == 1)

        let item = try #require(viewModel.entries.first)
        #expect(item.term == "zero-config")
        #expect(item.phonetic == "[ˈzɪroʊ ˈkɑnfɪg]")
        #expect(item.examples.count == 2)

        let updated = await viewModel.updateEntry(
            id: item.id,
            term: "zero-config pipeline",
            phonetic: "[ˈzɪroʊ ˈkɑnfɪg ˈpaɪplaɪn]",
            definition: "零設定三層字典管線",
            examples: ["The zero-config pipeline runs locally in under 50ms."]
        )
        #expect(updated == true)
        #expect(viewModel.entries.count == 1)
        #expect(viewModel.entries.first?.term == "zero-config pipeline")
        #expect(viewModel.entries.first?.examples == ["The zero-config pipeline runs locally in under 50ms."])

        let deleted = await viewModel.deleteEntry(id: item.id)
        #expect(deleted == true)
        #expect(viewModel.entries.isEmpty)
    }

    @Test("Search filters entries across term, definition, and examples")
    @MainActor
    func searchFiltersEntries() async throws {
        let viewModel = try makeViewModel()

        _ = await viewModel.addEntry(
            term: "CloudKit",
            definition: "Apple 雲端私有資料庫同步服務",
            examples: ["SwiftData syncs via CloudKit."]
        )
        _ = await viewModel.addEntry(
            term: "Live Text",
            definition: "iOS 原生圖片文字辨識",
            examples: ["Capture words from photos with Live Text."]
        )

        await viewModel.search("雲端")
        #expect(viewModel.entries.count == 1)
        #expect(viewModel.entries.first?.term == "CloudKit")

        await viewModel.search("photos")
        #expect(viewModel.entries.count == 1)
        #expect(viewModel.entries.first?.term == "Live Text")

        await viewModel.search("")
        #expect(viewModel.entries.count == 2)
    }

    @Test("Validation errors surface clear errorMessage without corrupting state")
    @MainActor
    func validationErrorsReportMessage() async throws {
        let viewModel = try makeViewModel()

        let emptyTermOK = await viewModel.addEntry(term: "   ", definition: "測試")
        #expect(emptyTermOK == false)
        #expect(viewModel.errorMessage != nil)
        #expect(viewModel.entries.isEmpty)

        _ = await viewModel.addEntry(term: "FSRS", definition: "間隔重複演算法")
        let duplicateOK = await viewModel.addEntry(term: "fsrs", definition: "重複詞條")
        #expect(duplicateOK == false)
        #expect(viewModel.errorMessage != nil)
        #expect(viewModel.entries.count == 1)
    }
}
