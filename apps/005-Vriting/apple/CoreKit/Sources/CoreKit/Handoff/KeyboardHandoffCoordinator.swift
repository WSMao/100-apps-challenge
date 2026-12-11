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
    private var documentProxyProvider: (() -> TextDocumentInserting?)?

    public init(
        handoffStore: AppGroupHandoffStore? = nil,
        urlOpener: URLOpening,
        notifier: CrossProcessNotifying? = nil,
        outgoingNotifier: CrossProcessNotifying? = nil,
        hasFullAccessProvider: @escaping () -> Bool
    ) {
        let resolvedStore = handoffStore ?? UserDefaultsAppGroupHandoffStore()
        self.handoffStore = resolvedStore
        self.urlOpener = urlOpener
        self.incomingNotifier = notifier ?? DarwinNotificationCenter(notificationName: VritingAppGroup.hostToKeyboardNotificationName)
        self.outgoingNotifier = outgoingNotifier ?? notifier ?? DarwinNotificationCenter(notificationName: VritingAppGroup.keyboardToHostNotificationName)
        self.hasFullAccessProvider = hasFullAccessProvider

        let fullAccess = hasFullAccessProvider() && resolvedStore.isAvailable
        self.hasFullAccess = fullAccess
        if fullAccess {
            resolvedStore.recordKeyboardFullAccessConfirmed()
        }
        self.snapshot = fullAccess ? resolvedStore.loadSnapshot() : .empty
    }

    public var showsFullAccessBanner: Bool {
        !hasFullAccess
    }

    public func refresh() {
        let fullAccess = hasFullAccessProvider() && handoffStore.isAvailable
        hasFullAccess = fullAccess
        if fullAccess {
            handoffStore.recordKeyboardFullAccessConfirmed()
        }
        snapshot = fullAccess ? handoffStore.loadSnapshot() : .empty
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

        let url = VritingDeepLink.dictateURL(presetID: snapshot.activePromptID, source: "keyboard")
        let opened = urlOpener.open(url)
        if !opened {
            statusBannerMessage = "Unable to open Vriting Host App. Open Vriting directly or verify Full Access."
        } else {
            statusBannerMessage = nil
        }
        return opened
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
