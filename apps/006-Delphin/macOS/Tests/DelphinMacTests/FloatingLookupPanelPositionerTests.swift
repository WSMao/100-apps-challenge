import CoreGraphics
import Testing
@testable import DelphinMacKit

@Suite("FloatingLookupPanelPositioner")
struct FloatingLookupPanelPositionerTests {
    let screenFrame = CGRect(x: 0, y: 0, width: 1440, height: 900)
    let panelSize = CGSize(width: 360, height: 320)

    @Test("Places panel below and right of anchor when ample space is available")
    func placesBelowAndRightByDefault() {
        let positioner = FloatingLookupPanelPositioner(cursorOffset: 14, screenPadding: 12)
        let anchor = CGPoint(x: 400, y: 600)

        let origin = positioner.origin(for: anchor, panelSize: panelSize, visibleFrame: screenFrame)

        #expect(origin.x == 414.0)
        #expect(origin.y == 266.0)
    }

    @Test("Clamps panel horizontally when anchor is near right screen edge")
    func clampsNearRightEdge() {
        let positioner = FloatingLookupPanelPositioner(cursorOffset: 14, screenPadding: 12)
        let anchor = CGPoint(x: 1380, y: 600)

        let origin = positioner.origin(for: anchor, panelSize: panelSize, visibleFrame: screenFrame)

        #expect(origin.x + panelSize.width <= screenFrame.maxX - 12)
        #expect(origin.x >= screenFrame.minX + 12)
    }

    @Test("Flips panel above anchor when anchor is near bottom screen edge")
    func flipsAboveNearBottomEdge() {
        let positioner = FloatingLookupPanelPositioner(cursorOffset: 14, screenPadding: 12)
        let anchor = CGPoint(x: 400, y: 120)

        let origin = positioner.origin(for: anchor, panelSize: panelSize, visibleFrame: screenFrame)

        #expect(origin.y == 134.0)
        #expect(origin.y >= screenFrame.minY + 12)
        #expect(origin.y + panelSize.height <= screenFrame.maxY - 12)
    }

    @Test("Clamps panel completely inside multi-monitor non-zero origin visible frame")
    func clampsInsideSecondaryMonitorVisibleFrame() {
        let secondaryScreen = CGRect(x: 1440, y: 100, width: 1280, height: 800)
        let positioner = FloatingLookupPanelPositioner(cursorOffset: 12, screenPadding: 16)
        let anchor = CGPoint(x: 1442, y: 895)

        let origin = positioner.origin(for: anchor, panelSize: panelSize, visibleFrame: secondaryScreen)

        #expect(origin.x >= secondaryScreen.minX + 16)
        #expect(origin.x + panelSize.width <= secondaryScreen.maxX - 16)
        #expect(origin.y >= secondaryScreen.minY + 16)
        #expect(origin.y + panelSize.height <= secondaryScreen.maxY - 16)
    }
}
