import AppKit
import CoreGraphics
import SwiftUI

/// AppKit window controller implementing `OCROverlayPresenting` across single and multi-monitor macOS setups.
@MainActor
public final class OCROverlayWindowController: OCROverlayPresenting {
    private var overlayPanels: [NSPanel] = []
    private var escapeKeyMonitor: Any?

    public init() {}

    /// Creates a borderless, transparent `.screenSaver`-level `NSPanel` for full-screen region selection or OCR overlay.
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
        onCopyAll: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        dismissOverlay()
        installEscapeMonitor(onEscape: onDismiss)

        let toolbarSpace = OCRResultOverlayView.toolbarHeight + 6
        let panelWidth = max(result.regionRect.width, 220)
        let panelHeight = result.regionRect.height + toolbarSpace

        // Align the bottom of the panel with `result.regionRect.minY` so the OCR region canvas sits
        // pixel-for-pixel over the original screen text while the toolbar floats directly above it.
        let panelFrame = CGRect(
            x: result.regionRect.minX,
            y: result.regionRect.minY,
            width: panelWidth,
            height: panelHeight
        )

        let panel = Self.makeOverlayPanel(frame: panelFrame)
        panel.level = .floating

        let view = OCRResultOverlayView(
            result: result,
            onWordClicked: onWordClicked,
            onCopyAll: onCopyAll,
            onDismiss: onDismiss
        )
        panel.contentView = NSHostingView(rootView: view)
        panel.orderFrontRegardless()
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
        escapeKeyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
            if event.keyCode == 53 { // Esc
                Task { @MainActor in
                    onEscape()
                }
                return nil
            }
            return event
        }
    }

    private func removeEscapeMonitor() {
        if let monitor = escapeKeyMonitor {
            NSEvent.removeMonitor(monitor)
            escapeKeyMonitor = nil
        }
    }
}
