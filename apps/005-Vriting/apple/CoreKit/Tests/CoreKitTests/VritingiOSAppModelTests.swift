import Foundation
import Testing
@testable import CoreKit

@MainActor
private final class MockIOSAudioCapture: AudioCapturing {
    var startError: Error?
    var stopResult: Result<CapturedAudio, Error> = .success(
        CapturedAudio(data: Data([0x01, 0x02, 0x03, 0x04]), mimeType: "audio/wav", duration: 1.2)
    )
    var levelHandler: (@Sendable (Float) -> Void)?
    var cancelCount = 0

    func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws {
        if let startError { throw startError }
        levelHandler = onLevelUpdate
    }

    func stopCapture() async throws -> CapturedAudio {
        try stopResult.get()
    }

    func cancelCapture() async {
        cancelCount += 1
    }
}

private final class MockIOSGenerator: StructuredOutputGenerating, @unchecked Sendable {
    var results: [Result<String, Error>] = [.success("Structured mobile note")]
    private(set) var callCount = 0
    private(set) var lastLanguage: TargetLanguage?
    private(set) var lastModelID: String?
    private(set) var lastPreset: PromptPreset?

    func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String
    ) async throws -> String {
        callCount += 1
        lastLanguage = targetLanguage
        lastModelID = modelID
        lastPreset = preset
        let next = results.isEmpty ? .success("Fallback output") : results.removeFirst()
        return try next.get()
    }
}

@MainActor
private final class MockIOSClipboard: ClipboardAccessing {
    private(set) var writtenStrings: [String] = []
    var changeCount: Int = 0

    func snapshot() -> ClipboardSnapshot { ClipboardSnapshot(items: []) }

    func writeString(_ text: String) {
        writtenStrings.append(text)
        changeCount += 1
    }

    func restore(_ snapshot: ClipboardSnapshot) {}
}

@MainActor
private final class MockIOSAudioPlayer: AudioPlaying {
    private(set) var playingURL: URL?
    private(set) var playCount = 0
    private(set) var stopCount = 0
    var playError: Error?
    private var finishHandler: (@MainActor () -> Void)?

    func play(url: URL, onFinish: @escaping @MainActor () -> Void) throws {
        if let playError { throw playError }
        playCount += 1
        playingURL = url
        finishHandler = onFinish
    }

    func stop() {
        stopCount += 1
        playingURL = nil
        finishHandler = nil
    }

    func simulateFinish() {
        playingURL = nil
        let cb = finishHandler
        finishHandler = nil
        cb?()
    }
}

@MainActor
private final class MockIOSPermissionsChecker: IOSPermissionsChecking {
    var status = IOSPermissionsSnapshot(
        microphone: .notDetermined,
        isKeyboardEnabled: false,
        isAppGroupAccessible: true
    )
    var requestedMicrophoneResult: MicrophoneAuthorizationState = .granted
    private(set) var openSettingsCallCount = 0

    func currentStatus() -> IOSPermissionsSnapshot {
        status
    }

    func requestMicrophoneAccess() async -> MicrophoneAuthorizationState {
        status.microphone = requestedMicrophoneResult
        return requestedMicrophoneResult
    }

    func openSystemSettings() {
        openSettingsCallCount += 1
    }
}

private final class MockIOSAudioFileStore: FailedAudioStoring, @unchecked Sendable {
    private var stored: [URL: CapturedAudio] = [:]

    func persistAudio(_ audio: CapturedAudio, for entryID: UUID) throws -> URL {
        let url = URL(fileURLWithPath: "/tmp/ios-mock-\(entryID.uuidString).wav")
        stored[url] = audio
        return url
    }

    func loadAudio(at url: URL, mimeType: String) throws -> CapturedAudio {
        guard let audio = stored[url] else {
            throw NSError(domain: "MockIOSAudioFileStore", code: 404)
        }
        return audio
    }

    func removeAudio(at url: URL) {
        stored.removeValue(forKey: url)
    }
}

@Suite("Tickets #226 & #227 — iOS Host App Model (HUD, Permissions, History, Presets & Settings)")
@MainActor
struct VritingiOSAppModelTests {
    private func makeFixture() throws -> (
        model: VritingiOSAppModel,
        capture: MockIOSAudioCapture,
        generator: MockIOSGenerator,
        clipboard: MockIOSClipboard,
        player: MockIOSAudioPlayer,
        permissions: MockIOSPermissionsChecker,
        repository: SwiftDataStorageRepository
    ) {
        let audioStore = MockIOSAudioFileStore()
        let repository = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = MockIOSAudioCapture()
        let generator = MockIOSGenerator()
        let clipboard = MockIOSClipboard()
        let player = MockIOSAudioPlayer()
        let permissions = MockIOSPermissionsChecker()
        let model = try VritingiOSAppModel(
            audioCapture: capture,
            generator: generator,
            repository: repository,
            audioFileStore: audioStore,
            clipboard: clipboard,
            audioPlayer: player,
            permissionsChecker: permissions,
            isAPIKeyConfigured: true,
            autoDismissNanoseconds: 0
        )
        return (model, capture, generator, clipboard, player, permissions, repository)
    }

    // MARK: - Ticket #226: Dictation HUD, Waveform, Guardrails, Pasteboard & Permissions

    @Test("Dictation HUD transitions recording -> processing -> completed, updates waveform, saves history, and mirrors to pasteboard when enabled")
    func dictationHUDHappyPathAndPasteboardPreference() async throws {
        let fixture = try makeFixture()
        #expect(fixture.model.isHUDPresented == false)

        await fixture.model.startDictation()
        #expect(fixture.model.isHUDPresented == true)
        #expect(fixture.model.sessionState.isRecording == true)

        // Emit audio level tick and verify waveform reacts
        fixture.capture.levelHandler?(0.85)
        try await Task.sleep(nanoseconds: 30_000_000)
        #expect((fixture.model.waveformSamples.last ?? 0) > 0.2)

        await fixture.model.stopDictation()
        #expect(fixture.model.historyEntries.count == 1)
        #expect(fixture.model.historyEntries[0].structuredOutput == "Structured mobile note")
        #expect(fixture.clipboard.writtenStrings == ["Structured mobile note"])

        // Disable pasteboard mirroring preference and verify next session does NOT write to UIPasteboard
        fixture.model.updateMirrorOutputToPasteboard(false)
        #expect(fixture.model.preferences.mirrorOutputToPasteboard == false)
        fixture.generator.results = [.success("Second note without clipboard")]

        await fixture.model.startDictation()
        await fixture.model.stopDictation()
        #expect(fixture.model.historyEntries.count == 2)
        #expect(fixture.clipboard.writtenStrings == ["Structured mobile note"])
    }

    @Test("Cancelling recording dismisses HUD cleanly without calling Gemini or saving HistoryEntry")
    func cancellingRecordingAbortsCleanly() async throws {
        let fixture = try makeFixture()
        await fixture.model.startDictation()
        #expect(fixture.model.isHUDPresented == true)

        await fixture.model.cancelDictation()
        #expect(fixture.capture.cancelCount == 1)
        #expect(fixture.generator.callCount == 0)
        #expect(fixture.model.historyEntries.isEmpty)
        #expect(fixture.model.sessionState == .idle)
        #expect(fixture.model.isHUDPresented == false)
    }

    @Test("Silent or empty audio is caught before calling Gemini and surfaces noSpeechDetected guardrail")
    func silenceGuardrailSkipsGemini() async throws {
        let fixture = try makeFixture()
        fixture.capture.stopResult = .failure(AudioCaptureError.noSpeechDetected)

        await fixture.model.startDictation()
        await fixture.model.stopDictation()

        #expect(fixture.generator.callCount == 0)
        #expect(fixture.model.historyEntries.isEmpty)
    }

    @Test("Failed Gemini request retains failed audio HistoryEntry and HUD retry replaces it with Structured Output")
    func failedRequestRetainsAudioAndHUDRetryRecovers() async throws {
        let fixture = try makeFixture()
        fixture.generator.results = [
            .failure(GeminiClientError.httpError(statusCode: 503, message: "Service unavailable")),
            .success("Recovered Structured Output")
        ]

        await fixture.model.startDictation()
        await fixture.model.stopDictation()

        guard case let .failed(entryID, message) = fixture.model.sessionState, let failedID = entryID else {
            Issue.record("Expected failed HUD state with retained historyEntryID")
            return
        }
        #expect(message.contains("503"))
        #expect(fixture.model.isHUDPresented == true)
        #expect(fixture.model.historyEntries.count == 1)
        #expect(fixture.model.historyEntries[0].isFailed == true)

        await fixture.model.retryFailedSessionFromHUD(entryID: failedID)

        #expect(fixture.model.historyEntries.count == 1)
        #expect(fixture.model.historyEntries[0].id == failedID)
        #expect(fixture.model.historyEntries[0].isFailed == false)
        #expect(fixture.model.historyEntries[0].structuredOutput == "Recovered Structured Output")
        #expect(fixture.clipboard.writtenStrings == ["Recovered Structured Output"])
    }

    @Test("Permissions onboarding tracks Microphone, keyboard enablement, Full Access, and opens iOS Settings")
    func permissionsOnboardingChecksAndRequestsAccess() async throws {
        let fixture = try makeFixture()
        #expect(fixture.model.permissions.microphone == .notDetermined)
        #expect(fixture.model.permissions.isOnboardingComplete == false)

        await fixture.model.requestMicrophonePermission()
        #expect(fixture.model.permissions.microphone == .granted)

        fixture.permissions.status.isKeyboardEnabled = true
        fixture.permissions.status.isAppGroupAccessible = true
        fixture.model.refreshPermissions()
        #expect(fixture.model.permissions.isOnboardingComplete == true)

        fixture.model.openSystemSettings()
        #expect(fixture.permissions.openSettingsCallCount == 1)
    }

    // MARK: - Ticket #227: History Management, Play/Retry, Prompt Presets CRUD & Settings

    @Test("History management supports search filtering, copy, inline edit, playback toggle, retry replacement, and deletion")
    func historyManagementFullFlow() async throws {
        let fixture = try makeFixture()
        fixture.generator.results = [
            .success("Quarterly roadmap bullet points"),
            .failure(GeminiClientError.networkFailure("Timed out")),
            .success("Retried meeting follow-up")
        ]

        // 1. Completed entry
        await fixture.model.startDictation()
        await fixture.model.stopDictation()
        let completedID = try #require(fixture.model.historyEntries.first?.id)

        // 2. Failed entry
        await fixture.model.startDictation()
        await fixture.model.stopDictation()
        let failedEntry = try #require(fixture.model.historyEntries.first(where: { $0.isFailed }))

        // Search filtering
        fixture.model.searchQuery = "roadmap"
        #expect(fixture.model.filteredHistoryEntries.map(\.id) == [completedID])
        fixture.model.searchQuery = ""
        #expect(fixture.model.filteredHistoryEntries.count == 2)

        // Inline edit
        fixture.model.updateHistoryEntryOutput(id: completedID, newOutput: "Edited quarterly roadmap")
        #expect(fixture.model.historyEntries.first(where: { $0.id == completedID })?.structuredOutput == "Edited quarterly roadmap")

        // One-tap copy
        let editedEntry = try #require(fixture.model.historyEntries.first(where: { $0.id == completedID }))
        fixture.model.copyHistoryEntry(editedEntry)
        #expect(fixture.clipboard.writtenStrings.last == "Edited quarterly roadmap")

        // Play / Stop failed audio
        fixture.model.togglePlayback(for: failedEntry)
        #expect(fixture.model.playingEntryID == failedEntry.id)
        #expect(fixture.player.playCount == 1)
        fixture.model.togglePlayback(for: failedEntry)
        #expect(fixture.model.playingEntryID == nil)
        #expect(fixture.player.stopCount == 1)

        // Retry failed entry in place from History list
        await fixture.model.retryHistoryEntry(failedEntry.id)
        let promoted = try #require(fixture.model.historyEntries.first(where: { $0.id == failedEntry.id }))
        #expect(promoted.isFailed == false)
        #expect(promoted.structuredOutput == "Retried meeting follow-up")

        // Delete entry
        fixture.model.deleteHistoryEntry(id: completedID)
        #expect(fixture.model.historyEntries.count == 1)
        #expect(fixture.model.historyEntries[0].id == failedEntry.id)
    }

    @Test("Prompt Preset CRUD, Active Prompt persistence, built-in protection, and Target Language / Model ID settings apply to next Dictation Session")
    func promptPresetCRUDAndSettingsPersistence() async throws {
        let fixture = try makeFixture()

        // Create custom preset
        let created = try fixture.model.savePromptPreset(
            id: nil,
            name: "Slack Update",
            instructions: "Format as short Slack bullet points."
        )
        #expect(fixture.model.promptPresets.contains(where: { $0.id == created.id }))

        // Edit custom preset
        _ = try fixture.model.savePromptPreset(
            id: created.id,
            name: "Slack Daily",
            instructions: "Format as concise Slack daily update."
        )
        #expect(fixture.model.promptPresets.first(where: { $0.id == created.id })?.name == "Slack Daily")

        // Select Active Prompt + configure Target Language & Model ID
        fixture.model.selectActivePrompt(id: created.id)
        fixture.model.updateTargetLanguage(.traditionalChinese)
        fixture.model.updateModelID("gemini-3.5-flash-lite")

        #expect(fixture.model.activePrompt.id == created.id)
        #expect(try fixture.repository.loadPreferences().activePromptID == created.id)
        #expect(try fixture.repository.loadPreferences().targetLanguage == .traditionalChinese)
        #expect(try fixture.repository.loadPreferences().modelID == "gemini-3.5-flash-lite")

        // Verify next Dictation Session honors these persisted selections
        await fixture.model.startDictation()
        await fixture.model.stopDictation()
        #expect(fixture.generator.lastPreset?.id == created.id)
        #expect(fixture.generator.lastLanguage == .traditionalChinese)
        #expect(fixture.generator.lastModelID == "gemini-3.5-flash-lite")

        // Built-in default cannot be deleted
        fixture.model.deletePromptPreset(id: PromptPreset.builtInDefaultID)
        #expect(fixture.model.promptPresets.contains(where: { $0.id == PromptPreset.builtInDefaultID }))
        #expect(fixture.model.lastErrorMessage != nil)

        // Deleting active custom preset falls back to built-in default
        fixture.model.deletePromptPreset(id: created.id)
        #expect(!fixture.model.promptPresets.contains(where: { $0.id == created.id }))
        #expect(fixture.model.activePrompt.id == PromptPreset.builtInDefaultID)
    }

    @Test("Starting dictation checks microphone permission, surfaces denied failure without capturing, and ignores re-entrant starts while recording")
    func startDictationRespectsMicrophonePermissionAndReentrancy() async throws {
        let fixture = try makeFixture()
        fixture.permissions.status.microphone = .denied

        await fixture.model.startDictation(fromKeyboardExtension: true)
        #expect(fixture.model.isHUDPresented == true)
        #expect(fixture.model.sessionState.isRecording == false)
        if case let .failed(entryID, message) = fixture.model.sessionState {
            #expect(entryID == nil)
            #expect(message.contains("Settings"))
        } else {
            Issue.record("Expected failed state when microphone permission is denied")
        }

        // Grant permission and start an extension-triggered session
        fixture.permissions.status.microphone = .granted
        await fixture.model.startDictation(fromKeyboardExtension: true)
        #expect(fixture.model.sessionState.isRecording == true)
        #expect(fixture.model.isExtensionTriggeredSession == true)

        // Re-entrant standalone start while already recording must NOT clobber isExtensionTriggeredSession
        await fixture.model.startDictation(fromKeyboardExtension: false)
        #expect(fixture.model.isExtensionTriggeredSession == true)
        #expect(fixture.model.sessionState.isRecording == true)

        await fixture.model.cancelDictation()
    }

    @Test("Audio session interruption transitions active recording to failed immediately, ignores idle/processing states, and allows clean restart")
    func audioInterruptionTransitionsActiveRecordingAndAllowsRestart() async throws {
        let fixture = try makeFixture()
        fixture.permissions.status.microphone = .granted

        // Interruption while idle is a safe no-op
        fixture.model.handleAudioInterruption()
        #expect(fixture.model.sessionState == .idle)
        #expect(fixture.model.isHUDPresented == false)

        // Start an extension-triggered recording, then simulate system audio interruption
        await fixture.model.startDictation(fromKeyboardExtension: true)
        #expect(fixture.model.sessionState.isRecording == true)
        #expect(fixture.model.isExtensionTriggeredSession == true)

        fixture.model.handleAudioInterruption()

        guard case let .failed(entryID, message) = fixture.model.sessionState else {
            Issue.record("Expected failed state immediately after audio interruption")
            return
        }
        #expect(entryID == nil)
        #expect(message == AudioCaptureError.interrupted.localizedDescription)
        #expect(fixture.model.isHUDPresented == true)
        #expect(fixture.model.isExtensionTriggeredSession == true)

        // Repeated interruption while already failed must not clear the error or dismiss the HUD
        fixture.model.handleAudioInterruption()
        if case .failed = fixture.model.sessionState {
            // Expected
        } else {
            Issue.record("Expected failed state to remain intact on duplicate interruption")
        }

        // User can start a fresh Dictation Session cleanly after interruption
        await fixture.model.startDictation(fromKeyboardExtension: fixture.model.isExtensionTriggeredSession)
        #expect(fixture.model.sessionState.isRecording == true)
        await fixture.model.stopDictation()
        #expect(fixture.model.historyEntries.count == 1)
        #expect(fixture.model.historyEntries[0].structuredOutput == "Structured mobile note")
    }

    @Test("Stay-in-App remote keyboard commands run dictation in background, guard with background task, and keep standby ready")
    func remoteKeyboardCommandsAndBackgroundStandby() async throws {
        @MainActor
        final class MockStandbyController: BackgroundAudioStandbyControlling {
            var isBackgroundStandbyActive = false
            var onBackgroundStandbyChanged: (@MainActor (Bool) -> Void)?
            private(set) var enableCount = 0
            private(set) var disableCount = 0

            func enableBackgroundStandby() throws {
                enableCount += 1
                isBackgroundStandbyActive = true
                onBackgroundStandbyChanged?(true)
            }

            func disableBackgroundStandby() {
                disableCount += 1
                isBackgroundStandbyActive = false
                onBackgroundStandbyChanged?(false)
            }
        }

        @MainActor
        final class MockBackgroundTaskExecutor: BackgroundTaskExecuting {
            private(set) var begunNames: [String] = []
            private(set) var endedIDs: [Int] = []
            private var nextID = 10

            func beginTask(named name: String, onExpiration: @escaping @MainActor () -> Void) -> Int {
                begunNames.append(name)
                let id = nextID
                nextID += 1
                return id
            }

            func endTask(_ identifier: Int) {
                endedIDs.append(identifier)
            }
        }

        @MainActor
        final class MockAppGroupStore: AppGroupHandoffStore {
            var isAvailable = true
            var snapshot = HandoffSnapshot.empty
            var hostHeartbeatAt: Date?
            var command: KeyboardCommand?

            func loadSnapshot() -> HandoffSnapshot { snapshot }
            func saveSnapshot(_ snapshot: HandoffSnapshot) throws { self.snapshot = snapshot.bounded() }
            func consumePendingInsertion() -> PendingInsertionToken? {
                let token = snapshot.pendingInsertion
                snapshot.pendingInsertion = nil
                return token
            }
            func enqueueKeyboardCommand(_ command: KeyboardCommand) throws { self.command = command }
            func consumeKeyboardCommand() -> KeyboardCommand? {
                let next = command
                command = nil
                return next
            }
            func recordHostHeartbeat(_ date: Date?) { hostHeartbeatAt = date }
        }

        @MainActor
        final class StubNotifier: CrossProcessNotifying {
            private(set) var postCount = 0
            func postNotification() { postCount += 1 }
            func startObserving(_ handler: @escaping @MainActor () -> Void) {}
            func stopObserving() {}
        }

        let store = MockAppGroupStore()
        let hostHandoff = HostHandoffCoordinator(
            handoffStore: store,
            notifier: StubNotifier(),
            incomingNotifier: StubNotifier()
        )
        let standby = MockStandbyController()
        let bgExecutor = MockBackgroundTaskExecutor()
        let audioStore = MockIOSAudioFileStore()
        let repository = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let capture = MockIOSAudioCapture()
        let generator = MockIOSGenerator()
        generator.results = [.success("Dictated without leaving app")]
        let clipboard = MockIOSClipboard()
        let player = MockIOSAudioPlayer()
        let permissions = MockIOSPermissionsChecker()
        permissions.status.microphone = .granted

        let model = try VritingiOSAppModel(
            audioCapture: capture,
            generator: generator,
            repository: repository,
            audioFileStore: audioStore,
            clipboard: clipboard,
            audioPlayer: player,
            permissionsChecker: permissions,
            handoffCoordinator: hostHandoff,
            backgroundStandby: standby,
            backgroundTaskExecutor: bgExecutor,
            isAPIKeyConfigured: true,
            autoDismissNanoseconds: 0
        )

        #expect(await model.enableBackgroundMicStandby() == true)
        #expect(model.isBackgroundMicReady == true)
        #expect(store.snapshot.isBackgroundMicReady == true)
        #expect(store.hostHeartbeatAt != nil)

        await model.handleKeyboardCommand(KeyboardCommand(kind: .startDictation, presetID: PromptPreset.builtInDefaultID))
        #expect(model.sessionState.isRecording == true)
        #expect(model.isExtensionTriggeredSession == true)

        await model.handleKeyboardCommand(KeyboardCommand(kind: .stopDictation))
        #expect(bgExecutor.begunNames == ["VritingBackgroundGemini"])
        #expect(bgExecutor.endedIDs == [10])
        #expect(store.snapshot.pendingInsertion?.structuredOutput == "Dictated without leaving app")
        #expect(clipboard.writtenStrings == ["Dictated without leaving app"])
        #expect(model.isBackgroundMicReady == true)

        model.disableBackgroundMicStandby()
        #expect(standby.disableCount == 1)
        #expect(model.isBackgroundMicReady == false)
        #expect(store.hostHeartbeatAt == nil)
    }

    @Test("Opening vriting://dictate starts standby + recording, invokes auto-returner, and toggles manual return banner")
    func deepLinkInvokesAutoReturnerAndTogglesManualBanner() async throws {
        @MainActor
        final class MockStandby: BackgroundAudioStandbyControlling {
            var isBackgroundStandbyActive = false
            var onBackgroundStandbyChanged: (@MainActor (Bool) -> Void)?
            func enableBackgroundStandby() throws { isBackgroundStandbyActive = true }
            func disableBackgroundStandby() { isBackgroundStandbyActive = false }
        }

        @MainActor
        final class MockReturner: PreviousAppReturning {
            var shouldSucceed: Bool
            private(set) var callCount = 0

            init(shouldSucceed: Bool) {
                self.shouldSucceed = shouldSucceed
            }

            func returnToPreviousApp() -> Bool {
                callCount += 1
                return shouldSucceed
            }
        }

        let audioStore = MockIOSAudioFileStore()
        let repository = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let permissions = MockIOSPermissionsChecker()
        permissions.status.microphone = .granted

        let succeedingReturner = MockReturner(shouldSucceed: true)
        let modelAuto = try VritingiOSAppModel(
            audioCapture: MockIOSAudioCapture(),
            generator: MockIOSGenerator(),
            repository: repository,
            audioFileStore: audioStore,
            clipboard: MockIOSClipboard(),
            audioPlayer: MockIOSAudioPlayer(),
            permissionsChecker: permissions,
            backgroundStandby: MockStandby(),
            previousAppReturner: succeedingReturner,
            autoReturnDelayNanoseconds: 0,
            isAPIKeyConfigured: true,
            autoDismissNanoseconds: 0
        )

        #expect(await modelAuto.handleIncomingURL(VritingDeepLink.dictateURL()) == true)
        #expect(succeedingReturner.callCount == 1)
        #expect(modelAuto.isBackgroundMicReady == true)
        #expect(modelAuto.sessionState.isRecording == true)
        #expect(modelAuto.showsManualReturnBanner == false)
        await modelAuto.cancelDictation()

        let fallingBackReturner = MockReturner(shouldSucceed: false)
        let modelManual = try VritingiOSAppModel(
            audioCapture: MockIOSAudioCapture(),
            generator: MockIOSGenerator(),
            repository: try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore),
            audioFileStore: audioStore,
            clipboard: MockIOSClipboard(),
            audioPlayer: MockIOSAudioPlayer(),
            permissionsChecker: permissions,
            backgroundStandby: MockStandby(),
            previousAppReturner: fallingBackReturner,
            autoReturnDelayNanoseconds: 0,
            isAPIKeyConfigured: true,
            autoDismissNanoseconds: 0
        )

        #expect(await modelManual.handleIncomingURL(VritingDeepLink.dictateURL()) == true)
        #expect(fallingBackReturner.callCount == 1)
        #expect(modelManual.isBackgroundMicReady == true)
        #expect(modelManual.sessionState.isRecording == true)
        #expect(modelManual.showsManualReturnBanner == true)
        await modelManual.cancelDictation()
    }
}
