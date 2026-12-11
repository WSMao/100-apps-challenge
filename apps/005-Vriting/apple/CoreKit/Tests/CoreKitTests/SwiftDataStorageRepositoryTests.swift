import Foundation
import Testing
@testable import CoreKit

@Suite("Slice 1 — SwiftData Storage Repository (In-Memory)")
@MainActor
struct SwiftDataStorageRepositoryTests {
    @Test("seeds built-in default PromptPreset and default UserPreferences on first load")
    func seedsDefaultPresetAndPreferences() throws {
        let repo = try SwiftDataStorageRepository.inMemory()

        let presets = try repo.fetchPromptPresets()
        #expect(presets.count == 1)
        #expect(presets[0].isBuiltIn == true)
        #expect(presets[0].id == PromptPreset.builtInDefault.id)

        let prefs = try repo.loadPreferences()
        #expect(prefs.activePromptID == PromptPreset.builtInDefault.id)
        #expect(prefs.modelID == "gemini-4-hydrogen")
        #expect(prefs.restorePreviousClipboard == false)
        #expect(prefs.globalShortcut == .fnKey)
    }

    @Test("migrates deprecated saved modelID to gemini-4-hydrogen on load")
    func migratesLegacySavedModelIDOnLoad() throws {
        let repo = try SwiftDataStorageRepository.inMemory()
        let legacyJSON = """
        {
          "activePromptID": "\(PromptPreset.builtInDefaultID.uuidString)",
          "targetLanguage": "auto",
          "modelID": "gemini-2.5-flash",
          "restorePreviousClipboard": false,
          "globalShortcut": { "fnKey": {} }
        }
        """
        let decoded = try JSONDecoder().decode(UserPreferences.self, from: Data(legacyJSON.utf8))
        try repo.savePreferences(decoded)

        let loaded = try repo.loadPreferences()
        #expect(loaded.modelID == "gemini-4-hydrogen")
    }

    @Test("saves and fetches HistoryEntries in newest-first chronological order")
    func savesAndFetchesHistoryEntriesChronologically() throws {
        let repo = try SwiftDataStorageRepository.inMemory()
        let olderDate = Date(timeIntervalSince1970: 1_700_000_000)
        let newerDate = Date(timeIntervalSince1970: 1_700_000_600)

        let older = HistoryEntry.completed(
            createdAt: olderDate,
            promptPresetID: PromptPreset.builtInDefault.id,
            promptPresetName: PromptPreset.builtInDefault.name,
            targetLanguage: .english,
            modelID: "gemini-4-hydrogen",
            structuredOutput: "First entry",
            deliveryMode: .pasted
        )
        let newer = HistoryEntry.completed(
            createdAt: newerDate,
            promptPresetID: PromptPreset.builtInDefault.id,
            promptPresetName: PromptPreset.builtInDefault.name,
            targetLanguage: .traditionalChinese,
            modelID: "gemini-4-hydrogen",
            structuredOutput: "Second entry",
            deliveryMode: .copied
        )

        try repo.saveHistoryEntry(older)
        try repo.saveHistoryEntry(newer)

        let fetched = try repo.fetchHistoryEntries()
        #expect(fetched.map(\.structuredOutput) == ["Second entry", "First entry"])
        #expect(fetched[0].deliveryMode == .copied)
        #expect(fetched[1].deliveryMode == .pasted)
    }
}
