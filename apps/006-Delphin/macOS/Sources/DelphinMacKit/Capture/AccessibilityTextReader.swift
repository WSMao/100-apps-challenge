import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

/// Text captured from another macOS application via Accessibility API or clipboard fallback.
public struct CapturedTextSnapshot: Equatable, Sendable {
    public let text: String
    public let contextSentence: String?
    public let sourceAppBundleID: String?
    public let sourceURL: String?

    public init(
        text: String,
        contextSentence: String? = nil,
        sourceAppBundleID: String? = nil,
        sourceURL: String? = nil
    ) {
        self.text = text
        self.contextSentence = contextSentence
        self.sourceAppBundleID = sourceAppBundleID
        self.sourceURL = sourceURL
    }
}

/// System seam for macOS Accessibility (`AXUIElement`) text reading and permission inspection.
@MainActor
public protocol AccessibilityTextReading: AnyObject {
    var isAccessibilityTrusted: Bool { get }
    @discardableResult
    func requestAccessibilityPermission() -> Bool
    func frontmostApplicationBundleID() -> String?
    func readWord(at screenPoint: CGPoint) -> CapturedTextSnapshot?
    func readSelectedText() -> CapturedTextSnapshot?
}

/// Live macOS `AXUIElement` implementation reading hovered words and selected passages
/// across native apps, browsers, and PDF viewers.
@MainActor
public final class LiveAccessibilityTextReader: AccessibilityTextReading {
    public init() {}

    public var isAccessibilityTrusted: Bool {
        AXIsProcessTrusted()
    }

    @discardableResult
    public func requestAccessibilityPermission() -> Bool {
        let promptKey = "AXTrustedCheckOptionPrompt" as CFString
        let options = [promptKey: kCFBooleanTrue as Any] as CFDictionary
        return AXIsProcessTrustedWithOptions(options)
    }

    public func frontmostApplicationBundleID() -> String? {
        NSWorkspace.shared.frontmostApplication?.bundleIdentifier
    }

    public func readWord(at screenPoint: CGPoint) -> CapturedTextSnapshot? {
        guard isAccessibilityTrusted else { return nil }

        let axPoint = Self.convertToAccessibilityPoint(screenPoint)
        let systemWide = AXUIElementCreateSystemWide()
        var elementRef: AXUIElement?
        let hitResult = AXUIElementCopyElementAtPosition(
            systemWide,
            Float(axPoint.x),
            Float(axPoint.y),
            &elementRef
        )
        guard hitResult == .success, let element = elementRef else {
            return nil
        }

        let sourceApp = Self.bundleIdentifier(for: element) ?? frontmostApplicationBundleID()

        // 1. Parameterized range-for-position (Safari, Chrome, Mail, Notes, PDFView, TextEdit, etc.)
        var mutablePoint = axPoint
        if let pointValue = AXValueCreate(.cgPoint, &mutablePoint) {
            var rangeRef: CFTypeRef?
            let rangeStatus = AXUIElementCopyParameterizedAttributeValue(
                element,
                kAXRangeForPositionParameterizedAttribute as CFString,
                pointValue,
                &rangeRef
            )
            if rangeStatus == .success,
               let rangeValue = rangeRef,
               CFGetTypeID(rangeValue) == AXValueGetTypeID() {
                var cfRange = CFRange(location: 0, length: 0)
                if AXValueGetValue(rangeValue as! AXValue, .cfRange, &cfRange),
                   cfRange.location >= 0 {
                    // Guard against empty-margin snapping: when bounds for the resolved character are available,
                    // require the cursor to actually lie near that character rather than in blank whitespace.
                    var charRange = CFRange(location: cfRange.location, length: max(1, cfRange.length))
                    if let charBounds = Self.copyBoundsForRange(&charRange, from: element),
                       !Self.isPointNearCharacterBounds(axPoint, bounds: charBounds) {
                        return nil
                    }

                    if let fullText = Self.copyStringAttribute(kAXValueAttribute, from: element),
                       let extraction = SentenceContextExtractor.extractWordAndSentence(
                           from: fullText,
                           atUTF16Offset: cfRange.location
                       ) {
                        return CapturedTextSnapshot(
                            text: extraction.word,
                            contextSentence: extraction.sentence,
                            sourceAppBundleID: sourceApp
                        )
                    }

                    // Fallback: request a small text window around the character offset via AXStringForRange
                    let windowStart = max(0, cfRange.location - 200)
                    var windowRange = CFRange(location: windowStart, length: 400)
                    if let windowAXRange = AXValueCreate(.cfRange, &windowRange) {
                        var stringRef: CFTypeRef?
                        let strStatus = AXUIElementCopyParameterizedAttributeValue(
                            element,
                            kAXStringForRangeParameterizedAttribute as CFString,
                            windowAXRange,
                            &stringRef
                        )
                        if strStatus == .success,
                           let windowString = stringRef as? String,
                           let extraction = SentenceContextExtractor.extractWordAndSentence(
                               from: windowString,
                               atUTF16Offset: cfRange.location - windowStart
                           ) {
                            return CapturedTextSnapshot(
                                text: extraction.word,
                                contextSentence: extraction.sentence,
                                sourceAppBundleID: sourceApp
                            )
                        }
                    }
                }
            }
        }

        // 2. Fallback ONLY for leaf visible text/label roles (never structural containers like AXGroup /
        // AXScrollArea / AXWebArea whose hidden ARIA AXTitle may be e.g. "conversation" on empty space).
        let role = Self.copyStringAttribute(kAXRoleAttribute, from: element)
        guard Self.isTextFallbackRoleAllowed(role) else {
            return nil
        }

        if let rawValue = Self.copyStringAttribute(kAXValueAttribute, from: element)
            ?? Self.copyStringAttribute(kAXTitleAttribute, from: element) {
            let normalized = SentenceContextExtractor.normalizeWhitespace(rawValue)
            if !normalized.isEmpty,
               !normalized.contains(" "),
               let extraction = SentenceContextExtractor.extractWordAndSentence(
                   from: normalized,
                   atUTF16Offset: 0
               ) {
                return CapturedTextSnapshot(
                    text: extraction.word,
                    contextSentence: extraction.sentence,
                    sourceAppBundleID: sourceApp
                )
            }
        }

        return nil
    }

    public func readSelectedText() -> CapturedTextSnapshot? {
        guard isAccessibilityTrusted else { return nil }

        let systemWide = AXUIElementCreateSystemWide()
        var focusedRef: CFTypeRef?
        let focusResult = AXUIElementCopyAttributeValue(
            systemWide,
            kAXFocusedUIElementAttribute as CFString,
            &focusedRef
        )
        guard focusResult == .success,
              let focused = focusedRef,
              CFGetTypeID(focused) == AXUIElementGetTypeID() else {
            return nil
        }

        let focusedElement = focused as! AXUIElement
        guard let rawSelected = Self.copyStringAttribute(kAXSelectedTextAttribute, from: focusedElement) else {
            return nil
        }
        let selected = SentenceContextExtractor.normalizeWhitespace(rawSelected)
        guard !selected.isEmpty else { return nil }

        let sourceApp = Self.bundleIdentifier(for: focusedElement) ?? frontmostApplicationBundleID()

        var contextSentence: String?
        if let fullText = Self.copyStringAttribute(kAXValueAttribute, from: focusedElement),
           let selectedRange = Self.copyRangeAttribute(kAXSelectedTextRangeAttribute, from: focusedElement) {
            contextSentence = SentenceContextExtractor.extractSentence(
                from: fullText,
                aroundUTF16Range: NSRange(location: selectedRange.location, length: selectedRange.length)
            )
        }

        return CapturedTextSnapshot(
            text: selected,
            contextSentence: contextSentence ?? selected,
            sourceAppBundleID: sourceApp
        )
    }

    /// Only leaf visible text/label roles may fall back to single-word `AXTitle`/`AXValue` lookup.
    /// Structural containers (`AXGroup`, `AXScrollArea`, `AXWebArea`, `AXWindow`, etc.) often expose
    /// non-visible ARIA labels such as `"conversation"` when hovering empty space.
    public static func isTextFallbackRoleAllowed(_ role: String?) -> Bool {
        guard let role else { return false }
        let allowed: Set<String> = [
            kAXStaticTextRole as String,
            "AXLink",
            kAXButtonRole as String,
            kAXMenuItemRole as String
        ]
        return allowed.contains(role)
    }

    /// Returns `true` when `point` falls within `tolerance` points of the resolved character's bounding box.
    public static func isPointNearCharacterBounds(
        _ point: CGPoint,
        bounds: CGRect,
        tolerance: CGFloat = 10.0
    ) -> Bool {
        guard !bounds.isNull, bounds.width > 0 || bounds.height > 0 else {
            return true
        }
        return bounds.insetBy(dx: -tolerance, dy: -tolerance).contains(point)
    }

    /// Converts AppKit global screen coordinates (origin at bottom-left of primary screen)
    /// to Accessibility/Quartz global coordinates (origin at top-left of primary screen).
    private static func convertToAccessibilityPoint(_ appKitPoint: CGPoint) -> CGPoint {
        let primaryHeight = NSScreen.screens.first(where: { $0.frame.origin == .zero })?.frame.height
            ?? NSScreen.screens.first?.frame.height
        guard let primaryHeight else {
            return appKitPoint
        }
        return CGPoint(x: appKitPoint.x, y: primaryHeight - appKitPoint.y)
    }

    private static func copyBoundsForRange(_ range: inout CFRange, from element: AXUIElement) -> CGRect? {
        guard let rangeValue = AXValueCreate(.cfRange, &range) else { return nil }
        var boundsRef: CFTypeRef?
        let status = AXUIElementCopyParameterizedAttributeValue(
            element,
            kAXBoundsForRangeParameterizedAttribute as CFString,
            rangeValue,
            &boundsRef
        )
        guard status == .success,
              let value = boundsRef,
              CFGetTypeID(value) == AXValueGetTypeID() else {
            return nil
        }
        var rect = CGRect.zero
        guard AXValueGetValue(value as! AXValue, .cgRect, &rect) else { return nil }
        return rect
    }

    private static func copyStringAttribute(_ attribute: String, from element: AXUIElement) -> String? {
        var valueRef: CFTypeRef?
        let status = AXUIElementCopyAttributeValue(element, attribute as CFString, &valueRef)
        guard status == .success else { return nil }
        return valueRef as? String
    }

    private static func copyRangeAttribute(_ attribute: String, from element: AXUIElement) -> CFRange? {
        var valueRef: CFTypeRef?
        let status = AXUIElementCopyAttributeValue(element, attribute as CFString, &valueRef)
        guard status == .success,
              let axValue = valueRef,
              CFGetTypeID(axValue) == AXValueGetTypeID() else {
            return nil
        }
        var range = CFRange(location: 0, length: 0)
        guard AXValueGetValue(axValue as! AXValue, .cfRange, &range) else {
            return nil
        }
        return range
    }

    private static func bundleIdentifier(for element: AXUIElement) -> String? {
        var pid: pid_t = 0
        guard AXUIElementGetPid(element, &pid) == .success, pid > 0 else {
            return nil
        }
        return NSRunningApplication(processIdentifier: pid)?.bundleIdentifier
    }
}
