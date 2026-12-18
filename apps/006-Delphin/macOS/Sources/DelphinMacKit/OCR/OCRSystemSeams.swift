import AppKit
import CoreGraphics
import Foundation

/// Errors thrown while capturing a screen region for local OCR.
public enum ScreenCaptureError: Error, LocalizedError, Equatable, Sendable {
    case permissionDenied
    case invalidRegion
    case captureFailed(String)

    public var errorDescription: String? {
        switch self {
        case .permissionDenied:
            return "需要「螢幕錄製」權限才能擷取畫面進行本地 OCR 辨識。"
        case .invalidRegion:
            return "選取區域過小或無效，請重新拖曳框選文字範圍。"
        case .captureFailed(let message):
            return "擷取螢幕區域失敗：\(message)"
        }
    }
}

/// System seam for checking/requesting macOS Screen Recording permission and capturing a `CGImage` for a screen `CGRect`.
public protocol ScreenRegionCapturing: Sendable {
    func hasScreenRecordingPermission() -> Bool
    @discardableResult
    func requestScreenRecordingPermission() -> Bool
    func capture(region: CGRect) async throws -> CGImage
}

/// System seam for strictly on-device Vision OCR recognition.
public protocol LocalVisionOCRRecognizing: Sendable {
    func recognize(image: CGImage, regionRect: CGRect) async throws -> OCRRecognitionResult
}

/// System seam for writing full recognized OCR text to the macOS clipboard.
@MainActor
public protocol OCRClipboardWriting: AnyObject {
    func copyText(_ text: String)
}

/// UI seam abstracting the full-screen drag-selection & interactive OCR result overlay windows.
@MainActor
public protocol OCROverlayPresenting: AnyObject {
    func showRegionSelection(
        onRegionSelected: @escaping @MainActor (CGRect) -> Void,
        onCancel: @escaping @MainActor () -> Void
    )
    func showRecognizing(in regionRect: CGRect)
    func showResultOverlay(
        _ result: OCRRecognitionResult,
        onWordClicked: @escaping @MainActor (OCRWordHit) -> Void,
        onTextLookup: @escaping @MainActor (_ query: String, _ contextSentence: String?, _ screenPoint: CGPoint) -> Void,
        onTranslateAll: @escaping @MainActor (_ screenPoint: CGPoint) -> Void,
        onCopyAll: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    )
    func showPermissionRequired(
        onOpenSystemSettings: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    )
    func dismissOverlay()
}

/// Live `NSPasteboard` clipboard writer.
@MainActor
public final class SystemOCRClipboardWriter: OCRClipboardWriting {
    private let pasteboard: NSPasteboard

    public init(pasteboard: NSPasteboard = .general) {
        self.pasteboard = pasteboard
    }

    public func copyText(_ text: String) {
        pasteboard.clearContents()
        pasteboard.setString(text, forType: .string)
    }
}
