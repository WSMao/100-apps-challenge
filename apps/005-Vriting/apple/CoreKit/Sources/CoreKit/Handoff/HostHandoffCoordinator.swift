import Foundation

@MainActor
public final class HostHandoffCoordinator {
    private let handoffStore: AppGroupHandoffStore
    private let outgoingNotifier: CrossProcessNotifying
    private let incomingNotifier: CrossProcessNotifying

    public init(
        handoffStore: AppGroupHandoffStore? = nil,
        notifier: CrossProcessNotifying? = nil,
        incomingNotifier: CrossProcessNotifying? = nil
    ) {
        self.handoffStore = handoffStore ?? UserDefaultsAppGroupHandoffStore()
        self.outgoingNotifier = notifier ?? DarwinNotificationCenter(notificationName: VritingAppGroup.hostToKeyboardNotificationName)
        self.incomingNotifier = incomingNotifier ?? notifier ?? DarwinNotificationCenter(notificationName: VritingAppGroup.keyboardToHostNotificationName)
    }

    public var isAppGroupAvailable: Bool {
        handoffStore.isAvailable
    }

    public var hasPendingInsertion: Bool {
        guard handoffStore.isAvailable else { return false }
        return handoffStore.loadSnapshot().pendingInsertion != nil
    }

    public func parseIncomingURL(_ url: URL) -> VritingDeepLink? {
        VritingDeepLink.parse(url)
    }

    public func publishSnapshot(
        sessionState: DictationSessionState,
        activePrompt: PromptPreset,
        prompts: [PromptPreset],
        historyEntries: [HistoryEntry],
        pendingInsertionOverride: PendingInsertionToken? = nil,
        preserveExistingPendingInsertion: Bool = true,
        isBackgroundMicReady: Bool = false,
        hostHeartbeatAt: Date? = nil
    ) {
        guard handoffStore.isAvailable else { return }

        let resolvedPending: PendingInsertionToken?
        if let pendingInsertionOverride {
            resolvedPending = pendingInsertionOverride
        } else if preserveExistingPendingInsertion {
            resolvedPending = handoffStore.loadSnapshot().pendingInsertion
        } else {
            resolvedPending = nil
        }

        let resolvedHeartbeat = hostHeartbeatAt ?? handoffStore.hostHeartbeatAt
        let snapshot = HandoffSnapshot.from(
            sessionState: sessionState,
            activePrompt: activePrompt,
            prompts: prompts,
            historyEntries: historyEntries,
            pendingInsertion: resolvedPending,
            isBackgroundMicReady: isBackgroundMicReady,
            hostHeartbeatAt: resolvedHeartbeat
        )
        if pendingInsertionOverride == nil && preserveExistingPendingInsertion {
            try? handoffStore.saveHostStateSnapshot(snapshot)
        } else {
            try? handoffStore.saveSnapshot(snapshot)
        }
        outgoingNotifier.postNotification()
    }

    public func queuePendingInsertion(
        structuredOutput: String,
        activePrompt: PromptPreset,
        prompts: [PromptPreset],
        historyEntries: [HistoryEntry],
        isBackgroundMicReady: Bool = false,
        hostHeartbeatAt: Date? = nil
    ) {
        let token = PendingInsertionToken(
            structuredOutput: structuredOutput,
            promptPresetName: activePrompt.name
        )
        publishSnapshot(
            sessionState: .completed(deliveryMode: .pasted, structuredOutput: structuredOutput),
            activePrompt: activePrompt,
            prompts: prompts,
            historyEntries: historyEntries,
            pendingInsertionOverride: token,
            preserveExistingPendingInsertion: false,
            isBackgroundMicReady: isBackgroundMicReady,
            hostHeartbeatAt: hostHeartbeatAt
        )
    }

    public func consumeKeyboardCommand() -> KeyboardCommand? {
        guard handoffStore.isAvailable else { return nil }
        return handoffStore.consumeKeyboardCommand()
    }

    public func recordHostHeartbeat(_ date: Date?) {
        guard handoffStore.isAvailable else { return }
        handoffStore.recordHostHeartbeat(date)
    }

    public func startObservingExtensionChanges(_ handler: @escaping @MainActor () -> Void) {
        incomingNotifier.startObserving(handler)
    }

    public func stopObservingExtensionChanges() {
        incomingNotifier.stopObserving()
    }

    public func extensionSelectedPromptID() -> UUID? {
        guard handoffStore.isAvailable else { return nil }
        let snapshot = handoffStore.loadSnapshot()
        guard snapshot.updatedAt.timeIntervalSince1970 > 0 else { return nil }
        return snapshot.activePromptID
    }
}
