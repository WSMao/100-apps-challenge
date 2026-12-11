import Combine
import Foundation

@MainActor
public final class KeyboardHandoffCoordinator: ObservableObject {
    @Published public private(set) var snapshot: HandoffSnapshot
    @Published public private(set) var hasFullAccess: Bool
    @Published public private(set) var statusBannerMessage: String?
    @Published public private(set) var lastInsertedTokenID: UUID?

    private let handoffStore: AppGroupHandoffStore
    private let urlOpener: URLOpening
    private let incomingNotifier: CrossProcessNotifying
    private let outgoingNotifier: CrossProcessNotifying
    private let hasFullAccessProvider: () -> Bool
    private let nowProvider: () -> Date
    private let heartbeatFreshnessSeconds: TimeInterval
    private let commandAckTimeoutNanoseconds: UInt64
    private var documentProxyProvider: (() -> TextDocumentInserting?)?
    private var pendingCommandWatchdogTask: Task<Void, Never>?
    private var awaitingCommand: (kind: KeyboardCommandKind, issuedAt: Date)?

    public init(
        handoffStore: AppGroupHandoffStore? = nil,
        urlOpener: URLOpening,
        notifier: CrossProcessNotifying? = nil,
        outgoingNotifier: CrossProcessNotifying? = nil,
        heartbeatFreshnessSeconds: TimeInterval = 35,
        commandAckTimeoutNanoseconds: UInt64 = 700_000_000,
        nowProvider: @escaping () -> Date = Date.init,
        hasFullAccessProvider: @escaping () -> Bool
    ) {
        let resolvedStore = handoffStore ?? UserDefaultsAppGroupHandoffStore()
        self.handoffStore = resolvedStore
        self.urlOpener = urlOpener
        self.incomingNotifier = notifier ?? DarwinNotificationCenter(notificationName: VritingAppGroup.hostToKeyboardNotificationName)
        self.outgoingNotifier = outgoingNotifier ?? notifier ?? DarwinNotificationCenter(notificationName: VritingAppGroup.keyboardToHostNotificationName)
        self.heartbeatFreshnessSeconds = heartbeatFreshnessSeconds
        self.commandAckTimeoutNanoseconds = commandAckTimeoutNanoseconds
        self.nowProvider = nowProvider
        self.hasFullAccessProvider = hasFullAccessProvider

        let fullAccess = hasFullAccessProvider() && resolvedStore.isAvailable
        self.hasFullAccess = fullAccess
        if fullAccess {
            resolvedStore.recordKeyboardFullAccessConfirmed()
        }
        self.snapshot = fullAccess ? resolvedStore.loadSnapshot() : .empty
    }

    deinit {
        pendingCommandWatchdogTask?.cancel()
    }

    public var showsFullAccessBanner: Bool {
        !hasFullAccess
    }

    public var isBackgroundMicReady: Bool {
        guard hasFullAccess, handoffStore.isAvailable, snapshot.isBackgroundMicReady else {
            return false
        }
        let heartbeat = handoffStore.hostHeartbeatAt ?? snapshot.hostHeartbeatAt
        if let heartbeat {
            return nowProvider().timeIntervalSince(heartbeat) <= heartbeatFreshnessSeconds
        }
        return true
    }

    public func refresh() {
        let fullAccess = hasFullAccessProvider() && handoffStore.isAvailable
        hasFullAccess = fullAccess
        if fullAccess {
            handoffStore.recordKeyboardFullAccessConfirmed()
        }
        snapshot = fullAccess ? handoffStore.loadSnapshot() : .empty
        reconcileAwaitingCommandWithSnapshot()
    }

    public func startObserving(documentProxyProvider: @escaping () -> TextDocumentInserting?) {
        self.documentProxyProvider = documentProxyProvider
        incomingNotifier.startObserving { [weak self] in
            guard let self else { return }
            self.refresh()
            if let proxy = self.documentProxyProvider?() {
                _ = self.insertPendingOutputIfAvailable(into: proxy)
            }
        }
    }

    public func stopObserving() {
        incomingNotifier.stopObserving()
        pendingCommandWatchdogTask?.cancel()
        pendingCommandWatchdogTask = nil
        awaitingCommand = nil
        documentProxyProvider = nil
    }

    @discardableResult
    public func handleKeyboardWillAppear(documentProxy: TextDocumentInserting) -> Bool {
        refresh()
        return insertPendingOutputIfAvailable(into: documentProxy)
    }

    @discardableResult
    public func insertPendingOutputIfAvailable(into proxy: TextDocumentInserting) -> Bool {
        guard hasFullAccess, handoffStore.isAvailable else {
            return false
        }
        guard let token = handoffStore.consumePendingInsertion() else {
            return false
        }
        guard !token.structuredOutput.isEmpty else {
            return false
        }
        proxy.insertText(token.structuredOutput)
        lastInsertedTokenID = token.id
        statusBannerMessage = "Inserted Structured Output"
        snapshot = handoffStore.loadSnapshot()
        outgoingNotifier.postNotification()
        return true
    }

    @discardableResult
    public func triggerDictation() -> Bool {
        refresh()
        guard hasFullAccess else {
            statusBannerMessage = "Enable Allow Full Access in iOS Settings -> Keyboards -> Vriting to start dictation."
            return false
        }

        switch snapshot.sessionStatus {
        case .recording:
            return enqueueCommand(
                KeyboardCommand(kind: .stopDictation, createdAt: nowProvider()),
                banner: "Structuring Output..."
            )

        case .processing:
            return false

        case .idle, .completed, .failed:
            if isBackgroundMicReady {
                return enqueueCommand(
                    KeyboardCommand(
                        kind: .startDictation,
                        presetID: snapshot.activePromptID,
                        createdAt: nowProvider()
                    ),
                    banner: "Starting Dictation..."
                )
            }

            return openHostAppForDictation()
        }
    }

    @discardableResult
    public func toggleOrStartDictation() -> Bool {
        triggerDictation()
    }

    @discardableResult
    public func cancelRemoteDictation() -> Bool {
        refresh()
        guard hasFullAccess else { return false }
        return enqueueCommand(
            KeyboardCommand(kind: .cancelDictation, createdAt: nowProvider()),
            banner: "Cancelling..."
        )
    }

    private func enqueueCommand(_ command: KeyboardCommand, banner: String) -> Bool {
        do {
            try handoffStore.enqueueKeyboardCommand(command)
            outgoingNotifier.postNotification()
            statusBannerMessage = banner
            armCommandAckWatchdog(for: command.kind)
            return true
        } catch {
            statusBannerMessage = error.localizedDescription
            return false
        }
    }

    @discardableResult
    private func openHostAppForDictation() -> Bool {
        let url = VritingDeepLink.dictateURL(presetID: snapshot.activePromptID, source: "keyboard")
        let opened = urlOpener.open(url)
        if !opened {
            statusBannerMessage = "Unable to open Vriting Host App. Open Vriting directly to activate background mic."
        } else {
            statusBannerMessage = nil
        }
        return opened
    }

    private func armCommandAckWatchdog(for kind: KeyboardCommandKind) {
        pendingCommandWatchdogTask?.cancel()
        let issuedAt = nowProvider()
        awaitingCommand = (kind, issuedAt)

        guard commandAckTimeoutNanoseconds > 0 else { return }
        let timeout = commandAckTimeoutNanoseconds
        pendingCommandWatchdogTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: timeout)
            guard !Task.isCancelled, let self else { return }
            self.handleCommandAckTimeout(expectedKind: kind)
        }
    }

    private func reconcileAwaitingCommandWithSnapshot() {
        guard let awaiting = awaitingCommand else { return }
        let acked: Bool
        switch awaiting.kind {
        case .startDictation:
            acked = snapshot.sessionStatus == .recording
                || snapshot.sessionStatus == .processing
                || ((snapshot.sessionStatus == .failed || snapshot.sessionStatus == .completed) && snapshot.updatedAt > awaiting.issuedAt)
        case .stopDictation:
            acked = snapshot.sessionStatus != .recording
        case .cancelDictation:
            acked = snapshot.sessionStatus == .idle
        }
        guard acked else { return }
        clearCommandWatchdog()
        if awaiting.kind == .startDictation, statusBannerMessage == "Starting Dictation..." {
            statusBannerMessage = nil
        }
    }

    private func handleCommandAckTimeout(expectedKind: KeyboardCommandKind) {
        refresh()
        guard let awaiting = awaitingCommand, awaiting.kind == expectedKind else {
            return
        }
        clearCommandWatchdog()
        _ = handoffStore.consumeKeyboardCommand()
        handoffStore.recordHostHeartbeat(nil)

        var updated = snapshot
        updated.isBackgroundMicReady = false
        updated.hostHeartbeatAt = nil
        switch expectedKind {
        case .startDictation:
            snapshot = updated
            try? handoffStore.saveSnapshot(updated)
            _ = openHostAppForDictation()

        case .stopDictation, .cancelDictation:
            updated.sessionStatus = .idle
            snapshot = updated
            try? handoffStore.saveSnapshot(updated)
            statusBannerMessage = "Vriting closed in background. Tap to reactivate mic."
        }
    }

    private func clearCommandWatchdog() {
        pendingCommandWatchdogTask?.cancel()
        pendingCommandWatchdogTask = nil
        awaitingCommand = nil
    }

    public func selectActivePrompt(id: UUID) {
        refresh()
        guard hasFullAccess,
              let target = snapshot.availablePrompts.first(where: { $0.id == id })
        else {
            return
        }

        var updated = snapshot
        updated.activePromptID = target.id
        updated.activePromptName = target.name
        updated.updatedAt = Date()

        do {
            try handoffStore.saveSnapshot(updated)
            snapshot = updated.bounded()
            outgoingNotifier.postNotification()
        } catch {
            statusBannerMessage = error.localizedDescription
        }
    }

    public func insertHistorySummary(_ summary: HandoffHistorySummary, into proxy: TextDocumentInserting) {
        guard !summary.fullText.isEmpty else { return }
        proxy.insertText(summary.fullText)
        statusBannerMessage = "Inserted from History"
    }

    public func deleteBackward(in proxy: TextDocumentInserting) {
        proxy.deleteBackward()
    }

    public func insertReturn(into proxy: TextDocumentInserting) {
        proxy.insertText("\n")
    }
}
