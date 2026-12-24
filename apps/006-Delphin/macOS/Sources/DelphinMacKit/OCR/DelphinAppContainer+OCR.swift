import Foundation

extension DelphinAppContainer {
    /// Builds a `RegionOCRCoordinator` wired to this container's `lookupCoordinator`.
    public func makeRegionOCRCoordinator(
        screenCapturer: any ScreenRegionCapturing = LiveScreenRegionCapturer(),
        ocrRecognizer: any LocalVisionOCRRecognizing = AppleVisionOCRRecognizer(),
        clipboardWriter: any OCRClipboardWriting = SystemOCRClipboardWriter(),
        overlayPresenter: (any OCROverlayPresenting)? = nil
    ) -> RegionOCRCoordinator {
        RegionOCRCoordinator(
            screenCapturer: screenCapturer,
            ocrRecognizer: ocrRecognizer,
            clipboardWriter: clipboardWriter,
            overlayPresenter: overlayPresenter ?? OCROverlayWindowController(
                settingsStore: settingsStore,
                shouldIgnoreEscape: { [weak self] in
                    self?.panelController.isVisible == true
                }
            ),
            lookupCoordinator: lookupCoordinator
        )
    }

    /// Wires `onTriggerRegionOCR` (used by the Menu Bar) and optionally registers the global `⌥⇧O` hotkey.
    @discardableResult
    public func wireRegionOCR(registerGlobalShortcut: Bool = true) -> RegionOCRCoordinator {
        let coordinator = makeRegionOCRCoordinator()
        var shortcutMonitor: OCRGlobalShortcutMonitor?

        if registerGlobalShortcut {
            let monitor = OCRGlobalShortcutMonitor(settingsStore: settingsStore) {
                coordinator.beginRegionSelection()
            }
            monitor.start()
            shortcutMonitor = monitor
        }

        // Retain both coordinator and optional global shortcut monitor for the lifetime of the container.
        self.onTriggerRegionOCR = {
            _ = shortcutMonitor
            coordinator.beginRegionSelection()
        }

        return coordinator
    }
}
