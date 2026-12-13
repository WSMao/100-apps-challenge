import AppKit
import CoreKit
import SwiftUI

@MainActor
public final class AnswerPanelController {
    private static let escapeKeyCode: UInt16 = 53

    private let appModel: VritingAppModel
    private let panel: AnswerPanel
    private let hostingView: NSHostingView<AnswerPanelView>
    private var globalEscapeMonitor: Any?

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

    deinit {
        if let globalEscapeMonitor {
            NSEvent.removeMonitor(globalEscapeMonitor)
        }
    }

    public var isVisible: Bool {
        panel.isVisible
    }

    public func show(result: AskAIResult) {
        if !panel.isVisible {
            let visibleFrame = AnswerPanelLayout.activeScreenVisibleFrame()
            let targetFrame = AnswerPanelLayout.centeredFrame(
                panelSize: AnswerPanelLayout.defaultSize,
                inVisibleFrame: visibleFrame
            )
            panel.setFrame(targetFrame, display: true)
        }
        panel.title = result.question
        panel.orderFrontRegardless()
        panel.makeKey()
        installGlobalEscapeMonitorIfNeeded()
    }

    public func dismiss() {
        removeGlobalEscapeMonitor()
        panel.orderOut(nil)
    }

    /// Handles a global `Esc` key event when the Answer Panel is visible over another foreground app.
    /// Does not dismiss while a Dictation Session is actively recording (letting `Esc` cancel recording first).
    public func handleGlobalEscapeKey() {
        guard isVisible, !appModel.sessionState.isRecording else { return }
        appModel.dismissAnswerPanel()
    }

    private func installGlobalEscapeMonitorIfNeeded() {
        guard globalEscapeMonitor == nil else { return }
        globalEscapeMonitor = NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard event.keyCode == Self.escapeKeyCode else { return }
            Task { @MainActor [weak self] in
                self?.handleGlobalEscapeKey()
            }
        }
    }

    private func removeGlobalEscapeMonitor() {
        if let globalEscapeMonitor {
            NSEvent.removeMonitor(globalEscapeMonitor)
            self.globalEscapeMonitor = nil
        }
    }
}
