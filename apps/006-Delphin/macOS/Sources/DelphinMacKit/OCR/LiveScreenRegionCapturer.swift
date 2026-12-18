import AppKit
import CoreGraphics
import Foundation
import ScreenCaptureKit

/// Pure coordinate conversion between AppKit screen space (bottom-left origin)
/// and CoreGraphics / ScreenCaptureKit display space (top-left origin relative to primary display).
public enum ScreenCaptureCoordinateConverter {
    public static func quartzRect(
        fromAppKitRect appKitRect: CGRect,
        primaryDisplayHeight: CGFloat
    ) -> CGRect {
        let standardized = appKitRect.standardized
        let quartzY = primaryDisplayHeight - (standardized.origin.y + standardized.height)
        return CGRect(
            x: standardized.origin.x,
            y: quartzY,
            width: standardized.width,
            height: standardized.height
        )
    }
}

/// Live macOS Screen Recording capturer using `CGPreflightScreenCaptureAccess` / `CGRequestScreenCaptureAccess`
/// and `ScreenCaptureKit` (`SCScreenshotManager`) across single and multi-monitor setups.
public struct LiveScreenRegionCapturer: ScreenRegionCapturing, Sendable {
    public init() {}

    public func hasScreenRecordingPermission() -> Bool {
        CGPreflightScreenCaptureAccess()
    }

    @discardableResult
    public func requestScreenRecordingPermission() -> Bool {
        CGRequestScreenCaptureAccess()
    }

    public func capture(region: CGRect) async throws -> CGImage {
        let standardized = region.standardized
        guard standardized.width >= 1, standardized.height >= 1 else {
            throw ScreenCaptureError.invalidRegion
        }
        guard hasScreenRecordingPermission() else {
            throw ScreenCaptureError.permissionDenied
        }

        let (primaryHeight, scaleFactor) = await MainActor.run { () -> (CGFloat, CGFloat) in
            let primary = NSScreen.screens.first(where: { $0.frame.origin == .zero })?.frame.height
                ?? NSScreen.screens.first?.frame.height
                ?? 1080
            let matchingScreen = NSScreen.screens.first(where: { $0.frame.intersects(standardized) })
                ?? NSScreen.main
            let scale = matchingScreen?.backingScaleFactor ?? 2.0
            return (primary, scale)
        }

        let quartzRegion = ScreenCaptureCoordinateConverter.quartzRect(
            fromAppKitRect: standardized,
            primaryDisplayHeight: primaryHeight
        )

        let content: SCShareableContent
        do {
            content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        } catch {
            throw ScreenCaptureError.captureFailed(error.localizedDescription)
        }

        // Select the display containing the largest intersection with the requested region.
        let bestDisplay = content.displays.max { lhs, rhs in
            let lhsArea = area(of: lhs.frame.intersection(quartzRegion))
            let rhsArea = area(of: rhs.frame.intersection(quartzRegion))
            return lhsArea < rhsArea
        }

        guard let display = bestDisplay else {
            throw ScreenCaptureError.captureFailed("No active display found for selected region.")
        }

        let intersectedQuartz = display.frame.intersection(quartzRegion)
        guard !intersectedQuartz.isNull,
              intersectedQuartz.width >= 1,
              intersectedQuartz.height >= 1 else {
            throw ScreenCaptureError.invalidRegion
        }

        let displayLocalRect = CGRect(
            x: intersectedQuartz.origin.x - display.frame.origin.x,
            y: intersectedQuartz.origin.y - display.frame.origin.y,
            width: intersectedQuartz.width,
            height: intersectedQuartz.height
        )

        // Explicitly exclude Delphin's own overlay/HUD windows so they can never be captured into the OCR image.
        let ownPID = ProcessInfo.processInfo.processIdentifier
        let ownApps = content.applications.filter { $0.processID == ownPID }
        let filter = SCContentFilter(display: display, excludingApplications: ownApps, exceptingWindows: [])
        let config = SCStreamConfiguration()
        config.sourceRect = displayLocalRect
        config.width = max(1, Int((displayLocalRect.width * scaleFactor).rounded()))
        config.height = max(1, Int((displayLocalRect.height * scaleFactor).rounded()))
        config.captureResolution = .best
        config.showsCursor = false

        do {
            return try await SCScreenshotManager.captureImage(
                contentFilter: filter,
                configuration: config
            )
        } catch {
            throw ScreenCaptureError.captureFailed(error.localizedDescription)
        }
    }

    private func area(of rect: CGRect) -> CGFloat {
        guard !rect.isNull, !rect.isEmpty else { return 0 }
        return rect.width * rect.height
    }
}
