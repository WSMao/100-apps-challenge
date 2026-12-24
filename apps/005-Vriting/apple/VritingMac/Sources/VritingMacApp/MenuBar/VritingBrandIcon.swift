import AppKit
import CoreGraphics
import Foundation

/// Vector renderer for Vriting's locked Origami V Menu Bar icon
/// (`apps/005-Vriting/docs/design/logo-spec.html`, Issue #354).
public enum VritingBrandIcon {
    public static let menuBarPointSize = NSSize(width: 18, height: 18)

    public static let sparkleColor = NSColor(
        srgbRed: 236.0 / 255.0,
        green: 72.0 / 255.0,
        blue: 153.0 / 255.0,
        alpha: 1.0
    )

    /// Returns a resolution-independent 18×18pt Menu Bar icon matching `logo-spec.html`:
    /// adaptive Origami V ribbons (`labelColor` at 58% / 100%) with the coral-pink `#EC4899` sparkle.
    public static func menuBarImage(accessibilityDescription: String = "Vriting") -> NSImage {
        let image = NSImage(size: menuBarPointSize, flipped: true) { rect in
            guard let ctx = NSGraphicsContext.current?.cgContext else { return false }
            ctx.saveGState()
            defer { ctx.restoreGState() }

            let scaleX = rect.width / 24.0
            let scaleY = rect.height / 24.0
            ctx.translateBy(x: rect.minX, y: rect.minY)
            ctx.scaleBy(x: scaleX, y: scaleY)

            // Left ribbon: M3.2 4.5 L8.0 4.5 L12.4 19.2 L8.8 19.2 Z (58% adaptive foreground)
            let leftRibbon = CGMutablePath()
            leftRibbon.move(to: CGPoint(x: 3.2, y: 4.5))
            leftRibbon.addLine(to: CGPoint(x: 8.0, y: 4.5))
            leftRibbon.addLine(to: CGPoint(x: 12.4, y: 19.2))
            leftRibbon.addLine(to: CGPoint(x: 8.8, y: 19.2))
            leftRibbon.closeSubpath()
            ctx.addPath(leftRibbon)
            ctx.setFillColor(NSColor.labelColor.withAlphaComponent(0.58).cgColor)
            ctx.fillPath()

            // Right ribbon: M15.4 4.5 L20.2 4.5 L12.4 19.2 L10.2 14.8 Z (100% adaptive foreground)
            let rightRibbon = CGMutablePath()
            rightRibbon.move(to: CGPoint(x: 15.4, y: 4.5))
            rightRibbon.addLine(to: CGPoint(x: 20.2, y: 4.5))
            rightRibbon.addLine(to: CGPoint(x: 12.4, y: 19.2))
            rightRibbon.addLine(to: CGPoint(x: 10.2, y: 14.8))
            rightRibbon.closeSubpath()
            ctx.addPath(rightRibbon)
            ctx.setFillColor(NSColor.labelColor.cgColor)
            ctx.fillPath()

            // AI Sparkle (#EC4899): M18.8 13.5 L19.8 16.2 L22.5 17.2 L19.8 18.2 L18.8 20.9 L17.8 18.2 L15.1 17.2 L17.8 16.2 Z
            let sparkle = CGMutablePath()
            sparkle.move(to: CGPoint(x: 18.8, y: 13.5))
            sparkle.addLine(to: CGPoint(x: 19.8, y: 16.2))
            sparkle.addLine(to: CGPoint(x: 22.5, y: 17.2))
            sparkle.addLine(to: CGPoint(x: 19.8, y: 18.2))
            sparkle.addLine(to: CGPoint(x: 18.8, y: 20.9))
            sparkle.addLine(to: CGPoint(x: 17.8, y: 18.2))
            sparkle.addLine(to: CGPoint(x: 15.1, y: 17.2))
            sparkle.addLine(to: CGPoint(x: 17.8, y: 16.2))
            sparkle.closeSubpath()
            ctx.addPath(sparkle)
            ctx.setFillColor(sparkleColor.cgColor)
            ctx.fillPath()

            return true
        }
        image.isTemplate = false
        image.accessibilityDescription = accessibilityDescription
        return image
    }
}
