import AppKit
import CoreKit
import SwiftUI

@MainActor
public final class AnswerPanelController {
    private let appModel: VritingAppModel
    private let panel: AnswerPanel
    private let hostingView: NSHostingView<AnswerPanelView>

    public init(appModel: VritingAppModel) {
        self.appModel = appModel
        let initialRect = NSRect(origin: .zero, size: AnswerPanelLayout.defaultSize)
        self.panel = AnswerPanel(contentRect: initialRect)
        self.hostingView = NSHostingView(rootView: AnswerPanelView(appModel: appModel))
        self.hostingView.wantsLayer = true
        self.hostingView.layer?.backgroundColor = NSColor.clear.cgColor
        self.hostingView.layer?.isOpaque = false
        self.panel.contentView = self.hostingView

        self.panel.onEscapePressed = { [weak appModel] in
            appModel?.dismissAnswerPanel()
        }
    }

    public var isVisible: Bool {
        panel.isVisible
    }

    public func show(result _: AskAIResult) {
        if !panel.isVisible {
            let visibleFrame = AnswerPanelLayout.activeScreenVisibleFrame()
            let targetFrame = AnswerPanelLayout.centeredFrame(
                panelSize: AnswerPanelLayout.defaultSize,
                inVisibleFrame: visibleFrame
            )
            panel.setFrame(targetFrame, display: true)
        }
        panel.orderFrontRegardless()
        panel.makeKey()
    }

    public func dismiss() {
        panel.orderOut(nil)
    }
}
