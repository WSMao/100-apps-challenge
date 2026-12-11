import AppKit
import CoreKit
import SwiftUI

@MainActor
public final class PillOverlayController {
    private let appModel: VritingAppModel
    private let panel: PillOverlayPanel
    private let hostingView: NSHostingView<PillOverlayView>
    private var lastPresentationKey: String?

    public init(appModel: VritingAppModel) {
        self.appModel = appModel
        let initialRect = NSRect(x: 0, y: 0, width: 420, height: 64)
        self.panel = PillOverlayPanel(contentRect: initialRect)
        self.hostingView = NSHostingView(rootView: PillOverlayView(appModel: appModel, onSizeChange: {}))
        self.hostingView.sizingOptions = [.intrinsicContentSize]
        self.panel.contentView = self.hostingView

        self.hostingView.rootView = PillOverlayView(
            appModel: appModel,
            onSizeChange: { [weak self] in
                self?.repositionPanel()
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
            panel.orderOut(nil)
        case .recording, .processing, .completed, .noSpeechDetected, .failed:
            let key = state.presentationKey
            if key == lastPresentationKey && panel.isVisible {
                return
            }
            lastPresentationKey = key
            repositionPanel()
            panel.orderFrontRegardless()
        }
    }

    public func repositionPanel() {
        hostingView.layoutSubtreeIfNeeded()
        let fitting = hostingView.fittingSize
        let size = NSSize(
            width: max(260, ceil(fitting.width)),
            height: max(52, ceil(fitting.height))
        )
        let visibleFrame = PillOverlayLayout.activeScreenVisibleFrame()
        let targetFrame = PillOverlayLayout.bottomCenterFrame(panelSize: size, inVisibleFrame: visibleFrame)
        panel.setFrame(targetFrame, display: true)
    }
}
