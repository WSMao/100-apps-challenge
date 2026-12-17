import AppKit
import CoreGraphics
import Foundation
import Observation

/// Coordinates the macOS local region-screenshot OCR workflow:
/// `.idle` -> `.selectingRegion` -> `.recognizing` -> `.showingOverlay(result)` (or `.permissionRequired`),
/// routing clicked words to `LookupPopupCoordinator`, copying full paragraphs, and dismissing on `Esc`.
@MainActor
@Observable
public final class RegionOCRCoordinator {
    public enum State: Equatable {
        case idle
        case selectingRegion
        case recognizing(region: CGRect)
        case showingOverlay(OCRRecognitionResult)
        case permissionRequired
        case error(String)
    }

    public static let minimumSelectionDimension: CGFloat = 8.0
    public static let ocrSourceAppIdentifier = "com.wsmao.delphin.ocr"

    public private(set) var state: State = .idle
    public private(set) var didCopyFullText: Bool = false

    private let screenCapturer: any ScreenRegionCapturing
    private let ocrRecognizer: any LocalVisionOCRRecognizing
    private let clipboardWriter: any OCRClipboardWriting
    private let overlayPresenter: any OCROverlayPresenting
    private let lookupCoordinator: LookupPopupCoordinator
    private let hitTester: OCRWordHitTester
    private let openScreenRecordingSettings: @MainActor () -> Void

    public init(
        screenCapturer: any ScreenRegionCapturing,
        ocrRecognizer: any LocalVisionOCRRecognizing,
        clipboardWriter: any OCRClipboardWriting,
        overlayPresenter: any OCROverlayPresenting,
        lookupCoordinator: LookupPopupCoordinator,
        hitTester: OCRWordHitTester = OCRWordHitTester(),
        openScreenRecordingSettings: @escaping @MainActor () -> Void = RegionOCRCoordinator.defaultOpenScreenRecordingSettings
    ) {
        self.screenCapturer = screenCapturer
        self.ocrRecognizer = ocrRecognizer
        self.clipboardWriter = clipboardWriter
        self.overlayPresenter = overlayPresenter
        self.lookupCoordinator = lookupCoordinator
        self.hitTester = hitTester
        self.openScreenRecordingSettings = openScreenRecordingSettings
    }

    /// Initiates screen-region drag selection, or prompts for Screen Recording permission when unavailable.
    public func beginRegionSelection() {
        didCopyFullText = false

        guard screenCapturer.hasScreenRecordingPermission() else {
            screenCapturer.requestScreenRecordingPermission()
            state = .permissionRequired
            overlayPresenter.showPermissionRequired(
                onOpenSystemSettings: { [weak self] in
                    self?.openScreenRecordingSettings()
                    self?.dismiss()
                },
                onDismiss: { [weak self] in
                    self?.dismiss()
                }
            )
            return
        }

        state = .selectingRegion
        overlayPresenter.showRegionSelection(
            onRegionSelected: { [weak self] regionRect in
                guard let self else { return }
                Task { @MainActor in
                    await self.handleRegionSelected(regionRect)
                }
            },
            onCancel: { [weak self] in
                self?.dismiss()
            }
        )
    }

    /// Captures the user-selected region and runs strictly local Apple Vision OCR.
    public func handleRegionSelected(_ regionRect: CGRect) async {
        let standardized = regionRect.standardized
        guard standardized.width >= Self.minimumSelectionDimension,
              standardized.height >= Self.minimumSelectionDimension else {
            dismiss()
            return
        }

        didCopyFullText = false
        state = .recognizing(region: standardized)

        do {
            // Capture the clean screen region BEFORE showing any recognizing HUD overlay.
            let image = try await screenCapturer.capture(region: standardized)
            overlayPresenter.showRecognizing(in: standardized)
            let result = try await ocrRecognizer.recognize(image: image, regionRect: standardized)
            state = .showingOverlay(result)
            overlayPresenter.showResultOverlay(
                result,
                onWordClicked: { [weak self] hit in
                    guard let self else { return }
                    Task { @MainActor in
                        await self.handleWordHit(hit)
                    }
                },
                onTextLookup: { [weak self] query, contextSentence, screenPoint in
                    guard let self else { return }
                    Task { @MainActor in
                        await self.handleTextLookup(
                            query: query,
                            contextSentence: contextSentence,
                            at: screenPoint
                        )
                    }
                },
                onTranslateAll: { [weak self] screenPoint in
                    guard let self else { return }
                    Task { @MainActor in
                        _ = await self.translateFullText(at: screenPoint)
                    }
                },
                onCopyAll: { [weak self] in
                    _ = self?.copyFullText()
                },
                onDismiss: { [weak self] in
                    self?.dismiss()
                }
            )
        } catch ScreenCaptureError.permissionDenied {
            state = .permissionRequired
            overlayPresenter.showPermissionRequired(
                onOpenSystemSettings: { [weak self] in
                    self?.openScreenRecordingSettings()
                    self?.dismiss()
                },
                onDismiss: { [weak self] in
                    self?.dismiss()
                }
            )
        } catch {
            state = .error(error.localizedDescription)
            overlayPresenter.dismissOverlay()
        }
    }

    /// Hit-tests a screen-coordinate click against the currently displayed OCR result overlay
    /// and presents the standard floating lookup card if a recognized word was clicked.
    @discardableResult
    public func handleOverlayClick(at screenPoint: CGPoint) async -> Bool {
        guard case .showingOverlay(let result) = state else {
            return false
        }
        guard let hit = hitTester.hitTest(screenPoint: screenPoint, in: result) else {
            return false
        }
        await handleWordHit(hit)
        return true
    }

    /// Presents the standard floating lookup card for a recognized OCR word, bypassing the App Blacklist
    /// because the user explicitly invoked screenshot OCR.
    public func handleWordHit(_ hit: OCRWordHit) async {
        await lookupCoordinator.present(
            query: hit.cleanedQuery,
            contextSentence: hit.contextSentence,
            sourceApp: Self.ocrSourceAppIdentifier,
            at: hit.anchorPoint,
            ignoreBlacklist: true
        )
    }

    /// Presents the standard floating lookup/translation card for a word or highlighted sentence
    /// triggered directly inside the selectable OCR text reader window.
    public func handleTextLookup(
        query: String,
        contextSentence: String?,
        at screenPoint: CGPoint
    ) async {
        let cleaned = SentenceContextExtractor.normalizeWhitespace(query)
        guard !cleaned.isEmpty else { return }
        await lookupCoordinator.present(
            query: cleaned,
            contextSentence: contextSentence,
            sourceApp: Self.ocrSourceAppIdentifier,
            at: screenPoint,
            ignoreBlacklist: true
        )
    }

    /// Translates the entire recognized OCR paragraph in one action via the lookup pipeline.
    @discardableResult
    public func translateFullText(at screenPoint: CGPoint? = nil) async -> Bool {
        guard case .showingOverlay(let result) = state else {
            return false
        }
        let cleaned = SentenceContextExtractor.normalizeWhitespace(result.fullText)
        guard !cleaned.isEmpty else {
            return false
        }
        let anchor = screenPoint ?? CGPoint(x: result.regionRect.midX, y: result.regionRect.midY)
        await lookupCoordinator.present(
            query: cleaned,
            contextSentence: cleaned,
            sourceApp: Self.ocrSourceAppIdentifier,
            at: anchor,
            ignoreBlacklist: true
        )
        return true
    }

    /// Copies the entire recognized paragraph to the clipboard in a single action.
    @discardableResult
    public func copyFullText() -> Bool {
        guard case .showingOverlay(let result) = state else {
            return false
        }
        let text = result.fullText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else {
            return false
        }
        clipboardWriter.copyText(text)
        didCopyFullText = true
        return true
    }

    /// Dismisses any active OCR overlay and resets state back to `.idle` (invoked on `Esc`).
    public func dismiss() {
        state = .idle
        didCopyFullText = false
        overlayPresenter.dismissOverlay()
    }

    public static func defaultOpenScreenRecordingSettings() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") {
            NSWorkspace.shared.open(url)
        }
    }
}
