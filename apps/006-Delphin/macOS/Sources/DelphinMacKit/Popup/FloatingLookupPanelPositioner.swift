import CoreGraphics

/// Pure coordinate calculator that positions the floating lookup panel near a target screen point
/// while guaranteeing the panel stays within the screen's visible frame.
public struct FloatingLookupPanelPositioner: Sendable, Equatable {
    public let cursorOffset: CGFloat
    public let screenPadding: CGFloat

    public init(cursorOffset: CGFloat = 14, screenPadding: CGFloat = 12) {
        self.cursorOffset = cursorOffset
        self.screenPadding = screenPadding
    }

    /// Computes the bottom-left AppKit screen origin for a panel of `panelSize` anchored at `anchor`
    /// inside `visibleFrame`.
    public func origin(
        for anchor: CGPoint,
        panelSize: CGSize,
        visibleFrame: CGRect
    ) -> CGPoint {
        let minX = visibleFrame.minX + screenPadding
        let maxX = max(minX, visibleFrame.maxX - screenPadding - panelSize.width)
        let preferredX = anchor.x + cursorOffset
        let clampedX = min(max(preferredX, minX), maxX)

        let minY = visibleFrame.minY + screenPadding
        let maxY = max(minY, visibleFrame.maxY - screenPadding - panelSize.height)

        let belowY = anchor.y - cursorOffset - panelSize.height
        let aboveY = anchor.y + cursorOffset
        let preferredY = belowY >= minY ? belowY : aboveY
        let clampedY = min(max(preferredY, minY), maxY)

        return CGPoint(x: clampedX, y: clampedY)
    }
}
