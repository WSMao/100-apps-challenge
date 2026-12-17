import AppKit
import CoreGraphics
import SwiftUI
import DelphinCore

/// Seam abstracting floating NSPanel presentation for unit testing and downstream capture modules (#302, #303).
@MainActor
public protocol FloatingLookupPanelPresenting: AnyObject {
    var isVisible: Bool { get }
    func show(at screenPoint: CGPoint)
    func dismiss()
}

/// Manages the lightweight, non-focus-stealing `NSPanel` hosting `LookupPopupView`.
@MainActor
public final class FloatingLookupPanelController: FloatingLookupPanelPresenting {
    public static let defaultPanelSize = CGSize(width: 360, height: 340)

    private let panel: NSPanel
    private let positioner: FloatingLookupPanelPositioner
    private let panelSize: CGSize
    private var lastAnchorPoint: CGPoint?

    public var isVisible: Bool {
        panel.isVisible
    }

    public init(
        viewModel: LookupPopupViewModel,
        positioner: FloatingLookupPanelPositioner = FloatingLookupPanelPositioner(),
        panelSize: CGSize = FloatingLookupPanelController.defaultPanelSize,
        onFlashcardSaved: (() -> Void)? = nil
    ) {
        self.positioner = positioner
        self.panelSize = panelSize
        self.panel = Self.makePanel(size: panelSize)

        let rootView = LookupPopupView(
            viewModel: viewModel,
            onDismiss: { [weak self] in
                self?.dismiss()
            },
            onFlashcardSaved: onFlashcardSaved,
            onContentSizeMayHaveChanged: { [weak self] in
                self?.relayoutIfVisible()
            }
        )
        let hostingView = NSHostingView(rootView: rootView)
        hostingView.sizingOptions = [.intrinsicContentSize]
        hostingView.frame = CGRect(origin: .zero, size: panelSize)
        self.panel.contentView = hostingView
    }

    /// Creates a borderless, non-activating floating `NSPanel` that never steals focus from the reader app.
    public static func makePanel(size: CGSize) -> NSPanel {
        let panel = NSPanel(
            contentRect: CGRect(origin: .zero, size: size),
            styleMask: [.nonactivatingPanel, .borderless],
            backing: .buffered,
            defer: false
        )
        panel.level = .floating
        panel.isFloatingPanel = true
        panel.becomesKeyOnlyIfNeeded = true
        panel.hidesOnDeactivate = false
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.isMovableByWindowBackground = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        return panel
    }

    public func show(at screenPoint: CGPoint) {
        lastAnchorPoint = screenPoint
        applyLayout(at: screenPoint)
        panel.orderFrontRegardless()
    }

    public func dismiss() {
        panel.orderOut(nil)
    }

    private func relayoutIfVisible() {
        guard panel.isVisible, let anchor = lastAnchorPoint else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self, self.panel.isVisible else { return }
            self.applyLayout(at: anchor)
        }
    }

    private func applyLayout(at screenPoint: CGPoint) {
        let targetScreen = NSScreen.screens.first(where: { $0.frame.contains(screenPoint) }) ?? NSScreen.main
        let visibleFrame = targetScreen?.visibleFrame ?? CGRect(x: 0, y: 0, width: 1440, height: 900)
        panel.contentView?.layoutSubtreeIfNeeded()
        let fittedSize = panel.contentView?.fittingSize ?? panelSize
        let resolvedSize = CGSize(
            width: max(panelSize.width, fittedSize.width),
            height: max(140, min(480, fittedSize.height))
        )

        let origin = positioner.origin(
            for: screenPoint,
            panelSize: resolvedSize,
            visibleFrame: visibleFrame
        )
        panel.setFrame(CGRect(origin: origin, size: resolvedSize), display: true)
    }
}

/// Primary integration seam for downstream #302 (Global Word Capture) and #303 (Local OCR).
/// Enforces App Blacklist checks, triggers dictionary lookup, and displays the floating popup panel.
@MainActor
public final class LookupPopupCoordinator {
    public let viewModel: LookupPopupViewModel
    public let settingsStore: DelphinSettingsStore
    private let panelPresenter: any FloatingLookupPanelPresenting

    public var isPanelVisible: Bool {
        panelPresenter.isVisible
    }

    public init(
        viewModel: LookupPopupViewModel,
        settingsStore: DelphinSettingsStore,
        panelPresenter: any FloatingLookupPanelPresenting
    ) {
        self.viewModel = viewModel
        self.settingsStore = settingsStore
        self.panelPresenter = panelPresenter
    }

    /// Presents the floating lookup popup at `screenPoint` for `query`.
    /// Returns `false` if suppressed by `settingsStore.appBlacklist` (when `ignoreBlacklist == false`).
    @discardableResult
    public func present(
        query: String,
        contextSentence: String? = nil,
        sourceApp: String? = nil,
        sourceURL: String? = nil,
        at screenPoint: CGPoint,
        ignoreBlacklist: Bool = false
    ) async -> Bool {
        if !ignoreBlacklist,
           let sourceApp,
           settingsStore.isAppBlacklisted(sourceApp) {
            return false
        }

        panelPresenter.show(at: screenPoint)
        await viewModel.lookup(
            query: query,
            contextSentence: contextSentence,
            sourceApp: sourceApp,
            sourceURL: sourceURL
        )
        return true
    }

    public func dismiss() {
        viewModel.stopAudio()
        panelPresenter.dismiss()
    }
}
