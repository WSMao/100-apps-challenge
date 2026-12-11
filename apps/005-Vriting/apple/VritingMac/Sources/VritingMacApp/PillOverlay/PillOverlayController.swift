import AppKit
import CoreKit
import SwiftUI

@MainActor
public final class PillOverlayController {
    private let appModel: VritingAppModel
    private let panel: PillOverlayPanel
    private let hostingView: NSHostingView<PillOverlayView>
    private var lastPresentationKey: String?
    private var lockedVisibleFrame: NSRect?
    private var lastMeasuredSize: NSSize?

    public init(appModel: VritingAppModel) {
        self.appModel = appModel
        let initialRect = NSRect(x: 0, y: 0, width: 280, height: 96)
        self.panel = PillOverlayPanel(contentRect: initialRect)
        self.hostingView = NSHostingView(rootView: PillOverlayView(appModel: appModel, onSizeChange: { _ in }))
        self.hostingView.sizingOptions = [.intrinsicContentSize]
        self.hostingView.wantsLayer = true
        self.hostingView.layer?.backgroundColor = NSColor.clear.cgColor
        self.hostingView.layer?.isOpaque = false
        self.panel.contentView = self.hostingView

        self.hostingView.rootView = PillOverlayView(
            appModel: appModel,
            onSizeChange: { [weak self] newSize in
                self?.applyContentSize(newSize)
            }
        )
    }

    public var isVisible: Bool {
        panel.isVisible
    }

    public func syncVisibility(for state: DictationSessionState) {
        switch state {
        case .idle:
            lastPresentationKey = nil
            lockedVisibleFrame = nil
            lastMeasuredSize = nil
            panel.orderOut(nil)
        case .recording, .processing, .completed, .noSpeechDetected, .failed:
            if lockedVisibleFrame == nil {
                lockedVisibleFrame = PillOverlayLayout.activeScreenVisibleFrame()
            }
            let key = state.presentationKey
            if key == lastPresentationKey && panel.isVisible {
                return
            }
            lastPresentationKey = key
            repositionPanel(preferredSize: nil)
            panel.orderFrontRegardless()
        }
    }

    public func applyContentSize(_ size: CGSize) {
        guard size.width > 1, size.height > 1 else {
            return
        }
        let rounded = NSSize(width: ceil(size.width), height: ceil(size.height))
        if let last = lastMeasuredSize,
           abs(last.width - rounded.width) < 0.5,
           abs(last.height - rounded.height) < 0.5 {
            return
        }
        lastMeasuredSize = rounded
        if panel.isVisible {
            repositionPanel(preferredSize: rounded)
        }
    }

    public func repositionPanel(preferredSize: NSSize? = nil) {
        let resolvedSize: NSSize
        if let preferredSize, preferredSize.width > 1, preferredSize.height > 1 {
            resolvedSize = preferredSize
        } else {
            hostingView.layoutSubtreeIfNeeded()
            let fitting = hostingView.fittingSize
            resolvedSize = NSSize(
                width: max(180, ceil(fitting.width)),
                height: max(PillOverlayView.mainPillHeight + 20, ceil(fitting.height))
            )
            lastMeasuredSize = resolvedSize
        }

        let visibleFrame = lockedVisibleFrame ?? PillOverlayLayout.activeScreenVisibleFrame()
        let targetFrame = PillOverlayLayout.bottomCenterFrame(panelSize: resolvedSize, inVisibleFrame: visibleFrame)
        panel.setFrame(targetFrame, display: true)
    }
}
