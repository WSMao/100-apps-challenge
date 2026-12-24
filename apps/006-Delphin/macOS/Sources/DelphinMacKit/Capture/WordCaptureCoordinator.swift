import CoreGraphics
import Foundation
import Observation

/// Coordinates macOS system-wide word & sentence capture (Option+Hover, Highlight+Option,
/// customizable global shortcut) with App Blacklist enforcement and `LookupPopupCoordinator`.
@MainActor
@Observable
public final class WordCaptureCoordinator {
    public let lookupCoordinator: LookupPopupCoordinator
    public let settingsStore: DelphinSettingsStore

    private let accessibilityReader: any AccessibilityTextReading
    private let clipboardFallback: any ClipboardFallbackReading
    private let eventMonitor: any GlobalEventMonitoring

    public private(set) var isAccessibilityGranted: Bool
    public private(set) var isMonitoring: Bool = false
    public private(set) var lastCapturedQuery: String?

    private var lastHoveredWord: String?
    private var activeTask: Task<Void, Never>?

    public init(
        lookupCoordinator: LookupPopupCoordinator,
        settingsStore: DelphinSettingsStore,
        accessibilityReader: any AccessibilityTextReading,
        clipboardFallback: any ClipboardFallbackReading,
        eventMonitor: any GlobalEventMonitoring
    ) {
        self.lookupCoordinator = lookupCoordinator
        self.settingsStore = settingsStore
        self.accessibilityReader = accessibilityReader
        self.clipboardFallback = clipboardFallback
        self.eventMonitor = eventMonitor
        self.isAccessibilityGranted = accessibilityReader.isAccessibilityTrusted
    }

    public func start() {
        refreshAccessibilityPermission()
        guard !isMonitoring else { return }
        eventMonitor.start { [weak self] event in
            guard let self else { return }
            self.activeTask?.cancel()
            self.activeTask = Task { @MainActor in
                _ = await self.handle(event)
            }
        }
        isMonitoring = eventMonitor.isMonitoring
    }

    public func stop() {
        activeTask?.cancel()
        activeTask = nil
        eventMonitor.stop()
        isMonitoring = eventMonitor.isMonitoring
        lastHoveredWord = nil
    }

    @discardableResult
    public func refreshAccessibilityPermission() -> Bool {
        let granted = accessibilityReader.isAccessibilityTrusted
        isAccessibilityGranted = granted
        return granted
    }

    @discardableResult
    public func requestAccessibilityPermission() -> Bool {
        let granted = accessibilityReader.requestAccessibilityPermission()
        isAccessibilityGranted = granted
        return granted
    }

    /// Processes a single global capture event. Returns `true` if a lookup popup was presented.
    @discardableResult
    public func handle(_ event: GlobalCaptureEvent) async -> Bool {
        switch event {
        case .optionHover(let point):
            return await handleOptionHover(at: point)

        case .optionPressed(let point):
            return await handleOptionPressed(at: point)

        case .keyDown(let key, let modifiers, let point):
            return await handleKeyDown(key: key, modifiers: modifiers, at: point)
        }
    }

    private func handleOptionPressed(at point: CGPoint) async -> Bool {
        if let frontmost = accessibilityReader.frontmostApplicationBundleID(),
           settingsStore.isAppBlacklisted(frontmost) {
            return false
        }

        // 1. Prioritize genuine active Accessibility text selections (never synthesize Cmd+C on bare Option).
        if await captureSelectionAndPresent(
            at: point,
            ignoreBlacklist: false,
            allowClipboardFallback: false
        ) {
            return true
        }

        // 2. When nothing is selected, look up the word under the stationary cursor immediately.
        return await handleOptionHover(at: point)
    }

    private func handleKeyDown(
        key: String,
        modifiers: ShortcutModifiers,
        at point: CGPoint
    ) async -> Bool {
        guard let configuredShortcut = GlobalShortcutParser.parse(settingsStore.globalLookupShortcut),
              configuredShortcut.matches(key: key, modifiers: modifiers) else {
            return false
        }

        return await captureSelectionAndPresent(
            at: point,
            ignoreBlacklist: true,
            allowClipboardFallback: true
        )
    }

    /// Captures currently highlighted text via Accessibility API, optionally falling back to
    /// clipboard synthesis (`allowClipboardFallback: true`) for explicit global shortcuts.
    @discardableResult
    public func captureSelectionAndPresent(
        at point: CGPoint,
        ignoreBlacklist: Bool,
        allowClipboardFallback: Bool = true
    ) async -> Bool {
        let frontmost = accessibilityReader.frontmostApplicationBundleID()
        let snapshot: CapturedTextSnapshot?

        if let axSnapshot = accessibilityReader.readSelectedText(),
           !SentenceContextExtractor.normalizeWhitespace(axSnapshot.text).isEmpty {
            snapshot = axSnapshot
        } else if allowClipboardFallback,
                  let copied = await clipboardFallback.captureSelectedTextViaClipboard(),
                  !SentenceContextExtractor.normalizeWhitespace(copied).isEmpty {
            snapshot = CapturedTextSnapshot(
                text: copied,
                contextSentence: copied,
                sourceAppBundleID: frontmost
            )
        } else {
            snapshot = nil
        }

        guard let snapshot else { return false }
        let query = SentenceContextExtractor.normalizeWhitespace(snapshot.text)
        guard !query.isEmpty else { return false }

        let presented = await lookupCoordinator.present(
            query: query,
            contextSentence: snapshot.contextSentence,
            sourceApp: snapshot.sourceAppBundleID ?? frontmost,
            sourceURL: snapshot.sourceURL,
            at: point,
            ignoreBlacklist: ignoreBlacklist
        )
        if presented {
            lastCapturedQuery = query
        }
        return presented
    }

    private func handleOptionHover(at point: CGPoint) async -> Bool {
        if let frontmost = accessibilityReader.frontmostApplicationBundleID(),
           settingsStore.isAppBlacklisted(frontmost) {
            return false
        }

        guard let snapshot = accessibilityReader.readWord(at: point) else {
            lastHoveredWord = nil
            return false
        }

        let normalized = SentenceContextExtractor.normalizeWhitespace(snapshot.text)
        guard !normalized.isEmpty else { return false }

        if lookupCoordinator.isPanelVisible,
           lastHoveredWord?.caseInsensitiveCompare(normalized) == .orderedSame {
            return false
        }

        let presented = await lookupCoordinator.present(
            query: normalized,
            contextSentence: snapshot.contextSentence,
            sourceApp: snapshot.sourceAppBundleID ?? accessibilityReader.frontmostApplicationBundleID(),
            sourceURL: snapshot.sourceURL,
            at: point,
            ignoreBlacklist: false
        )
        if presented {
            lastHoveredWord = normalized
            lastCapturedQuery = normalized
        }
        return presented
    }
}
