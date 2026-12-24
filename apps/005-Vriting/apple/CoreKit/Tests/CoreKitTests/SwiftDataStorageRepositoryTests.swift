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

    @Test("TranslationTargetLanguage exposes exactly 8 fixed languages without auto")
    func translationTargetLanguageHasEightFixedCases() {
        #expect(TranslationTargetLanguage.allCases.count == 8)
        #expect(TranslationTargetLanguage.allCases.map(\.displayName) == [
            "Traditional Chinese (Taiwan)",
            "English",
            "Japanese",
            "Korean",
            "Simplified Chinese",
            "Spanish",
            "French",
            "German"
        ])
    }

    @Test("legacy Phase 1 UserPreferences JSON decodes cleanly with multi-mode defaults")
    func decodesLegacyPhase1PreferencesWithDefaults() throws {
        let legacyJSON = """
        {
          "activePromptID": "\(PromptPreset.builtInDefaultID.uuidString)",
          "targetLanguage": "zh-TW",
          "modelID": "gemini-4-hydrogen",
          "restorePreviousClipboard": true,
          "globalShortcut": { "fnKey": {} }
        }
        """

        let decoded = try JSONDecoder().decode(UserPreferences.self, from: Data(legacyJSON.utf8))
        #expect(decoded.activePromptID == PromptPreset.builtInDefaultID)
        #expect(decoded.restorePreviousClipboard == true)
        #expect(decoded.globalShortcut == .fnKey)
        #expect(decoded.translateShortcut == .fnShift)
        #expect(decoded.askAIShortcut == .fnSpace)
        #expect(decoded.shortcut(for: .dictate) == .fnKey)
        #expect(decoded.shortcut(for: .translate) == .fnShift)
        #expect(decoded.shortcut(for: .askAI) == .fnSpace)
        #expect(TranslationTargetLanguage.allCases.contains(decoded.translationTargetLanguage))
    }

    @Test("HistoryEntry persists SessionMode, TranslationTargetLanguage, and Ask AI question metadata")
    func persistsMultiModeHistoryMetadata() throws {
        let repo = try SwiftDataStorageRepository.inMemory()

        let dictateEntry = HistoryEntry.completed(
            promptPresetID: PromptPreset.builtInDefaultID,
            promptPresetName: PromptPreset.builtInDefault.name,
            targetLanguage: .auto,
            modelID: "gemini-4-hydrogen",
            structuredOutput: "Dictate result",
            deliveryMode: .pasted
        )
        let translateEntry = HistoryEntry.completed(
            promptPresetID: nil,
            promptPresetName: "Translate",
            targetLanguage: .english,
            modelID: "gemini-4-hydrogen",
            structuredOutput: "Translated result",
            deliveryMode: .pasted,
            sessionMode: .translate,
            translationTargetLanguage: .english
        )
        let askAIEntry = HistoryEntry.completed(
            promptPresetID: nil,
            promptPresetName: "Ask AI",
            targetLanguage: .auto,
            modelID: "gemini-4-hydrogen",
            structuredOutput: "The market is closed on Saturday.",
            deliveryMode: nil,
            sessionMode: .askAI,
            askAIQuestion: "How is the US stock market today?"
        )

        try repo.saveHistoryEntry(dictateEntry)
        try repo.saveHistoryEntry(translateEntry)
        try repo.saveHistoryEntry(askAIEntry)

        let fetchedDictate = try #require(try repo.fetchHistoryEntry(id: dictateEntry.id))
        #expect(fetchedDictate.sessionMode == .dictate)
        #expect(fetchedDictate.translationTargetLanguage == nil)
        #expect(fetchedDictate.askAIQuestion == nil)

        let fetchedTranslate = try #require(try repo.fetchHistoryEntry(id: translateEntry.id))
        #expect(fetchedTranslate.sessionMode == .translate)
        #expect(fetchedTranslate.translationTargetLanguage == .english)

        let fetchedAskAI = try #require(try repo.fetchHistoryEntry(id: askAIEntry.id))
        #expect(fetchedAskAI.sessionMode == .askAI)
        #expect(fetchedAskAI.askAIQuestion == "How is the US stock market today?")
    }

    @Test("DictionaryEntry CRUD, case-insensitive search, source filtering, and blank-term validation")
    func dictionaryEntryCRUDAndSearchAndSourceFilter() throws {
        let repo = try SwiftDataStorageRepository.inMemory()
        let olderDate = Date(timeIntervalSince1970: 1_700_000_000)
        let newerDate = Date(timeIntervalSince1970: 1_700_000_600)

        let manualEntry = DictionaryEntry(
            term: "Antigravity",
            note: "保留英文不翻譯",
            source: .manual,
            createdAt: olderDate,
            updatedAt: olderDate
        )
        let autoEntry = DictionaryEntry(
            term: "Gemini Interactions API",
            note: "Google 新版生成式 API",
            source: .auto,
            createdAt: newerDate,
            updatedAt: newerDate
        )

        try repo.saveDictionaryEntry(manualEntry)
        try repo.saveDictionaryEntry(autoEntry)

        // Default fetch returns all entries newest-first
        let allEntries = try repo.fetchDictionaryEntries()
        #expect(allEntries.map(\.term) == ["Gemini Interactions API", "Antigravity"])

        // Source filtering
        let autoOnly = try repo.fetchDictionaryEntries(searchQuery: nil, source: .auto)
        #expect(autoOnly.map(\.term) == ["Gemini Interactions API"])

        let manualOnly = try repo.fetchDictionaryEntries(searchQuery: nil, source: .manual)
        #expect(manualOnly.map(\.term) == ["Antigravity"])

        // Case-insensitive search across term and note
        let termMatch = try repo.fetchDictionaryEntries(searchQuery: "anti", source: nil)
        #expect(termMatch.map(\.term) == ["Antigravity"])

        let noteMatch = try repo.fetchDictionaryEntries(searchQuery: "google", source: nil)
        #expect(noteMatch.map(\.term) == ["Gemini Interactions API"])

        let combinedMatch = try repo.fetchDictionaryEntries(searchQuery: "api", source: .manual)
        #expect(combinedMatch.isEmpty)

        // Update existing entry in-place (preserving id & normalizing empty note to nil)
        var edited = manualEntry
        edited.term = "  Vriting  "
        edited.note = "   "
        try repo.saveDictionaryEntry(edited)

        let afterUpdate = try repo.fetchDictionaryEntries(searchQuery: nil, source: .manual)
        #expect(afterUpdate.count == 1)
        #expect(afterUpdate[0].id == manualEntry.id)
        #expect(afterUpdate[0].term == "Vriting")
        #expect(afterUpdate[0].note == nil)

        // Rejects blank term
        #expect(throws: StorageRepositoryError.invalidDictionaryTerm) {
            try repo.saveDictionaryEntry(DictionaryEntry(term: "   \n ", note: "ignored", source: .manual))
        }

        // Delete entry
        try repo.deleteDictionaryEntry(id: autoEntry.id)
        let remaining = try repo.fetchDictionaryEntries()
        #expect(remaining.map(\.id) == [manualEntry.id])
    }
}
