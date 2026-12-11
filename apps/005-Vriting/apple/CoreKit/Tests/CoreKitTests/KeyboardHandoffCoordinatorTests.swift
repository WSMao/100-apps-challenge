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
}
