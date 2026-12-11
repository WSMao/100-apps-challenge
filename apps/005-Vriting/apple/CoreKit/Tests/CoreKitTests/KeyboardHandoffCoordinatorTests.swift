import Foundation
import Testing
@testable import CoreKit

@MainActor
private final class MockKeyboardHandoffStore: AppGroupHandoffStore {
    var isAvailable: Bool
    var snapshot: HandoffSnapshot
    private(set) var saveCount = 0

    init(isAvailable: Bool = true, snapshot: HandoffSnapshot = .empty) {
        self.isAvailable = isAvailable
        self.snapshot = snapshot
    }

    func loadSnapshot() -> HandoffSnapshot {
        isAvailable ? snapshot : .empty
    }

    func saveSnapshot(_ snapshot: HandoffSnapshot) throws {
        guard isAvailable else { throw HandoffStoreError.appGroupUnavailable }
        self.snapshot = snapshot.bounded()
        saveCount += 1
    }

    func consumePendingInsertion() -> PendingInsertionToken? {
        guard isAvailable, let token = snapshot.pendingInsertion else { return nil }
        snapshot.pendingInsertion = nil
        return token
    }
}

@MainActor
private final class MockTextDocumentProxy: TextDocumentInserting {
    private(set) var insertedTexts: [String] = []
    private(set) var deleteBackwardCount = 0

    func insertText(_ text: String) {
        insertedTexts.append(text)
    }

    func deleteBackward() {
        deleteBackwardCount += 1
    }
}

@MainActor
private final class MockURLOpener: URLOpening {
    var shouldSucceed = true
    private(set) var openedURLs: [URL] = []

    @discardableResult
    func open(_ url: URL) -> Bool {
        openedURLs.append(url)
        return shouldSucceed
    }
}

@MainActor
private final class MockKeyboardNotifier: CrossProcessNotifying {
    private(set) var postCount = 0
    private var handler: (@MainActor () -> Void)?

    func postNotification() {
        postCount += 1
    }

    func startObserving(_ handler: @escaping @MainActor () -> Void) {
        self.handler = handler
    }

    func stopObserving() {
        handler = nil
    }

    func fire() {
        handler?()
    }
}

@Suite("Ticket #229 — Keyboard Extension Handoff, Prompt Switcher, Quick-Insert & Target Insertion")
@MainActor
struct KeyboardHandoffCoordinatorTests {
    @Test("Tapping dictate triggers vriting://dictate with selected Active Prompt via URLOpening seam")
    func dictateTriggersDeepLinkWithActivePrompt() {
        let emailID = UUID()
        let snapshot = HandoffSnapshot(
            sessionStatus: .idle,
            activePromptID: emailID,
            activePromptName: "Email",
            availablePrompts: [
                HandoffPromptSummary(preset: .builtInDefault),
                HandoffPromptSummary(id: emailID, name: "Email")
            ]
        )
        let store = MockKeyboardHandoffStore(snapshot: snapshot)
        let opener = MockURLOpener()
        let notifier = MockKeyboardNotifier()
        let coordinator = KeyboardHandoffCoordinator(
            handoffStore: store,
            urlOpener: opener,
            notifier: notifier,
            hasFullAccessProvider: { true }
        )

        let launched = coordinator.triggerDictation()
        #expect(launched == true)
        #expect(opener.openedURLs.count == 1)
        #expect(VritingDeepLink.parse(opener.openedURLs[0]) == .dictate(presetID: emailID, source: "keyboard"))
    }

    @Test("Returning to keyboard or receiving Darwin notification inserts pending Structured Output once without double-pasting")
    func singleConsumeTargetInsertionOnAppearAndNotification() {
        let token = PendingInsertionToken(
            structuredOutput: "Final structured message",
            promptPresetName: "Clean Structured Text"
        )
        let store = MockKeyboardHandoffStore(snapshot: HandoffSnapshot(pendingInsertion: token))
        let opener = MockURLOpener()
        let notifier = MockKeyboardNotifier()
        let proxy = MockTextDocumentProxy()

        let coordinator = KeyboardHandoffCoordinator(
            handoffStore: store,
            urlOpener: opener,
            notifier: notifier,
            hasFullAccessProvider: { true }
        )
        coordinator.startObserving(documentProxyProvider: { proxy })

        // First appear inserts pending output and consumes token
        let insertedOnAppear = coordinator.handleKeyboardWillAppear(documentProxy: proxy)
        #expect(insertedOnAppear == true)
        #expect(proxy.insertedTexts == ["Final structured message"])
        #expect(store.snapshot.pendingInsertion == nil)

        // Second appear + duplicate Darwin notification must NOT double-insert
        let insertedSecondAppear = coordinator.handleKeyboardWillAppear(documentProxy: proxy)
        #expect(insertedSecondAppear == false)
        notifier.fire()
        #expect(proxy.insertedTexts == ["Final structured message"])

        // New pending token arriving via Darwin notification inserts cleanly once
        store.snapshot.pendingInsertion = PendingInsertionToken(
            structuredOutput: "Second dictated thought",
            promptPresetName: "Email"
        )
        notifier.fire()
        #expect(proxy.insertedTexts == ["Final structured message", "Second dictated thought"])
        notifier.fire()
        #expect(proxy.insertedTexts == ["Final structured message", "Second dictated thought"])
    }

    @Test("Switching Active Prompt updates shared App Group snapshot and tapping a recent History chip or editing keys writes to proxy")
    func promptSwitcherRecentHistoryChipAndEditingKeys() {
        let slackID = UUID()
        let historyItem = HandoffHistorySummary(
            id: UUID(),
            createdAt: Date(),
            promptPresetName: "Slack",
            previewText: "Shipped Phase 2...",
            fullText: "Shipped Phase 2 iOS keyboard extension!"
        )
        let store = MockKeyboardHandoffStore(snapshot: HandoffSnapshot(
            activePromptID: PromptPreset.builtInDefaultID,
            activePromptName: PromptPreset.builtInDefault.name,
            availablePrompts: [
                HandoffPromptSummary(preset: .builtInDefault),
                HandoffPromptSummary(id: slackID, name: "Slack")
            ],
            recentHistory: [historyItem]
        ))
        let opener = MockURLOpener()
        let notifier = MockKeyboardNotifier()
        let proxy = MockTextDocumentProxy()
        let coordinator = KeyboardHandoffCoordinator(
            handoffStore: store,
            urlOpener: opener,
            notifier: notifier,
            hasFullAccessProvider: { true }
        )

        coordinator.selectActivePrompt(id: slackID)
        #expect(coordinator.snapshot.activePromptID == slackID)
        #expect(coordinator.snapshot.activePromptName == "Slack")
        #expect(store.snapshot.activePromptID == slackID)
        #expect(notifier.postCount == 1)

        // Next dictate trigger uses newly selected prompt
        _ = coordinator.triggerDictation()
        #expect(VritingDeepLink.parse(opener.openedURLs[0]) == .dictate(presetID: slackID, source: "keyboard"))

        // Quick-insert chip, return, and backspace
        coordinator.insertHistorySummary(historyItem, into: proxy)
        coordinator.insertReturn(into: proxy)
        coordinator.deleteBackward(in: proxy)
        #expect(proxy.insertedTexts == ["Shipped Phase 2 iOS keyboard extension!", "\n"])
        #expect(proxy.deleteBackwardCount == 1)
    }

    @Test("When Full Access is disabled, keyboard surfaces non-crashing guidance banner and blocks App Group handoff cleanly")
    func fullAccessDisabledShowsBannerWithoutCrashing() {
        let store = MockKeyboardHandoffStore(isAvailable: false)
        let opener = MockURLOpener()
        let notifier = MockKeyboardNotifier()
        let proxy = MockTextDocumentProxy()
        let coordinator = KeyboardHandoffCoordinator(
            handoffStore: store,
            urlOpener: opener,
            notifier: notifier,
            hasFullAccessProvider: { false }
        )

        #expect(coordinator.showsFullAccessBanner == true)
        #expect(coordinator.triggerDictation() == false)
        #expect(opener.openedURLs.isEmpty)
        #expect(coordinator.handleKeyboardWillAppear(documentProxy: proxy) == false)

        // Basic editing keys still work safely without Full Access
        coordinator.insertReturn(into: proxy)
        coordinator.deleteBackward(in: proxy)
        #expect(proxy.insertedTexts == ["\n"])
        #expect(proxy.deleteBackwardCount == 1)
    }

    @Test("KeyboardHandoffCoordinator deallocates cleanly without retain cycles after observing")
    func keyboardCoordinatorDeallocatesCleanly() {
        weak var weakCoordinator: KeyboardHandoffCoordinator?
        let notifier = MockKeyboardNotifier()
        let proxy = MockTextDocumentProxy()
        do {
            let coordinator = KeyboardHandoffCoordinator(
                handoffStore: MockKeyboardHandoffStore(),
                urlOpener: MockURLOpener(),
                notifier: notifier,
                hasFullAccessProvider: { true }
            )
            coordinator.startObserving(documentProxyProvider: { proxy })
            weakCoordinator = coordinator
            #expect(weakCoordinator != nil)
        }
        #expect(weakCoordinator == nil)
    }

    @Test("Keyboard Full Access confirmation heartbeat is recorded only when Full Access is granted and consumption notifies Host App")
    func fullAccessHeartbeatAndConsumptionNotification() throws {
        let suiteName = "com.wsmao.vriting.kb.heartbeat.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = UserDefaultsAppGroupHandoffStore(userDefaults: defaults)
        #expect(store.hasConfirmedKeyboardFullAccess == false)

        let opener = MockURLOpener()
        let incoming = MockKeyboardNotifier()
        let outgoing = MockKeyboardNotifier()

        // Without Full Access, heartbeat must stay false
        var granted = false
        let coordinator = KeyboardHandoffCoordinator(
            handoffStore: store,
            urlOpener: opener,
            notifier: incoming,
            outgoingNotifier: outgoing,
            hasFullAccessProvider: { granted }
        )
        #expect(store.hasConfirmedKeyboardFullAccess == false)

        // Once Full Access is enabled and keyboard refreshes, heartbeat becomes true
        granted = true
        let token = PendingInsertionToken(structuredOutput: "Hello iOS", promptPresetName: "Default")
        try store.saveSnapshot(HandoffSnapshot(pendingInsertion: token))

        let proxy = MockTextDocumentProxy()
        let inserted = coordinator.handleKeyboardWillAppear(documentProxy: proxy)
        #expect(store.hasConfirmedKeyboardFullAccess == true)
        #expect(inserted == true)
        #expect(proxy.insertedTexts == ["Hello iOS"])
        #expect(outgoing.postCount == 1)
    }

    @Test("Stay-in-App warm mic enqueues start/stop/cancel commands without app switch and falls back on stale heartbeat")
    func stayInAppRemoteCommandsAndHeartbeatFreshness() throws {
        let suiteName = "com.wsmao.vriting.kb.stayinapp.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = UserDefaultsAppGroupHandoffStore(userDefaults: defaults)
        let opener = MockURLOpener()
        let incoming = MockKeyboardNotifier()
        let outgoing = MockKeyboardNotifier()
        var currentDate = Date(timeIntervalSince1970: 1_000_000)

        let customPromptID = UUID()
        store.recordHostHeartbeat(currentDate)
        try store.saveSnapshot(
            HandoffSnapshot(
                sessionStatus: .idle,
                activePromptID: customPromptID,
                activePromptName: "Slack",
                availablePrompts: [HandoffPromptSummary(id: customPromptID, name: "Slack")],
                isBackgroundMicReady: true,
                hostHeartbeatAt: currentDate,
                updatedAt: currentDate
            )
        )

        let coordinator = KeyboardHandoffCoordinator(
            handoffStore: store,
            urlOpener: opener,
            notifier: incoming,
            outgoingNotifier: outgoing,
            heartbeatFreshnessSeconds: 35,
            nowProvider: { currentDate },
            hasFullAccessProvider: { true }
        )

        #expect(coordinator.isBackgroundMicReady == true)

        // First tap starts dictation via App Group command without opening Host App
        #expect(coordinator.triggerDictation() == true)
        #expect(opener.openedURLs.isEmpty)
        #expect(outgoing.postCount == 1)
        let startCmd = store.consumeKeyboardCommand()
        #expect(startCmd?.kind == .startDictation)
        #expect(startCmd?.presetID == customPromptID)

        // Host transitions snapshot to .recording; second tap enqueues .stopDictation without opening Host App
        try store.saveSnapshot(
            HandoffSnapshot(
                sessionStatus: .recording,
                activePromptID: customPromptID,
                activePromptName: "Slack",
                isBackgroundMicReady: true,
                hostHeartbeatAt: currentDate,
                updatedAt: currentDate
            )
        )
        #expect(coordinator.triggerDictation() == true)
        #expect(opener.openedURLs.isEmpty)
        #expect(outgoing.postCount == 2)
        #expect(store.consumeKeyboardCommand()?.kind == .stopDictation)

        // Remote cancel works cleanly
        #expect(coordinator.cancelRemoteDictation() == true)
        #expect(store.consumeKeyboardCommand()?.kind == .cancelDictation)

        // Host completes in background -> Darwin notification auto-inserts once into active text field
        let proxy = MockTextDocumentProxy()
        coordinator.startObserving(documentProxyProvider: { proxy })
        try store.saveSnapshot(
            HandoffSnapshot(
                sessionStatus: .completed,
                activePromptID: customPromptID,
                activePromptName: "Slack",
                pendingInsertion: PendingInsertionToken(
                    structuredOutput: "Structured in background!",
                    promptPresetName: "Slack"
                ),
                isBackgroundMicReady: true,
                hostHeartbeatAt: currentDate,
                updatedAt: currentDate
            )
        )
        incoming.fire()
        #expect(proxy.insertedTexts == ["Structured in background!"])
        incoming.fire()
        #expect(proxy.insertedTexts == ["Structured in background!"])

        // Stale heartbeat (>35s) marks background mic unready and falls back to URL deep-link once
        currentDate = currentDate.addingTimeInterval(40)
        coordinator.refresh()
        #expect(coordinator.isBackgroundMicReady == false)
        #expect(coordinator.triggerDictation() == true)
        #expect(opener.openedURLs.count == 1)
        #expect(VritingDeepLink.parse(opener.openedURLs[0]) == .dictate(presetID: customPromptID, source: "keyboard"))
    }

    @Test("Command ACK watchdog falls back to opening Host App when background Host App was killed")
    func commandAckWatchdogFallsBackWhenHostKilled() async throws {
        let suiteName = "com.wsmao.vriting.kb.watchdog.dead.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = UserDefaultsAppGroupHandoffStore(userDefaults: defaults)
        let opener = MockURLOpener()
        let incoming = MockKeyboardNotifier()
        let outgoing = MockKeyboardNotifier()
        let now = Date()
        let customPromptID = UUID()

        // Host App died recently so its 35s heartbeat is still fresh in App Group
        store.recordHostHeartbeat(now)
        try store.saveSnapshot(
            HandoffSnapshot(
                sessionStatus: .idle,
                activePromptID: customPromptID,
                activePromptName: "Email",
                availablePrompts: [HandoffPromptSummary(id: customPromptID, name: "Email")],
                isBackgroundMicReady: true,
                hostHeartbeatAt: now,
                updatedAt: now
            )
        )

        let coordinator = KeyboardHandoffCoordinator(
            handoffStore: store,
            urlOpener: opener,
            notifier: incoming,
            outgoingNotifier: outgoing,
            heartbeatFreshnessSeconds: 35,
            commandAckTimeoutNanoseconds: 40_000_000,
            nowProvider: { now },
            hasFullAccessProvider: { true }
        )

        // Tap sends remote start without immediate URL open
        #expect(coordinator.triggerDictation() == true)
        #expect(opener.openedURLs.isEmpty)

        // Wait deterministically for ACK watchdog to fire when Host App does not respond
        for _ in 0..<100 where opener.openedURLs.isEmpty {
            try await Task.sleep(nanoseconds: 20_000_000)
        }

        // Watchdog clears stale heartbeat/command and immediately launches vriting://dictate
        #expect(opener.openedURLs.count == 1)
        let openedURL = try #require(opener.openedURLs.first)
        #expect(VritingDeepLink.parse(openedURL) == .dictate(presetID: customPromptID, source: "keyboard"))
        #expect(store.hostHeartbeatAt == nil)
        #expect(store.consumeKeyboardCommand() == nil)
        #expect(coordinator.isBackgroundMicReady == false)
    }

    @Test("Command ACK watchdog cancels cleanly when live Host App acknowledges recording and recovers dead stop")
    func commandAckWatchdogCancelsOnLiveAckAndRecoversDeadStop() async throws {
        let suiteName = "com.wsmao.vriting.kb.watchdog.live.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = UserDefaultsAppGroupHandoffStore(userDefaults: defaults)
        let opener = MockURLOpener()
        let incoming = MockKeyboardNotifier()
        let outgoing = MockKeyboardNotifier()
        let now = Date()

        store.recordHostHeartbeat(now)
        try store.saveSnapshot(
            HandoffSnapshot(
                sessionStatus: .idle,
                isBackgroundMicReady: true,
                hostHeartbeatAt: now,
                updatedAt: now
            )
        )

        let coordinator = KeyboardHandoffCoordinator(
            handoffStore: store,
            urlOpener: opener,
            notifier: incoming,
            outgoingNotifier: outgoing,
            heartbeatFreshnessSeconds: 35,
            commandAckTimeoutNanoseconds: 60_000_000,
            nowProvider: { now },
            hasFullAccessProvider: { true }
        )
        coordinator.startObserving(documentProxyProvider: { nil })

        // 1. Live Host App responds with .recording before timeout
        #expect(coordinator.triggerDictation() == true)
        try store.saveSnapshot(
            HandoffSnapshot(
                sessionStatus: .recording,
                isBackgroundMicReady: true,
                hostHeartbeatAt: now,
                updatedAt: now.addingTimeInterval(0.01)
            )
        )
        incoming.fire()

        try await Task.sleep(nanoseconds: 140_000_000)
        #expect(opener.openedURLs.isEmpty)
        #expect(coordinator.isBackgroundMicReady == true)

        // 2. Host App dies before user taps Stop -> watchdog resets stuck .recording state to idle
        #expect(coordinator.triggerDictation() == true)
        for _ in 0..<100 where coordinator.snapshot.sessionStatus == .recording {
            try await Task.sleep(nanoseconds: 20_000_000)
        }
        #expect(opener.openedURLs.isEmpty)
        #expect(coordinator.snapshot.sessionStatus == .idle)
        #expect(coordinator.isBackgroundMicReady == false)
        #expect(store.hostHeartbeatAt == nil)
    }

    @Test("Tapping Stop switches effectiveSessionStatus to processing immediately, clears Structuring Output on transitions, and active polling inserts missed notifications")
    func processingStateSyncBannerClearingAndActivePolling() async throws {
        let tempContainer = FileManager.default.temporaryDirectory
            .appendingPathComponent("vriting-kb-sync-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempContainer) }

        let hostStore = try FileBackedAppGroupHandoffStore(containerURL: tempContainer)
        let keyboardStore = try FileBackedAppGroupHandoffStore(containerURL: tempContainer)
        let opener = MockURLOpener()
        let incoming = MockKeyboardNotifier()
        let outgoing = MockKeyboardNotifier()
        let proxy = MockTextDocumentProxy()
        let now = Date()

        hostStore.recordHostHeartbeat(now)
        try hostStore.saveSnapshot(
            HandoffSnapshot(
                sessionStatus: .recording,
                isBackgroundMicReady: true,
                hostHeartbeatAt: now,
                updatedAt: now
            )
        )

        let coordinator = KeyboardHandoffCoordinator(
            handoffStore: keyboardStore,
            urlOpener: opener,
            notifier: incoming,
            outgoingNotifier: outgoing,
            heartbeatFreshnessSeconds: 35,
            commandAckTimeoutNanoseconds: 5_000_000_000,
            activePollIntervalNanoseconds: 25_000_000,
            nowProvider: { now },
            hasFullAccessProvider: { true }
        )
        coordinator.startObserving(documentProxyProvider: { proxy })

        // Tapping stop immediately presents .processing instead of leaving button on recording/Tap to Dictate
        #expect(coordinator.triggerDictation() == true)
        #expect(coordinator.effectiveSessionStatus == .processing)

        // When Host updates file-backed snapshot to .noSpeechDetected WITHOUT firing Darwin notification,
        // active polling picks it up, clears "Structuring Output...", and surfaces no-speech feedback
        try hostStore.saveHostStateSnapshot(
            HandoffSnapshot(
                sessionStatus: .noSpeechDetected,
                isBackgroundMicReady: true,
                hostHeartbeatAt: now,
                updatedAt: now.addingTimeInterval(0.05)
            )
        )

        for _ in 0..<80 where coordinator.effectiveSessionStatus != .noSpeechDetected {
            try await Task.sleep(nanoseconds: 20_000_000)
        }
        #expect(coordinator.effectiveSessionStatus == .noSpeechDetected)
        #expect(coordinator.statusBannerMessage != "Structuring Output...")
        #expect(coordinator.statusBannerMessage?.contains("No speech detected") == true)

        // Simulate new recording -> stop -> silent completion without Darwin notification; active polling auto-inserts
        try hostStore.saveHostStateSnapshot(
            HandoffSnapshot(
                sessionStatus: .recording,
                isBackgroundMicReady: true,
                hostHeartbeatAt: now,
                updatedAt: now.addingTimeInterval(0.1)
            )
        )
        coordinator.refresh()
        #expect(coordinator.statusBannerMessage == nil)

        #expect(coordinator.triggerDictation() == true)
        #expect(coordinator.effectiveSessionStatus == .processing)

        try hostStore.saveSnapshot(
            HandoffSnapshot(
                sessionStatus: .completed,
                pendingInsertion: PendingInsertionToken(structuredOutput: "Polled structured output", promptPresetName: "Default"),
                isBackgroundMicReady: true,
                hostHeartbeatAt: now,
                updatedAt: now.addingTimeInterval(0.2)
            )
        )

        for _ in 0..<80 where proxy.insertedTexts.isEmpty {
            try await Task.sleep(nanoseconds: 20_000_000)
        }
        #expect(proxy.insertedTexts == ["Polled structured output"])
        #expect(coordinator.statusBannerMessage == "Inserted Structured Output")
        coordinator.stopObserving()
    }
}
