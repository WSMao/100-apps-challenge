import Foundation
import Testing
@testable import CoreKit

@MainActor
private final class InMemoryHandoffStore: AppGroupHandoffStore {
    var isAvailable: Bool
    var storedSnapshot: HandoffSnapshot
    private(set) var saveCount = 0

    init(isAvailable: Bool = true, initialSnapshot: HandoffSnapshot = .empty) {
        self.isAvailable = isAvailable
        self.storedSnapshot = initialSnapshot
    }

    func loadSnapshot() -> HandoffSnapshot {
        guard isAvailable else { return .empty }
        return storedSnapshot
    }

    func saveSnapshot(_ snapshot: HandoffSnapshot) throws {
        guard isAvailable else {
            throw HandoffStoreError.appGroupUnavailable
        }
        storedSnapshot = snapshot.bounded()
        saveCount += 1
    }

    func consumePendingInsertion() -> PendingInsertionToken? {
        guard isAvailable, let token = storedSnapshot.pendingInsertion else {
            return nil
        }
        var updated = storedSnapshot
        updated.pendingInsertion = nil
        storedSnapshot = updated
        return token
    }
}

@MainActor
private final class MockCrossProcessNotifier: CrossProcessNotifying {
    private(set) var postCount = 0
    private(set) var isObserving = false
    private var handler: (@MainActor () -> Void)?

    func postNotification() {
        postCount += 1
    }

    func startObserving(_ handler: @escaping @MainActor () -> Void) {
        self.handler = handler
        isObserving = true
    }

    func stopObserving() {
        handler = nil
        isObserving = false
    }

    func simulateIncomingNotification() {
        handler?()
    }
}

@MainActor
private final class MockHandoffAudioCapture: AudioCapturing {
    var stopAudio = CapturedAudio(data: Data([0x01, 0x02, 0x03]), mimeType: "audio/wav", duration: 1.0)
    func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws {}
    func stopCapture() async throws -> CapturedAudio { stopAudio }
    func cancelCapture() async {}
}

private final class MockHandoffGenerator: StructuredOutputGenerating, @unchecked Sendable {
    var output = "Ready for keyboard target insertion"
    private(set) var lastPresetID: UUID?

    func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String
    ) async throws -> String {
        lastPresetID = preset.id
        return output
    }
}

@MainActor
private final class MockHandoffClipboard: ClipboardAccessing {
    var changeCount = 0
    private(set) var written: [String] = []
    func snapshot() -> ClipboardSnapshot { ClipboardSnapshot(items: []) }
    func writeString(_ text: String) {
        written.append(text)
        changeCount += 1
    }
    func restore(_ snapshot: ClipboardSnapshot) {}
}

@MainActor
private final class MockHandoffPlayer: AudioPlaying {
    var playingURL: URL?
    func play(url: URL, onFinish: @escaping @MainActor () -> Void) throws {}
    func stop() {}
}

@MainActor
private final class MockHandoffPermissions: IOSPermissionsChecking {
    func currentStatus() -> IOSPermissionsSnapshot {
        IOSPermissionsSnapshot(microphone: .granted, isKeyboardEnabled: true, isAppGroupAccessible: true)
    }
    func requestMicrophoneAccess() async -> MicrophoneAuthorizationState { .granted }
    func openSystemSettings() {}
}

private final class MockHandoffAudioStore: FailedAudioStoring, @unchecked Sendable {
    func persistAudio(_ audio: CapturedAudio, for entryID: UUID) throws -> URL {
        URL(fileURLWithPath: "/tmp/handoff-\(entryID.uuidString).wav")
    }
    func loadAudio(at url: URL, mimeType: String) throws -> CapturedAudio {
        CapturedAudio(data: Data([0x01]), mimeType: mimeType, duration: 1)
    }
    func removeAudio(at url: URL) {}
}

@Suite("Ticket #228 — App Group Handoff Coordinator, URL Scheme Deep-Link & Insertion Seams")
@MainActor
struct HandoffCoordinatorTests {
    @Test("VritingDeepLink builds dictate URL with optional preset ID and parses valid, missing, and invalid parameters")
    func deepLinkGenerationAndParsing() throws {
        let presetID = UUID()
        let urlWithPreset = VritingDeepLink.dictateURL(presetID: presetID)
        #expect(urlWithPreset.scheme == "vriting")
        #expect(urlWithPreset.host == "dictate")
        #expect(VritingDeepLink.parse(urlWithPreset) == .dictate(presetID: presetID, source: "keyboard"))

        let bareURL = try #require(URL(string: "vriting://dictate"))
        #expect(VritingDeepLink.parse(bareURL) == .dictate(presetID: nil, source: nil))

        // Invalid UUID parameter gracefully falls back to nil presetID so Active Prompt is used
        let malformedPresetURL = try #require(URL(string: "vriting://dictate?preset=not-a-valid-uuid&source=keyboard"))
        #expect(VritingDeepLink.parse(malformedPresetURL) == .dictate(presetID: nil, source: "keyboard"))

        // Unrelated schemes or actions are rejected
        let wrongScheme = try #require(URL(string: "https://dictate?preset=\(presetID.uuidString)"))
        #expect(VritingDeepLink.parse(wrongScheme) == nil)

        let wrongAction = try #require(URL(string: "vriting://settings"))
        #expect(VritingDeepLink.parse(wrongAction) == nil)
    }

    @Test("UserDefaultsAppGroupHandoffStore enforces single-consume pending insertion and bounds snapshot size")
    func singleConsumeAndSnapshotBounds() throws {
        let suiteName = "com.wsmao.vriting.test.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = UserDefaultsAppGroupHandoffStore(userDefaults: defaults)
        #expect(store.isAvailable == true)

        let longText = String(repeating: "a", count: 6_000)
        let manyHistory = (0..<20).map { idx in
            HandoffHistorySummary(
                id: UUID(),
                createdAt: Date(timeIntervalSince1970: TimeInterval(1_700_000_000 + idx)),
                promptPresetName: "Preset \(idx)",
                previewText: longText,
                fullText: longText
            )
        }
        let manyPrompts = (0..<30).map { idx in
            HandoffPromptSummary(id: UUID(), name: "Prompt \(idx)")
        }
        let token = PendingInsertionToken(
            id: UUID(),
            structuredOutput: "One-time insertion text",
            createdAt: Date(),
            promptPresetName: "Email"
        )
        let oversized = HandoffSnapshot(
            sessionStatus: .completed,
            activePromptID: PromptPreset.builtInDefaultID,
            activePromptName: PromptPreset.builtInDefault.name,
            availablePrompts: manyPrompts,
            pendingInsertion: token,
            recentHistory: manyHistory,
            lastErrorMessage: nil,
            updatedAt: Date()
        )

        try store.saveSnapshot(oversized)
        let loaded = store.loadSnapshot()
        #expect(loaded.recentHistory.count == HandoffSnapshot.maxHistorySummaries)
        #expect(loaded.availablePrompts.count == HandoffSnapshot.maxPromptSummaries)
        #expect((loaded.recentHistory.first?.previewText.count ?? 0) <= HandoffSnapshot.maxPreviewLength)
        #expect((loaded.recentHistory.first?.fullText.count ?? 0) <= HandoffSnapshot.maxEntryTextLength)

        // First consume returns token; second consume returns nil (prevents duplicate paste)
        let first = store.consumePendingInsertion()
        #expect(first?.id == token.id)
        #expect(first?.structuredOutput == "One-time insertion text")

        let second = store.consumePendingInsertion()
        #expect(second == nil)
        #expect(store.loadSnapshot().pendingInsertion == nil)
    }

    @Test("UserDefaultsAppGroupHandoffStore degrades gracefully when App Group / Full Access is unavailable")
    func unavailableAppGroupDegradesGracefully() {
        let store = UserDefaultsAppGroupHandoffStore(userDefaults: nil)
        #expect(store.isAvailable == false)
        #expect(store.loadSnapshot().recentHistory.isEmpty)
        #expect(store.consumePendingInsertion() == nil)

        #expect(throws: HandoffStoreError.appGroupUnavailable) {
            try store.saveSnapshot(.empty)
        }
    }

    @Test("Opening vriting://dictate?preset=... in Host App launches Dictation HUD with requested preset, saves History, queues pending insertion token, posts Darwin notification, and shows return prompt")
    func hostAppHandlesDeepLinkAndPublishesSingleConsumeHandoff() async throws {
        let audioStore = MockHandoffAudioStore()
        let repository = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let emailPreset = PromptPreset(name: "Email Reply", instructions: "Write a concise email.")
        try repository.savePromptPreset(emailPreset)

        let handoffStore = InMemoryHandoffStore()
        let notifier = MockCrossProcessNotifier()
        let hostCoordinator = HostHandoffCoordinator(handoffStore: handoffStore, notifier: notifier)

        let capture = MockHandoffAudioCapture()
        let generator = MockHandoffGenerator()
        let clipboard = MockHandoffClipboard()
        let model = try VritingiOSAppModel(
            audioCapture: capture,
            generator: generator,
            repository: repository,
            audioFileStore: audioStore,
            clipboard: clipboard,
            audioPlayer: MockHandoffPlayer(),
            permissionsChecker: MockHandoffPermissions(),
            handoffCoordinator: hostCoordinator,
            isAPIKeyConfigured: true,
            autoDismissNanoseconds: 0
        )

        let url = VritingDeepLink.dictateURL(presetID: emailPreset.id)
        let handled = await model.handleIncomingURL(url)
        #expect(handled == true)
        #expect(model.isExtensionTriggeredSession == true)
        #expect(model.isHUDPresented == true)
        #expect(model.activePrompt.id == emailPreset.id)
        #expect(model.sessionState.isRecording == true)

        await model.stopDictation()

        #expect(generator.lastPresetID == emailPreset.id)
        #expect(model.historyEntries.count == 1)
        #expect(model.historyEntries[0].structuredOutput == "Ready for keyboard target insertion")
        #expect(model.returnToAppOutput == "Ready for keyboard target insertion")
        #expect(model.isHUDPresented == true)

        let snapshot = handoffStore.loadSnapshot()
        #expect(snapshot.pendingInsertion?.structuredOutput == "Ready for keyboard target insertion")
        #expect(snapshot.recentHistory.count == 1)
        #expect(snapshot.activePromptID == emailPreset.id)
        #expect(notifier.postCount >= 1)

        // Single-consume check + Host App clears stale return prompt once keyboard consumed it
        #expect(handoffStore.consumePendingInsertion()?.structuredOutput == "Ready for keyboard target insertion")
        #expect(handoffStore.consumePendingInsertion() == nil)

        model.clearReturnPromptIfConsumed()
        #expect(model.returnToAppOutput == nil)
        #expect(model.isHUDPresented == false)
    }

    @Test("Opening vriting://dictate with an unknown preset UUID falls back safely to current Active Prompt")
    func unknownPresetUUIDFallsBackToActivePrompt() async throws {
        let audioStore = MockHandoffAudioStore()
        let repository = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let model = try VritingiOSAppModel(
            audioCapture: MockHandoffAudioCapture(),
            generator: MockHandoffGenerator(),
            repository: repository,
            audioFileStore: audioStore,
            clipboard: MockHandoffClipboard(),
            audioPlayer: MockHandoffPlayer(),
            permissionsChecker: MockHandoffPermissions(),
            handoffCoordinator: HostHandoffCoordinator(
                handoffStore: InMemoryHandoffStore(),
                notifier: MockCrossProcessNotifier()
            ),
            isAPIKeyConfigured: true,
            autoDismissNanoseconds: 0
        )

        let unknownURL = VritingDeepLink.dictateURL(presetID: UUID())
        let handled = await model.handleIncomingURL(unknownURL)
        #expect(handled == true)
        #expect(model.activePrompt.id == PromptPreset.builtInDefaultID)
        await model.cancelDictation()
    }

    @Test("HandoffHistorySummary ignores failed entries and whitespace-only outputs")
    func handoffHistorySummarySkipsFailedAndBlankEntries() {
        let failed = HistoryEntry.failed(
            promptPresetID: PromptPreset.builtInDefaultID,
            promptPresetName: "Default",
            targetLanguage: .auto,
            modelID: UserPreferences.defaultModelID,
            audioFilePath: "/tmp/fail.wav",
            audioMimeType: "audio/wav",
            errorMessage: "Timeout"
        )
        let blank = HistoryEntry.completed(
            promptPresetID: PromptPreset.builtInDefaultID,
            promptPresetName: "Default",
            targetLanguage: .auto,
            modelID: UserPreferences.defaultModelID,
            structuredOutput: "   \n  ",
            deliveryMode: .copied
        )
        #expect(HandoffHistorySummary.from(entry: failed) == nil)
        #expect(HandoffHistorySummary.from(entry: blank) == nil)
    }

    @Test("VritingiOSAppModel deallocates cleanly without retain cycles")
    func hostAppModelDeallocatesCleanly() throws {
        weak var weakModel: VritingiOSAppModel?
        do {
            let audioStore = MockHandoffAudioStore()
            let repository = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
            let model = try VritingiOSAppModel(
                audioCapture: MockHandoffAudioCapture(),
                generator: MockHandoffGenerator(),
                repository: repository,
                audioFileStore: audioStore,
                clipboard: MockHandoffClipboard(),
                audioPlayer: MockHandoffPlayer(),
                permissionsChecker: MockHandoffPermissions(),
                handoffCoordinator: HostHandoffCoordinator(
                    handoffStore: InMemoryHandoffStore(),
                    notifier: MockCrossProcessNotifier()
                ),
                isAPIKeyConfigured: true,
                autoDismissNanoseconds: 0
            )
            weakModel = model
            #expect(weakModel != nil)
        }
        #expect(weakModel == nil)
    }

    @Test("HandoffSnapshot.bounded retains activePromptID even when more than maxPromptSummaries exist")
    func boundedSnapshotPreservesActivePromptBeyondLimit() {
        let prompts = (0..<22).map { HandoffPromptSummary(id: UUID(), name: "Prompt \($0)") }
        let selected = prompts[20]
        let snapshot = HandoffSnapshot(
            activePromptID: selected.id,
            activePromptName: selected.name,
            availablePrompts: prompts
        ).bounded()

        #expect(snapshot.availablePrompts.count == HandoffSnapshot.maxPromptSummaries)
        #expect(snapshot.availablePrompts.contains(where: { $0.id == selected.id }))
    }

    @Test("Host App cold launch preserves keyboard-selected Active Prompt, republishes on prompt deletion, and never regresses sessionStatus on completion")
    func coldLaunchSyncPromptDeletePublishAndCleanCompletionStatus() async throws {
        let audioStore = MockHandoffAudioStore()
        let repository = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let customPreset = PromptPreset(name: "Notes", instructions: "Bullet list.")
        try repository.savePromptPreset(customPreset)

        // Simulate Keyboard Extension having switched Active Prompt while Host App was not running
        let initialSnapshot = HandoffSnapshot(
            sessionStatus: .idle,
            activePromptID: customPreset.id,
            activePromptName: customPreset.name,
            availablePrompts: [
                HandoffPromptSummary(preset: .builtInDefault),
                HandoffPromptSummary(preset: customPreset)
            ],
            updatedAt: Date()
        )
        let handoffStore = InMemoryHandoffStore(initialSnapshot: initialSnapshot)
        let hostToKeyboard = MockCrossProcessNotifier()
        let keyboardToHost = MockCrossProcessNotifier()
        let hostCoordinator = HostHandoffCoordinator(
            handoffStore: handoffStore,
            notifier: hostToKeyboard,
            incomingNotifier: keyboardToHost
        )

        let model = try VritingiOSAppModel(
            audioCapture: MockHandoffAudioCapture(),
            generator: MockHandoffGenerator(),
            repository: repository,
            audioFileStore: audioStore,
            clipboard: MockHandoffClipboard(),
            audioPlayer: MockHandoffPlayer(),
            permissionsChecker: MockHandoffPermissions(),
            handoffCoordinator: hostCoordinator,
            isAPIKeyConfigured: true,
            autoDismissNanoseconds: 0
        )

        // Cold launch must sync extension's Active Prompt instead of overwriting it
        #expect(model.activePrompt.id == customPreset.id)
        #expect(handoffStore.loadSnapshot().activePromptID == customPreset.id)

        // Completing an extension session publishes completed status + pending token + history without regressing
        let handleOK = await model.handleIncomingURL(VritingDeepLink.dictateURL(presetID: customPreset.id))
        #expect(handleOK == true)
        await model.stopDictation()
        #expect(handoffStore.loadSnapshot().pendingInsertion?.structuredOutput == "Ready for keyboard target insertion")
        #expect(handoffStore.loadSnapshot().recentHistory.count == 1)

        // When keyboard consumes and notifies keyboard->host, Host App clears return prompt automatically
        _ = handoffStore.consumePendingInsertion()
        keyboardToHost.simulateIncomingNotification()
        #expect(model.returnToAppOutput == nil)

        // Deleting the custom preset immediately removes it from the App Group snapshot
        model.deletePromptPreset(id: customPreset.id)
        let afterDelete = handoffStore.loadSnapshot()
        #expect(!afterDelete.availablePrompts.contains(where: { $0.id == customPreset.id }))
        #expect(afterDelete.activePromptID == PromptPreset.builtInDefaultID)
    }

    @Test("FileBackedAppGroupHandoffStore isolates snapshot, pending insertion, command, heartbeat, and prompt override atomically across processes")
    func fileBackedHandoffStoreCrossInstanceIsolation() throws {
        let tempContainer = FileManager.default.temporaryDirectory
            .appendingPathComponent("vriting-file-handoff-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempContainer) }

        let hostStore = try FileBackedAppGroupHandoffStore(containerURL: tempContainer)
        let keyboardStore = try FileBackedAppGroupHandoffStore(containerURL: tempContainer)

        let baseTime = Date(timeIntervalSince1970: 1_750_000_000)
        let emailID = UUID()
        let hostCoordinator = HostHandoffCoordinator(
            handoffStore: hostStore,
            notifier: MockCrossProcessNotifier(),
            incomingNotifier: MockCrossProcessNotifier()
        )

        hostCoordinator.recordHostHeartbeat(baseTime)
        hostCoordinator.queuePendingInsertion(
            structuredOutput: "Saved pending output",
            activePrompt: .builtInDefault,
            prompts: [.builtInDefault, PromptPreset(id: emailID, name: "Email", instructions: "Email")],
            historyEntries: [],
            isBackgroundMicReady: true,
            hostHeartbeatAt: baseTime
        )

        // Host publishing regular state afterwards must NOT clobber pending insertion in file-backed store
        hostCoordinator.publishSnapshot(
            sessionState: .idle,
            activePrompt: .builtInDefault,
            prompts: [.builtInDefault, PromptPreset(id: emailID, name: "Email", instructions: "Email")],
            historyEntries: [],
            isBackgroundMicReady: true,
            hostHeartbeatAt: baseTime
        )

        // Keyboard records Full Access, selects newer Active Prompt, enqueues command, and consumes pending insertion once
        keyboardStore.recordKeyboardFullAccessConfirmed()
        #expect(hostStore.hasConfirmedKeyboardFullAccess == true)

        try keyboardStore.recordKeyboardPromptSelection(
            id: emailID,
            name: "Email",
            updatedAt: Date().addingTimeInterval(60)
        )
        #expect(hostStore.loadSnapshot().activePromptID == emailID)

        try keyboardStore.enqueueKeyboardCommand(KeyboardCommand(kind: .startDictation, presetID: emailID))
        #expect(hostStore.consumeKeyboardCommand()?.kind == .startDictation)
        #expect(hostStore.consumeKeyboardCommand() == nil)

        #expect(keyboardStore.consumePendingInsertion()?.structuredOutput == "Saved pending output")
        #expect(keyboardStore.consumePendingInsertion() == nil)
    }
}
