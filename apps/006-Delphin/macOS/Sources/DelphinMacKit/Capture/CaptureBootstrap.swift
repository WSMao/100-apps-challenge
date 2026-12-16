import Foundation

/// Factory and lifecycle helpers wiring `WordCaptureCoordinator` into `DelphinAppContainer`
/// with minimal diff surface in `Shell/`.
public enum CaptureBootstrap {
    @MainActor
    public static func makeDefaultCaptureCoordinator(
        lookupCoordinator: LookupPopupCoordinator,
        settingsStore: DelphinSettingsStore
    ) -> WordCaptureCoordinator {
        WordCaptureCoordinator(
            lookupCoordinator: lookupCoordinator,
            settingsStore: settingsStore,
            accessibilityReader: LiveAccessibilityTextReader(),
            clipboardFallback: LiveClipboardFallbackReader(),
            eventMonitor: LiveGlobalEventMonitor()
        )
    }
}

public extension DelphinAppContainer {
    /// Starts global macOS word capture monitoring (Option+Hover, Highlight+Option, global shortcut).
    func startGlobalCapture() {
        captureCoordinator.start()
    }

    /// Stops global macOS word capture monitoring.
    func stopGlobalCapture() {
        captureCoordinator.stop()
    }
}
