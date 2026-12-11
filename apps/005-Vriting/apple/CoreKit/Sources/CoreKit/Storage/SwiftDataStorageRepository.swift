import Foundation
import SwiftData

@Model
final class StoredPromptPreset {
    @Attribute(.unique) var id: UUID
    var name: String
    var instructions: String
    var isBuiltIn: Bool
    var createdAt: Date
    var updatedAt: Date

    init(from preset: PromptPreset) {
        self.id = preset.id
        self.name = preset.name
        self.instructions = preset.instructions
        self.isBuiltIn = preset.isBuiltIn
        self.createdAt = preset.createdAt
        self.updatedAt = preset.updatedAt
    }

    func toDomain() -> PromptPreset {
        PromptPreset(
            id: id,
            name: name,
            instructions: instructions,
            isBuiltIn: isBuiltIn,
            createdAt: createdAt,
            updatedAt: updatedAt
        )
    }
}

@Model
final class StoredHistoryEntry {
    @Attribute(.unique) var id: UUID
    var createdAt: Date
    var updatedAt: Date
    var promptPresetID: UUID?
    var promptPresetName: String
    var targetLanguageRaw: String
    var modelID: String
    var isFailed: Bool
    var structuredOutput: String?
    var deliveryModeRaw: String?
    var failedAudioFilePath: String?
    var failedAudioMimeType: String?
    var errorMessage: String?

    init(from entry: HistoryEntry) {
        self.id = entry.id
        self.createdAt = entry.createdAt
        self.updatedAt = entry.updatedAt
        self.promptPresetID = entry.promptPresetID
        self.promptPresetName = entry.promptPresetName
        self.targetLanguageRaw = entry.targetLanguage.rawValue
        self.modelID = entry.modelID
        self.isFailed = false
        update(from: entry)
    }

    func update(from entry: HistoryEntry) {
        self.updatedAt = entry.updatedAt
        self.promptPresetID = entry.promptPresetID
        self.promptPresetName = entry.promptPresetName
        self.targetLanguageRaw = entry.targetLanguage.rawValue
        self.modelID = entry.modelID
        switch entry.status {
        case let .completed(output, mode):
            self.isFailed = false
            self.structuredOutput = output
            self.deliveryModeRaw = mode?.rawValue
            self.failedAudioFilePath = nil
            self.failedAudioMimeType = nil
            self.errorMessage = nil
        case let .failed(path, mimeType, message):
            self.isFailed = true
            self.structuredOutput = nil
            self.deliveryModeRaw = nil
            self.failedAudioFilePath = path
            self.failedAudioMimeType = mimeType
            self.errorMessage = message
        }
    }

    func toDomain() -> HistoryEntry {
        let language = TargetLanguage(rawValue: targetLanguageRaw) ?? .auto
        let status: HistoryEntryStatus
        if isFailed {
            status = .failed(
                audioFilePath: failedAudioFilePath ?? "",
                audioMimeType: failedAudioMimeType ?? "audio/wav",
                errorMessage: errorMessage ?? "Unknown error"
            )
        } else {
            status = .completed(
                structuredOutput: structuredOutput ?? "",
                deliveryMode: deliveryModeRaw.flatMap(DeliveryMode.init(rawValue:))
            )
        }

        return HistoryEntry(
            id: id,
            createdAt: createdAt,
            updatedAt: updatedAt,
            promptPresetID: promptPresetID,
            promptPresetName: promptPresetName,
            targetLanguage: language,
            modelID: modelID,
            status: status
        )
    }
}

@Model
final class StoredUserPreferences {
    @Attribute(.unique) var key: String
    var payloadData: Data

    init(key: String = "default", payloadData: Data) {
        self.key = key
        self.payloadData = payloadData
    }
}

@MainActor
public final class SwiftDataStorageRepository: VritingStorageRepository {
    private let container: ModelContainer
    private let context: ModelContext
    private let audioFileStore: FailedAudioStoring?

    public init(container: ModelContainer, audioFileStore: FailedAudioStoring? = nil) throws {
        self.container = container
        self.context = ModelContext(container)
        self.audioFileStore = audioFileStore
        try ensureBuiltInSeed()
    }

    public static func inMemory(audioFileStore: FailedAudioStoring? = nil) throws -> SwiftDataStorageRepository {
        let schema = Schema([StoredPromptPreset.self, StoredHistoryEntry.self, StoredUserPreferences.self])
        let config = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)
        let container = try ModelContainer(for: schema, configurations: [config])
        return try SwiftDataStorageRepository(container: container, audioFileStore: audioFileStore)
    }

    public static func storeURL(inContainerURL containerURL: URL) -> URL {
        containerURL
            .appendingPathComponent("Vriting", isDirectory: true)
            .appendingPathComponent("VritingStore.sqlite")
    }

    public static func onDisk(
        inContainerURL containerURL: URL,
        fileManager: FileManager = .default,
        audioFileStore: FailedAudioStoring? = nil
    ) throws -> SwiftDataStorageRepository {
        let resolvedURL = storeURL(inContainerURL: containerURL)
        try fileManager.createDirectory(
            at: resolvedURL.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        let resolvedAudioStore: FailedAudioStoring
        if let audioFileStore {
            resolvedAudioStore = audioFileStore
        } else {
            resolvedAudioStore = try AudioFileStore(
                baseDirectory: AudioFileStore.failedAudioDirectory(inContainerURL: containerURL),
                fileManager: fileManager
            )
        }
        return try onDisk(storeURL: resolvedURL, audioFileStore: resolvedAudioStore)
    }

    public static func onDisk(
        appGroupIdentifier: String = VritingAppGroup.defaultIdentifier,
        fileManager: FileManager = .default,
        audioFileStore: FailedAudioStoring? = nil
    ) throws -> SwiftDataStorageRepository {
        let containerURL = try VritingAppGroup.resolveContainerURL(
            identifier: appGroupIdentifier,
            fileManager: fileManager
        )
        return try onDisk(
            inContainerURL: containerURL,
            fileManager: fileManager,
            audioFileStore: audioFileStore
        )
    }

    public static func onDisk(storeURL: URL? = nil, audioFileStore: FailedAudioStoring? = nil) throws -> SwiftDataStorageRepository {
        let schema = Schema([StoredPromptPreset.self, StoredHistoryEntry.self, StoredUserPreferences.self])
        let resolvedURL: URL
        if let storeURL {
            try FileManager.default.createDirectory(
                at: storeURL.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
            resolvedURL = storeURL
        } else {
            let appSupport = try FileManager.default.url(
                for: .applicationSupportDirectory,
                in: .userDomainMask,
                appropriateFor: nil,
                create: true
            )
            let dir = appSupport.appendingPathComponent("Vriting", isDirectory: true)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            resolvedURL = dir.appendingPathComponent("VritingStore.sqlite")
        }
        let config = ModelConfiguration(schema: schema, url: resolvedURL)
        let container = try ModelContainer(for: schema, configurations: [config])
        return try SwiftDataStorageRepository(container: container, audioFileStore: audioFileStore)
    }

    private func ensureBuiltInSeed() throws {
        let descriptor = FetchDescriptor<StoredPromptPreset>()
        let existing = try context.fetch(descriptor)
        if !existing.contains(where: { $0.id == PromptPreset.builtInDefaultID }) {
            context.insert(StoredPromptPreset(from: .builtInDefault))
            try context.save()
        }
    }

    // MARK: - History Entries

    public func fetchHistoryEntries() throws -> [HistoryEntry] {
        let descriptor = FetchDescriptor<StoredHistoryEntry>(
            sortBy: [SortDescriptor(\.createdAt, order: .reverse)]
        )
        return try context.fetch(descriptor).map { $0.toDomain() }
    }

    public func fetchHistoryEntry(id: UUID) throws -> HistoryEntry? {
        try fetchStoredHistoryEntry(id: id)?.toDomain()
    }

    public func saveHistoryEntry(_ entry: HistoryEntry) throws {
        if let existing = try fetchStoredHistoryEntry(id: entry.id) {
            existing.update(from: entry)
        } else {
            context.insert(StoredHistoryEntry(from: entry))
        }
        try context.save()
    }

    public func updateHistoryEntryOutput(id: UUID, structuredOutput: String) throws -> HistoryEntry {
        guard let existing = try fetchStoredHistoryEntry(id: id) else {
            throw StorageRepositoryError.entryNotFound(id)
        }
        existing.isFailed = false
        existing.structuredOutput = structuredOutput
        existing.updatedAt = Date()
        try context.save()
        return existing.toDomain()
    }

    public func promoteFailedHistoryEntry(
        id: UUID,
        structuredOutput: String,
        deliveryMode: DeliveryMode?,
        promptPresetID: UUID?,
        promptPresetName: String,
        targetLanguage: TargetLanguage,
        modelID: String
    ) throws -> HistoryEntry {
        guard let existing = try fetchStoredHistoryEntry(id: id) else {
            throw StorageRepositoryError.entryNotFound(id)
        }
        let oldAudioPath = existing.failedAudioFilePath

        existing.isFailed = false
        existing.structuredOutput = structuredOutput
        existing.deliveryModeRaw = deliveryMode?.rawValue
        existing.promptPresetID = promptPresetID
        existing.promptPresetName = promptPresetName
        existing.targetLanguageRaw = targetLanguage.rawValue
        existing.modelID = modelID
        existing.failedAudioFilePath = nil
        existing.failedAudioMimeType = nil
        existing.errorMessage = nil
        existing.updatedAt = Date()
        try context.save()

        if let oldAudioPath, !oldAudioPath.isEmpty {
            audioFileStore?.removeAudio(at: URL(fileURLWithPath: oldAudioPath))
        }

        return existing.toDomain()
    }

    public func updateFailedHistoryEntryError(id: UUID, errorMessage: String) throws -> HistoryEntry {
        guard let existing = try fetchStoredHistoryEntry(id: id) else {
            throw StorageRepositoryError.entryNotFound(id)
        }
        existing.errorMessage = errorMessage
        existing.updatedAt = Date()
        try context.save()
        return existing.toDomain()
    }

    public func deleteHistoryEntry(id: UUID) throws {
        guard let existing = try fetchStoredHistoryEntry(id: id) else {
            return
        }
        let oldAudioPath = existing.failedAudioFilePath
        context.delete(existing)
        try context.save()

        if let oldAudioPath, !oldAudioPath.isEmpty {
            audioFileStore?.removeAudio(at: URL(fileURLWithPath: oldAudioPath))
        }
    }

    private func fetchStoredHistoryEntry(id: UUID) throws -> StoredHistoryEntry? {
        let predicate = #Predicate<StoredHistoryEntry> { $0.id == id }
        let descriptor = FetchDescriptor<StoredHistoryEntry>(predicate: predicate)
        return try context.fetch(descriptor).first
    }

    // MARK: - Prompt Presets

    public func fetchPromptPresets() throws -> [PromptPreset] {
        let descriptor = FetchDescriptor<StoredPromptPreset>(
            sortBy: [SortDescriptor(\.createdAt, order: .forward)]
        )
        let fetched = try context.fetch(descriptor).map { $0.toDomain() }
        return fetched.sorted { lhs, rhs in
            if lhs.isBuiltIn != rhs.isBuiltIn { return lhs.isBuiltIn }
            return lhs.createdAt < rhs.createdAt
        }
    }

    public func savePromptPreset(_ preset: PromptPreset) throws {
        let trimmedName = preset.name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else {
            throw StorageRepositoryError.invalidPresetName
        }

        let id = preset.id
        let predicate = #Predicate<StoredPromptPreset> { $0.id == id }
        let descriptor = FetchDescriptor<StoredPromptPreset>(predicate: predicate)
        if let existing = try context.fetch(descriptor).first {
            existing.name = trimmedName
            existing.instructions = preset.instructions
            existing.updatedAt = Date()
        } else {
            var sanitized = preset
            sanitized.name = trimmedName
            context.insert(StoredPromptPreset(from: sanitized))
        }
        try context.save()
    }

    public func deletePromptPreset(id: UUID) throws {
        let predicate = #Predicate<StoredPromptPreset> { $0.id == id }
        let descriptor = FetchDescriptor<StoredPromptPreset>(predicate: predicate)
        guard let existing = try context.fetch(descriptor).first else {
            return
        }
        if existing.isBuiltIn {
            throw StorageRepositoryError.cannotDeleteBuiltInPreset
        }
        context.delete(existing)
        try context.save()

        var prefs = try loadPreferences()
        if prefs.activePromptID == id {
            prefs.activePromptID = PromptPreset.builtInDefaultID
            try savePreferences(prefs)
        }
    }

    // MARK: - User Preferences

    public func loadPreferences() throws -> UserPreferences {
        let predicate = #Predicate<StoredUserPreferences> { $0.key == "default" }
        let descriptor = FetchDescriptor<StoredUserPreferences>(predicate: predicate)
        guard let stored = try context.fetch(descriptor).first else {
            return UserPreferences()
        }
        guard var decoded = try? JSONDecoder().decode(UserPreferences.self, from: stored.payloadData) else {
            return UserPreferences()
        }
        let normalized = UserPreferences.normalizedModelID(decoded.modelID)
        if normalized != decoded.modelID {
            decoded.modelID = normalized
            try? savePreferences(decoded)
        }
        return decoded
    }

    public func savePreferences(_ preferences: UserPreferences) throws {
        let data = try JSONEncoder().encode(preferences)
        let predicate = #Predicate<StoredUserPreferences> { $0.key == "default" }
        let descriptor = FetchDescriptor<StoredUserPreferences>(predicate: predicate)
        if let existing = try context.fetch(descriptor).first {
            existing.payloadData = data
        } else {
            context.insert(StoredUserPreferences(key: "default", payloadData: data))
        }
        try context.save()
    }
}
