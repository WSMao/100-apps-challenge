import Foundation
import Testing
import DelphinCore
@testable import DelphinMacKit

@Suite("CustomDictionaryViewModel")
@MainActor
struct CustomDictionaryViewModelTests {

    private func makeViewModel() throws -> CustomDictionaryViewModel {
        let container = try CustomDictionaryEntry.makeInMemoryContainer()
        let repository = CustomDictionaryRepository(modelContainer: container)
        return CustomDictionaryViewModel(repository: repository)
    }

    @Test("Creates, parses multiline examples, and loads custom dictionary entries")
    func createsAndLoadsEntries() async throws {
        let vm = try makeViewModel()

        let created = await vm.createEntry(
            term: "FSRS",
            phonetic: "[ˌɛf ɛs ɑr ˈɛs]",
            definition: "自由間隔重複排程演算法",
            examplesText: """
            Delphin uses FSRS to schedule reviews.

            FSRS adapts intervals based on memory stability.
            """
        )

        #expect(created != nil)
        #expect(vm.errorMessage == nil)
        #expect(vm.entries.count == 1)
        #expect(vm.entries.first?.term == "FSRS")
        #expect(vm.entries.first?.phonetic == "[ˌɛf ɛs ɑr ˈɛs]")
        #expect(vm.entries.first?.examples == [
            "Delphin uses FSRS to schedule reviews.",
            "FSRS adapts intervals based on memory stability."
        ])
    }

    @Test("Searches, updates, and deletes custom dictionary entries")
    func searchesUpdatesAndDeletesEntries() async throws {
        let vm = try makeViewModel()
        let first = try #require(
            await vm.createEntry(
                term: "zero-config pipeline",
                phonetic: "",
                definition: "零設定字典查詢管線",
                examplesText: "The zero-config pipeline works offline."
            )
        )
        _ = await vm.createEntry(
            term: "CloudKit",
            phonetic: "",
            definition: "蘋果雲端同步框架",
            examplesText: "Sync flashcards with CloudKit."
        )

        vm.searchQuery = "offline"
        await vm.refresh()
        #expect(vm.entries.count == 1)
        #expect(vm.entries.first?.id == first.id)

        vm.searchQuery = ""
        let updated = await vm.updateEntry(
            id: first.id,
            term: "zero-config pipeline",
            phonetic: "[ˈzɪroʊ]",
            definition: "零設定三層字典管線",
            examplesText: "Line 1\nLine 2"
        )
        #expect(updated?.definition == "零設定三層字典管線")
        #expect(updated?.examples.count == 2)

        await vm.deleteEntry(id: first.id)
        #expect(vm.entries.count == 1)
        #expect(vm.entries.first?.term == "CloudKit")
    }

    @Test("Surfaces validation error messages for empty fields and duplicate terms")
    func surfacesValidationErrors() async throws {
        let vm = try makeViewModel()

        let emptyTerm = await vm.createEntry(term: "   ", phonetic: "", definition: "定義", examplesText: "")
        #expect(emptyTerm == nil)
        #expect(vm.errorMessage != nil)

        _ = await vm.createEntry(term: "Delphin", phonetic: "", definition: "海豚", examplesText: "")
        let duplicate = await vm.createEntry(term: "delphin", phonetic: "", definition: "重複", examplesText: "")
        #expect(duplicate == nil)
        #expect(vm.errorMessage != nil)
    }
}
