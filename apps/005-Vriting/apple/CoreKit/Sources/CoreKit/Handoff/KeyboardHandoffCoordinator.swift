import Combine
import Foundation

@MainActor
public final class KeyboardHandoffCoordinator: ObservableObject {
    private static let transientCommandBanners: Set<String> = [
        "Starting Dictation...",
        "Structuring Output...",
        "Cancelling..."
    ]

    @Published public private(set) var snapshot: HandoffSnapshot
    @Published public private(set) var hasFullAccess: Bool
    @Published public private(set) var statusBannerMessage: String?
    @Published public private(set) var lastInsertedTokenID: UUID?
    @Published public private(set) var awaitingCommandKind: KeyboardCommandKind?

    private let handoffStore: AppGroupHandoffStore
    private let urlOpener: URLOpening
    private let incomingNotifier: CrossProcessNotifying
    private let outgoingNotifier: CrossProcessNotifying
    private let hasFullAccessProvider: () -> Bool
    private let nowProvider: () -> Date
    private let heartbeatFreshnessSeconds: TimeInterval
    private let startCommandAckTimeoutNanoseconds: UInt64
    private let stopCommandAckTimeoutNanoseconds: UInt64
    private let activePollIntervalNanoseconds: UInt64
    private var documentProxyProvider: (() -> TextDocumentInserting?)?
    private var isObserving = false
    private var pendingCommandWatchdogTask: Task<Void, Never>?
    private var activePollTask: Task<Void, Never>?
    private var awaitingCommandIssuedAt: Date?

    public init(
        handoffStore: AppGroupHandoffStore? = nil,
        urlOpener: URLOpening,
        notifier: CrossProcessNotifying? = nil,
        outgoingNotifier: CrossProcessNotifying? = nil,
        heartbeatFreshnessSeconds: TimeInterval = 35,
        commandAckTimeoutNanoseconds: UInt64? = nil,
        activePollIntervalNanoseconds: UInt64 = 300_000_000,
        nowProvider: @escaping () -> Date = Date.init,
        hasFullAccessProvider: @escaping () -> Bool
    ) {
        let resolvedStore = handoffStore ?? UserDefaultsAppGroupHandoffStore()
        self.handoffStore = resolvedStore
        self.urlOpener = urlOpener
        self.incomingNotifier = notifier ?? DarwinNotificationCenter(notificationName: VritingAppGroup.hostToKeyboardNotificationName)
        self.outgoingNotifier = outgoingNotifier ?? notifier ?? DarwinNotificationCenter(notificationName: VritingAppGroup.keyboardToHostNotificationName)
        self.heartbeatFreshnessSeconds = heartbeatFreshnessSeconds
        self.startCommandAckTimeoutNanoseconds = commandAckTimeoutNanoseconds ?? 1_200_000_000
        self.stopCommandAckTimeoutNanoseconds = commandAckTimeoutNanoseconds ?? 2_500_000_000
        self.activePollIntervalNanoseconds = activePollIntervalNanoseconds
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
        activePollTask?.cancel()
    }

    public var effectiveSessionStatus: HandoffSessionStatus {
        if awaitingCommandKind == .stopDictation, snapshot.sessionStatus == .recording {
            return .processing
        }
        return snapshot.sessionStatus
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
        reconcileStatusBannerWithSnapshot()
        updateActivePollingIfNeeded()
    }

    public func startObserving(documentProxyProvider: @escaping () -> TextDocumentInserting?) {
        self.documentProxyProvider = documentProxyProvider
        self.isObserving = true
        incomingNotifier.startObserving { [weak self] in
            guard let self else { return }
            self.refresh()
            if let proxy = self.documentProxyProvider?() {
                _ = self.insertPendingOutputIfAvailable(into: proxy)
            }
        }
        updateActivePollingIfNeeded()
    }

    public func stopObserving() {
        isObserving = false
        incomingNotifier.stopObserving()
        clearCommandWatchdog()
        activePollTask?.cancel()
        activePollTask = nil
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

        switch effectiveSessionStatus {
        case .recording:
            return enqueueCommand(
                KeyboardCommand(kind: .stopDictation, createdAt: nowProvider()),
                banner: "Structuring Output..."
            )

        case .processing:
            return false

        case .idle, .noSpeechDetected, .completed, .failed:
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
            updateActivePollingIfNeeded()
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
        awaitingCommandKind = kind
        awaitingCommandIssuedAt = issuedAt

        let timeout: UInt64
        switch kind {
        case .startDictation:
            timeout = startCommandAckTimeoutNanoseconds
        case .stopDictation, .cancelDictation:
            timeout = stopCommandAckTimeoutNanoseconds
        }

        guard timeout > 0 else { return }
        pendingCommandWatchdogTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: timeout)
            guard !Task.isCancelled, let self else { return }
            self.handleCommandAckTimeout(expectedKind: kind)
        }
    }

    private func reconcileAwaitingCommandWithSnapshot() {
        guard let kind = awaitingCommandKind else { return }
        let issuedAt = awaitingCommandIssuedAt ?? .distantPast
        let acked: Bool
        switch kind {
        case .startDictation:
            acked = snapshot.sessionStatus == .recording
                || snapshot.sessionStatus == .processing
                || snapshot.sessionStatus == .noSpeechDetected
                || ((snapshot.sessionStatus == .failed || snapshot.sessionStatus == .completed) && snapshot.updatedAt > issuedAt)
        case .stopDictation:
            acked = snapshot.sessionStatus != .recording
        case .cancelDictation:
            acked = snapshot.sessionStatus == .idle || snapshot.sessionStatus == .noSpeechDetected
        }
        guard acked else { return }
        clearCommandWatchdog()
    }

    private func reconcileStatusBannerWithSnapshot() {
        switch snapshot.sessionStatus {
        case .noSpeechDetected:
            statusBannerMessage = "No speech detected — try speaking closer to the mic"
        case .failed:
            statusBannerMessage = snapshot.lastErrorMessage ?? "Dictation failed — open Vriting to retry"
        case .recording, .processing:
            self.statusBannerMessage = nil
        case .idle, .completed:
            if awaitingCommandKind == nil,
               let statusBannerMessage,
               Self.transientCommandBanners.contains(statusBannerMessage) {
                self.statusBannerMessage = nil
            }
        }
    }

    private func handleCommandAckTimeout(expectedKind: KeyboardCommandKind) {
        refresh()
        guard awaitingCommandKind == expectedKind else {
            return
        }
        clearCommandWatchdog()
        _ = handoffStore.consumeKeyboardCommand()
        handoffStore.recordHostHeartbeat(nil)

        snapshot.isBackgroundMicReady = false
        snapshot.hostHeartbeatAt = nil
        switch expectedKind {
        case .startDictation:
            updateActivePollingIfNeeded()
            _ = openHostAppForDictation()

        case .stopDictation, .cancelDictation:
            snapshot.sessionStatus = .idle
            statusBannerMessage = "Vriting stopped responding in background. Tap to reactivate mic."
            updateActivePollingIfNeeded()
        }
    }

    private func clearCommandWatchdog() {
        pendingCommandWatchdogTask?.cancel()
        pendingCommandWatchdogTask = nil
        awaitingCommandKind = nil
        awaitingCommandIssuedAt = nil
    }

    private func updateActivePollingIfNeeded() {
        let shouldPoll = isObserving && (
            awaitingCommandKind != nil
                || snapshot.sessionStatus == .recording
                || snapshot.sessionStatus == .processing
        )
        guard shouldPoll else {
            activePollTask?.cancel()
            activePollTask = nil
            return
        }
        guard activePollTask == nil, activePollIntervalNanoseconds > 0 else {
            return
        }
        let interval = activePollIntervalNanoseconds
        activePollTask = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: interval)
                guard !Task.isCancelled, let self, self.isObserving else { break }
                self.refresh()
                if let proxy = self.documentProxyProvider?() {
                    _ = self.insertPendingOutputIfAvailable(into: proxy)
                }
                let keepPolling = self.awaitingCommandKind != nil
                    || self.snapshot.sessionStatus == .recording
                    || self.snapshot.sessionStatus == .processing
                if !keepPolling {
                    self.activePollTask = nil
                    break
                }
            }
        }
    }

    public func selectActivePrompt(id: UUID) {
        refresh()
        guard hasFullAccess,
              let target = snapshot.availablePrompts.first(where: { $0.id == id })
        else {
            return
        }

        let now = Date()
        do {
            try handoffStore.recordKeyboardPromptSelection(id: target.id, name: target.name, updatedAt: now)
            snapshot.activePromptID = target.id
            snapshot.activePromptName = target.name
            snapshot.updatedAt = now
            snapshot = snapshot.bounded()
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
