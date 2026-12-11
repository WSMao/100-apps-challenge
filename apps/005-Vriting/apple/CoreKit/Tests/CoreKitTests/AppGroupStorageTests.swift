import Foundation
import Testing
@testable import CoreKit

@Suite("Ticket #225 — App Group Shared Container Storage & Runtime Configuration")
@MainActor
struct AppGroupStorageTests {
    @Test("SwiftDataStorageRepository and AudioFileStore persist entries and failed audio inside shared container directory")
    func persistsSwiftDataAndFailedAudioInSharedContainer() throws {
        let containerURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("vriting-appgroup-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: containerURL, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: containerURL) }

        let audioDir = AudioFileStore.failedAudioDirectory(inContainerURL: containerURL)
        let audioStore = try AudioFileStore(baseDirectory: audioDir)
        let entryID = UUID()
        let savedAudioURL = try audioStore.persistAudio(
            CapturedAudio(data: Data([0x52, 0x49, 0x46, 0x46]), mimeType: "audio/wav", duration: 1.5),
            for: entryID
        )
        #expect(savedAudioURL.path.hasPrefix(containerURL.path))

        do {
            let repo = try SwiftDataStorageRepository.onDisk(
                inContainerURL: containerURL,
                audioFileStore: audioStore
            )
            let failed = HistoryEntry.failed(
                id: entryID,
                promptPresetID: PromptPreset.builtInDefaultID,
                promptPresetName: PromptPreset.builtInDefault.name,
                targetLanguage: .english,
                modelID: UserPreferences.defaultModelID,
                audioFilePath: savedAudioURL.path,
                audioMimeType: "audio/wav",
                errorMessage: "Offline"
            )
            try repo.saveHistoryEntry(failed)
        }

        // Reopen from the exact same shared container URL and verify persistence
        let reopened = try SwiftDataStorageRepository.onDisk(
            inContainerURL: containerURL,
            audioFileStore: audioStore
        )
        let fetched = try reopened.fetchHistoryEntries()
        #expect(fetched.count == 1)
        #expect(fetched[0].id == entryID)
        #expect(fetched[0].failedAudioFileURL == savedAudioURL)

        let storeURL = SwiftDataStorageRepository.storeURL(inContainerURL: containerURL)
        #expect(FileManager.default.fileExists(atPath: storeURL.path))
    }

    @Test("SwiftDataStorageRepository.onDisk(inContainerURL:) defaults audioFileStore to the shared container and deletes failed audio files on cleanup")
    func containerOnDiskDefaultsAudioFileStoreForCleanup() throws {
        let containerURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("vriting-appgroup-cleanup-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: containerURL, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: containerURL) }

        let audioDir = AudioFileStore.failedAudioDirectory(inContainerURL: containerURL)
        let audioStore = try AudioFileStore(baseDirectory: audioDir)
        let entryID = UUID()
        let savedAudioURL = try audioStore.persistAudio(
            CapturedAudio(data: Data([0x52, 0x49, 0x46, 0x46]), mimeType: "audio/wav", duration: 1.0),
            for: entryID
        )
        #expect(FileManager.default.fileExists(atPath: savedAudioURL.path))

        // Omit explicit audioFileStore; repository must default to container's FailedAudio store
        let repo = try SwiftDataStorageRepository.onDisk(inContainerURL: containerURL)
        let failed = HistoryEntry.failed(
            id: entryID,
            promptPresetID: PromptPreset.builtInDefaultID,
            promptPresetName: PromptPreset.builtInDefault.name,
            targetLanguage: .english,
            modelID: UserPreferences.defaultModelID,
            audioFilePath: savedAudioURL.path,
            audioMimeType: "audio/wav",
            errorMessage: "Offline"
        )
        try repo.saveHistoryEntry(failed)
        try repo.deleteHistoryEntry(id: entryID)

        #expect(!FileManager.default.fileExists(atPath: savedAudioURL.path))
    }

    @Test("VritingAppGroup throws descriptive error when container URL is unavailable")
    func throwsWhenAppGroupContainerUnavailable() {
        #expect(throws: AppGroupContainerError.containerUnavailable(identifier: "group.invalid.missing")) {
            _ = try VritingAppGroup.resolveContainerURL(
                identifier: "group.invalid.missing",
                locator: { _ in nil }
            )
        }
    }

    @Test("VritingRuntimeConfiguration resolves build-time Info.plist GEMINI_API_KEY and ignores unresolved placeholders")
    func resolvesRuntimeConfiguration() {
        let valid = VritingRuntimeConfiguration.resolve(
            infoDictionary: [
                "GEMINI_API_KEY": "AIza-test-ios-key",
                "VRITING_API_BASE_URL": "https://proxy.example.com"
            ],
            environment: [:]
        )
        #expect(valid.gemini.isConfigured == true)
        #expect(valid.gemini.apiKey == "AIza-test-ios-key")
        #expect(valid.gemini.baseURL.absoluteString == "https://proxy.example.com")

        let placeholder = VritingRuntimeConfiguration.resolve(
            infoDictionary: ["GEMINI_API_KEY": "$(GEMINI_API_KEY)"],
            environment: ["GEMINI_API_KEY": "your_gemini_api_key_here"]
        )
        #expect(placeholder.gemini.isConfigured == false)
        #expect(placeholder.gemini.apiKey.isEmpty)
    }
}
