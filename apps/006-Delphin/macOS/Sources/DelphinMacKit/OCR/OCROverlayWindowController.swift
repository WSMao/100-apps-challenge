import AppKit
import CoreGraphics
import SwiftUI

/// Borderless `NSPanel` subclass that can become key so `NSTextView` inside the OCR reader window
/// supports smooth mouse drag selection, Copy (`⌘C`), and keyboard focus.
private final class KeyableOCRPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

/// AppKit window controller implementing `OCROverlayPresenting` across single and multi-monitor macOS setups.
@MainActor
public final class OCROverlayWindowController: OCROverlayPresenting {
    private let settingsStore: DelphinSettingsStore?
    private let shouldIgnoreEscape: () -> Bool
    private var overlayPanels: [NSPanel] = []
    nonisolated(unsafe) private var escapeKeyMonitors: [Any] = []

    public init(
        settingsStore: DelphinSettingsStore? = nil,
        shouldIgnoreEscape: @escaping () -> Bool = { false }
    ) {
        self.settingsStore = settingsStore
        self.shouldIgnoreEscape = shouldIgnoreEscape
    }

    deinit {
        for monitor in escapeKeyMonitors {
            NSEvent.removeMonitor(monitor)
        }
    }

    /// Creates a borderless, transparent `.screenSaver`-level `NSPanel` for full-screen region selection or HUD overlays.
    public static func makeOverlayPanel(frame: CGRect) -> NSPanel {
        let panel = NSPanel(
            contentRect: frame,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.level = .screenSaver
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.ignoresMouseEvents = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        panel.setFrame(frame, display: false)
        return panel
    }

    /// Creates a borderless, movable, keyable `.floating` `NSPanel` for the OCR Text Reader Window
    /// so users can smoothly drag-select sentences, press `⌥` to translate, and dismiss with `Esc`.
    public static func makeResultReaderPanel(frame: CGRect) -> NSPanel {
        let panel = KeyableOCRPanel(
            contentRect: frame,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        panel.level = .floating
        panel.isFloatingPanel = true
        panel.becomesKeyOnlyIfNeeded = false
        panel.isMovableByWindowBackground = true
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.ignoresMouseEvents = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.setFrame(frame, display: false)
        return panel
    }

    public func showRegionSelection(
        onRegionSelected: @escaping @MainActor (CGRect) -> Void,
        onCancel: @escaping @MainActor () -> Void
    ) {
        dismissOverlay()
        installEscapeMonitor(onEscape: onCancel)

        let screens = NSScreen.screens
        guard !screens.isEmpty else { return }

        for screen in screens {
            let panel = Self.makeOverlayPanel(frame: screen.frame)
            let view = RegionSelectionOverlayView(
                screenFrame: screen.frame,
                onRegionSelected: { [weak self] regionRect in
                    self?.clearPanelsOnly()
                    onRegionSelected(regionRect)
                },
                onCancel: onCancel
            )
            panel.contentView = NSHostingView(rootView: view)
            panel.orderFrontRegardless()
            overlayPanels.append(panel)
        }

        NSCursor.crosshair.push()
    }

    public func showRecognizing(in regionRect: CGRect) {
        clearPanelsOnly()
        NSCursor.pop()

        let badgeSize = CGSize(width: 170, height: 42)
        let origin = CGPoint(
            x: regionRect.midX - badgeSize.width / 2,
            y: regionRect.midY - badgeSize.height / 2
        )
        let panel = Self.makeOverlayPanel(frame: CGRect(origin: origin, size: badgeSize))
        let view = HStack(spacing: 8) {
            ProgressView()
                .controlSize(.small)
            Text("本地 OCR 辨識中…")
                .font(.callout.weight(.medium))
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(.ultraThinMaterial, in: Capsule())

        panel.contentView = NSHostingView(rootView: view)
        panel.orderFrontRegardless()
        overlayPanels.append(panel)
    }

    public func showResultOverlay(
        _ result: OCRRecognitionResult,
        onWordClicked: @escaping @MainActor (OCRWordHit) -> Void,
        onTextLookup: @escaping @MainActor (_ query: String, _ contextSentence: String?, _ screenPoint: CGPoint) -> Void,
        onTranslateAll: @escaping @MainActor (_ screenPoint: CGPoint) -> Void,
        onCopyAll: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        dismissOverlay()
        installEscapeMonitor(onEscape: onDismiss)

        let cardWidth = max(460, min(640, result.regionRect.width + 80))
        let estimatedLines = max(3, Int(ceil(Double(max(result.fullText.count, 40)) / 52.0)))
        let cardHeight = max(340, min(520, max(result.regionRect.height + 190, CGFloat(estimatedLines) * 44 + 190)))

        // Add outer margin for drop shadow padding inside OCRResultOverlayView.
        let panelWidth = cardWidth + 24
        let panelHeight = cardHeight + 24

        let targetScreen = NSScreen.screens.first(where: { $0.frame.intersects(result.regionRect) }) ?? NSScreen.main
        let visibleFrame = targetScreen?.visibleFrame ?? CGRect(x: 0, y: 0, width: 1440, height: 900)

        let rawX = result.regionRect.midX - panelWidth / 2
        let rawY = result.regionRect.midY - panelHeight / 2
        let clampedX = min(max(rawX, visibleFrame.minX + 8), max(visibleFrame.minX + 8, visibleFrame.maxX - panelWidth - 8))
        let clampedY = min(max(rawY, visibleFrame.minY + 8), max(visibleFrame.minY + 8, visibleFrame.maxY - panelHeight - 8))

        let panelFrame = CGRect(x: clampedX, y: clampedY, width: panelWidth, height: panelHeight)
        let panel = Self.makeResultReaderPanel(frame: panelFrame)
        panel.appearance = settingsStore?.themePreference.preferredNSAppearance

        let view = OCRResultOverlayView(
            result: result,
            settingsStore: settingsStore,
            onTextLookup: onTextLookup,
            onTranslateAll: onTranslateAll,
            onCopyAll: onCopyAll,
            onDismiss: onDismiss
        )
        let hostingView = NSHostingView(rootView: view)
        hostingView.frame = CGRect(origin: .zero, size: panelFrame.size)
        hostingView.autoresizingMask = [.width, .height]
        panel.contentView = hostingView

        NSApp.activate(ignoringOtherApps: true)
        panel.makeKeyAndOrderFront(nil)
        overlayPanels.append(panel)
    }

    public func showPermissionRequired(
        onOpenSystemSettings: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        dismissOverlay()
        installEscapeMonitor(onEscape: onDismiss)

        let targetFrame = NSScreen.main?.visibleFrame ?? CGRect(x: 0, y: 0, width: 1440, height: 900)
        let cardSize = CGSize(width: 400, height: 180)
        let origin = CGPoint(
            x: targetFrame.midX - cardSize.width / 2,
            y: targetFrame.midY - cardSize.height / 2
        )

        let panel = Self.makeOverlayPanel(frame: CGRect(origin: origin, size: cardSize))
        panel.level = .floating
        let view = ScreenRecordingPermissionGuidanceView(
            onOpenSystemSettings: onOpenSystemSettings,
            onDismiss: onDismiss
        )
        panel.contentView = NSHostingView(rootView: view)
        panel.orderFrontRegardless()
        overlayPanels.append(panel)
    }

    public func dismissOverlay() {
        removeEscapeMonitor()
        clearPanelsOnly()
        NSCursor.arrow.set()
    }

    private func clearPanelsOnly() {
        for panel in overlayPanels {
            panel.orderOut(nil)
        }
        overlayPanels.removeAll()
    }

    private func installEscapeMonitor(onEscape: @escaping @MainActor () -> Void) {
        removeEscapeMonitor()
        let local = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            if event.keyCode == 53 { // Esc
                if let self, self.shouldIgnoreEscape() {
                    return event
                }
                Task { @MainActor in
                    onEscape()
                }
                return nil
            }
            return event
        }
        let global = NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { [weak self] event in
            if event.keyCode == 53 { // Esc
                Task { @MainActor [weak self] in
                    guard let self, !self.shouldIgnoreEscape() else { return }
                    onEscape()
                }
            }
        }
        escapeKeyMonitors = [local, global].compactMap { $0 }
    }

    private func removeEscapeMonitor() {
        for monitor in escapeKeyMonitors {
            NSEvent.removeMonitor(monitor)
        }
        escapeKeyMonitors.removeAll()
    }
}
