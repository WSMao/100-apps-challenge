import AppKit
import CoreGraphics
import SwiftUI

/// Selectable, non-editable AppKit text view for reading OCR results with:
/// 1. Direct `Option` + Hover word lookup (using `NSTrackingArea` + `SentenceContextExtractor`)
/// 2. Direct Highlight + `Option` sentence translation (via `.flagsChanged` monitor)
public struct SelectableOCRTextView: NSViewRepresentable {
    public let text: String
    public let palette: DelphinThemePalette
    public let onLookupRequested: @MainActor (_ query: String, _ contextSentence: String?, _ screenPoint: CGPoint) -> Void

    public init(
        text: String,
        palette: DelphinThemePalette,
        onLookupRequested: @escaping @MainActor (_ query: String, _ contextSentence: String?, _ screenPoint: CGPoint) -> Void
    ) {
        self.text = text
        self.palette = palette
        self.onLookupRequested = onLookupRequested
    }

    public func makeNSView(context: Context) -> NSScrollView {
        let scrollView = NSScrollView()
        scrollView.hasVerticalScroller = true
        scrollView.hasHorizontalScroller = false
        scrollView.autohidesScrollers = true
        scrollView.borderType = .noBorder
        scrollView.drawsBackground = false

        let textStorage = NSTextStorage()
        let layoutManager = NSLayoutManager()
        textStorage.addLayoutManager(layoutManager)
        let textContainer = NSTextContainer(
            size: NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        )
        textContainer.widthTracksTextView = true
        layoutManager.addTextContainer(textContainer)

        let textView = OCRReaderTextView(frame: .zero, textContainer: textContainer)
        textView.isEditable = false
        textView.isSelectable = true
        textView.isRichText = false
        textView.importsGraphics = false
        textView.allowsUndo = false
        textView.drawsBackground = false
        textView.textContainerInset = NSSize(width: 14, height: 12)
        textView.isVerticallyResizable = true
        textView.isHorizontallyResizable = false
        textView.autoresizingMask = [.width]
        textView.onLookupRequested = onLookupRequested
        textView.applyContent(text: text, palette: palette)

        scrollView.documentView = textView
        return scrollView
    }

    public func updateNSView(_ scrollView: NSScrollView, context: Context) {
        guard let textView = scrollView.documentView as? OCRReaderTextView else { return }
        textView.onLookupRequested = onLookupRequested
        textView.applyContent(text: text, palette: palette)
    }

    public static func dismantleNSView(_ scrollView: NSScrollView, coordinator: ()) {
        if let textView = scrollView.documentView as? OCRReaderTextView {
            textView.tearDownMonitors()
        }
    }
}

/// Backing `NSTextView` supporting Option+Hover single-word lookup and Highlight+Option sentence translation.
@MainActor
final class OCRReaderTextView: NSTextView {
    var onLookupRequested: (@MainActor (_ query: String, _ contextSentence: String?, _ screenPoint: CGPoint) -> Void)?

    private var hoverTrackingArea: NSTrackingArea?
    private var flagsMonitor: Any?
    private var wasOptionPressed: Bool = false
    private var lastHoveredWordKey: String?
    private var renderedText: String = ""
    private var renderedPaletteName: String = ""

    override init(frame frameRect: NSRect, textContainer container: NSTextContainer?) {
        super.init(frame: frameRect, textContainer: container)
        installFlagsMonitor()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        installFlagsMonitor()
    }

    deinit {
        MainActor.assumeIsolated {
            tearDownMonitors()
        }
    }

    func tearDownMonitors() {
        if let flagsMonitor {
            NSEvent.removeMonitor(flagsMonitor)
            self.flagsMonitor = nil
        }
    }

    func applyContent(text: String, palette: DelphinThemePalette) {
        let needsUpdate = (text != renderedText) || (palette.name != renderedPaletteName)
        guard needsUpdate else { return }

        renderedText = text
        renderedPaletteName = palette.name

        let paragraphStyle = NSMutableParagraphStyle()
        paragraphStyle.lineSpacing = 6
        paragraphStyle.paragraphSpacing = 8

        let textColor = NSColor(delphinHex: palette.primaryTextHex)
        let accentColor = NSColor(delphinHex: palette.accentHex)

        let attributes: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 14.5, weight: .regular),
            .foregroundColor: textColor,
            .paragraphStyle: paragraphStyle
        ]

        let previousSelection = selectedRange()
        textStorage?.setAttributedString(NSAttributedString(string: text, attributes: attributes))
        selectedTextAttributes = [
            .backgroundColor: accentColor.withAlphaComponent(palette.isDark ? 0.32 : 0.22),
            .foregroundColor: textColor
        ]

        let maxLen = (string as NSString).length
        if previousSelection.location + previousSelection.length <= maxLen {
            setSelectedRange(previousSelection)
        }
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let hoverTrackingArea {
            removeTrackingArea(hoverTrackingArea)
        }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseMoved, .mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        hoverTrackingArea = area
    }

    override func mouseMoved(with event: NSEvent) {
        super.mouseMoved(with: event)
        guard NSEvent.modifierFlags.contains(.option) else {
            lastHoveredWordKey = nil
            return
        }
        guard selectedRange().length == 0 else {
            return
        }
        let localPoint = convert(event.locationInWindow, from: nil)
        triggerHoverWordLookup(atLocalPoint: localPoint, screenPoint: NSEvent.mouseLocation)
    }

    override func mouseExited(with event: NSEvent) {
        super.mouseExited(with: event)
        lastHoveredWordKey = nil
    }

    private func installFlagsMonitor() {
        guard flagsMonitor == nil else { return }
        flagsMonitor = NSEvent.addLocalMonitorForEvents(matching: .flagsChanged) { [weak self] event in
            self?.handleFlagsChanged(event.modifierFlags)
            return event
        }
    }

    private func handleFlagsChanged(_ flags: NSEvent.ModifierFlags) {
        let isOptionPressed = flags.contains(.option)
        defer { wasOptionPressed = isOptionPressed }

        if !isOptionPressed {
            lastHoveredWordKey = nil
            return
        }

        // Trigger on Option key press transition while this reader window is visible.
        guard !wasOptionPressed, let window, window.isVisible else { return }

        let currentSelection = selectedRange()
        if currentSelection.length > 0 {
            let nsText = string as NSString
            if currentSelection.location + currentSelection.length <= nsText.length {
                let rawSelected = nsText.substring(with: currentSelection)
                let cleaned = SentenceContextExtractor.normalizeWhitespace(rawSelected)
                if !cleaned.isEmpty {
                    onLookupRequested?(cleaned, string, NSEvent.mouseLocation)
                    return
                }
            }
        }

        // No active selection: if cursor is currently hovering inside this text view, look up the word immediately.
        let screenPoint = NSEvent.mouseLocation
        let windowPoint = window.convertPoint(fromScreen: screenPoint)
        let localPoint = convert(windowPoint, from: nil)
        if bounds.contains(localPoint) {
            triggerHoverWordLookup(atLocalPoint: localPoint, screenPoint: screenPoint)
        }
    }

    private func triggerHoverWordLookup(atLocalPoint localPoint: NSPoint, screenPoint: CGPoint) {
        guard let charIndex = hoveredCharacterIndex(at: localPoint),
              let extraction = SentenceContextExtractor.extractWordAndSentence(from: string, atUTF16Offset: charIndex) else {
            lastHoveredWordKey = nil
            return
        }

        let key = "\(extraction.word.lowercased())#\(extraction.sentence)"
        guard key != lastHoveredWordKey else { return }
        lastHoveredWordKey = key

        onLookupRequested?(extraction.word, extraction.sentence, screenPoint)
    }

    private func hoveredCharacterIndex(at localPoint: NSPoint) -> Int? {
        guard !string.isEmpty,
              let layoutManager,
              let textContainer else {
            return nil
        }

        let containerPoint = NSPoint(
            x: localPoint.x - textContainerOrigin.x,
            y: localPoint.y - textContainerOrigin.y
        )
        var fraction: CGFloat = 0
        let charIndex = layoutManager.characterIndex(
            for: containerPoint,
            in: textContainer,
            fractionOfDistanceBetweenInsertionPoints: &fraction
        )
        let nsLength = (string as NSString).length
        guard charIndex < nsLength else { return nil }

        let glyphIndex = layoutManager.glyphIndexForCharacter(at: charIndex)
        let glyphRect = layoutManager.boundingRect(forGlyphRange: NSRange(location: glyphIndex, length: 1), in: textContainer)
        // Ensure cursor is genuinely over the glyph line rather than far off in blank space.
        guard glyphRect.insetBy(dx: -8, dy: -4).contains(containerPoint) else {
            return nil
        }
        return charIndex
    }
}

private extension NSColor {
    convenience init(delphinHex hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var value: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&value)
        let r = CGFloat((value >> 16) & 0xFF) / 255.0
        let g = CGFloat((value >> 8) & 0xFF) / 255.0
        let b = CGFloat(value & 0xFF) / 255.0
        self.init(red: r, green: g, blue: b, alpha: 1.0)
    }
}
