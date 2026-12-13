import Foundation

public enum StorageRepositoryError: Error, Equatable, LocalizedError, Sendable {
    case entryNotFound(UUID)
    case presetNotFound(UUID)
    case cannotDeleteBuiltInPreset
    case invalidPresetName
    case invalidDictionaryTerm

    public var errorDescription: String? {
        switch self {
        case let .entryNotFound(id):
            return "History Entry \(id) was not found."
        case let .presetNotFound(id):
            return "Prompt Preset \(id) was not found."
        case .cannotDeleteBuiltInPreset:
            return "The built-in default Prompt Preset cannot be deleted."
        case .invalidPresetName:
            return "Prompt Preset name cannot be empty."
        case .invalidDictionaryTerm:
            return "Dictionary term cannot be empty."
        }
    }
}

@MainActor
public protocol VritingStorageRepository: AnyObject {
    // History Entries
    func fetchHistoryEntries() throws -> [HistoryEntry]
    func fetchHistoryEntry(id: UUID) throws -> HistoryEntry?
    func saveHistoryEntry(_ entry: HistoryEntry) throws
    func updateHistoryEntryOutput(id: UUID, structuredOutput: String) throws -> HistoryEntry
    func promoteFailedHistoryEntry(
        id: UUID,
        structuredOutput: String,
        deliveryMode: DeliveryMode?,
        promptPresetID: UUID?,
        promptPresetName: String,
        targetLanguage: TargetLanguage,
        modelID: String,
        askAIQuestion: String?
    ) throws -> HistoryEntry
    func updateFailedHistoryEntryError(id: UUID, errorMessage: String) throws -> HistoryEntry
    func deleteHistoryEntry(id: UUID) throws

    // Prompt Presets
    func fetchPromptPresets() throws -> [PromptPreset]
    func savePromptPreset(_ preset: PromptPreset) throws
    func deletePromptPreset(id: UUID) throws

    // User Preferences
    func loadPreferences() throws -> UserPreferences
    func savePreferences(_ preferences: UserPreferences) throws

    // Dictionary Entries
    func fetchDictionaryEntries(searchQuery: String?, source: DictionaryEntrySource?) throws -> [DictionaryEntry]
    func saveDictionaryEntry(_ entry: DictionaryEntry) throws
    func deleteDictionaryEntry(id: UUID) throws
}

public extension VritingStorageRepository {
    func fetchDictionaryEntries() throws -> [DictionaryEntry] {
        try fetchDictionaryEntries(searchQuery: nil, source: nil)
    }
}

public extension VritingStorageRepository {
    func promoteFailedHistoryEntry(
        id: UUID,
        structuredOutput: String,
        deliveryMode: DeliveryMode?,
        promptPresetID: UUID?,
        promptPresetName: String,
        targetLanguage: TargetLanguage,
        modelID: String
    ) throws -> HistoryEntry {
        try promoteFailedHistoryEntry(
            id: id,
            structuredOutput: structuredOutput,
            deliveryMode: deliveryMode,
            promptPresetID: promptPresetID,
            promptPresetName: promptPresetName,
            targetLanguage: targetLanguage,
            modelID: modelID,
            askAIQuestion: nil
        )
    }
}
