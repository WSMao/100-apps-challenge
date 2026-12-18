import AppKit
import CoreGraphics
import SwiftUI

/// Native vector rendering of the finalized Delphin C1 ("Orbit Pulse") brand mark
/// matching `apps/006-Delphin/docs/design/delphin-design-final.html`.
public struct DelphinAppIconMark: View {
    public let size: CGFloat
    public let isDark: Bool

    public init(size: CGFloat = 32, isDark: Bool = false) {
        self.size = size
        self.isDark = isDark
    }

    public var body: some View {
        Canvas { context, canvasSize in
            let s = min(canvasSize.width, canvasSize.height) / 120.0
            let rect = CGRect(origin: .zero, size: canvasSize)

            // Background gradient
            let bgColors: [Color] = isDark
                ? [Color(red: 9/255, green: 14/255, blue: 24/255), Color(red: 19/255, green: 29/255, blue: 46/255)]
                : [Color(red: 2/255, green: 132/255, blue: 199/255), Color(red: 15/255, green: 23/255, blue: 42/255)]
            context.fill(
                Path(rect),
                with: .linearGradient(
                    Gradient(colors: bgColors),
                    startPoint: .zero,
                    endPoint: CGPoint(x: canvasSize.width, y: canvasSize.height)
                )
            )

            // Luminous orbit ring (cx=60, cy=60, r=41, stroke=6.5)
            let accentCyan = isDark
                ? Color(red: 34/255, green: 211/255, blue: 238/255)
                : Color(red: 125/255, green: 211/255, blue: 252/255)
            let ringRect = CGRect(x: 19 * s, y: 19 * s, width: 82 * s, height: 82 * s)
            context.stroke(
                Path(ellipseIn: ringRect),
                with: .linearGradient(
                    Gradient(colors: [accentCyan, .white]),
                    startPoint: CGPoint(x: 0, y: canvasSize.height),
                    endPoint: CGPoint(x: canvasSize.width, y: 0)
                ),
                style: StrokeStyle(lineWidth: 6.5 * s)
            )

            // Minimalist negative-space dolphin silhouette inside orbit
            let dolphinPath = Self.dolphinSilhouettePath(scale: s)
            let dolphinColor = isDark
                ? Color(red: 241/255, green: 245/255, blue: 249/255)
                : .white
            context.fill(dolphinPath, with: .color(dolphinColor))

            // Acoustic memory accent dot (cx=85, cy=77, r=4)
            let dotRect = CGRect(x: 81 * s, y: 73 * s, width: 8 * s, height: 8 * s)
            context.fill(Path(ellipseIn: dotRect), with: .color(accentCyan))
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.225, style: .continuous))
    }

    static func dolphinSilhouettePath(scale s: CGFloat) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: 35 * s, y: 73 * s))
        path.addCurve(
            to: CGPoint(x: 78 * s, y: 41.5 * s),
            control1: CGPoint(x: 40.5 * s, y: 51.5 * s),
            control2: CGPoint(x: 58 * s, y: 39 * s)
        )
        path.addCurve(
            to: CGPoint(x: 91 * s, y: 50 * s),
            control1: CGPoint(x: 84 * s, y: 42.3 * s),
            control2: CGPoint(x: 88.8 * s, y: 45.5 * s)
        )
        path.addCurve(
            to: CGPoint(x: 73 * s, y: 56.5 * s),
            control1: CGPoint(x: 84.2 * s, y: 49.4 * s),
            control2: CGPoint(x: 77.6 * s, y: 51.8 * s)
        )
        path.addCurve(
            to: CGPoint(x: 57.8 * s, y: 76.8 * s),
            control1: CGPoint(x: 66.8 * s, y: 62.8 * s),
            control2: CGPoint(x: 63.8 * s, y: 70.8 * s)
        )
        path.addCurve(
            to: CGPoint(x: 40.5 * s, y: 80.5 * s),
            control1: CGPoint(x: 52.8 * s, y: 81.8 * s),
            control2: CGPoint(x: 45.8 * s, y: 82.8 * s)
        )
        path.addCurve(
            to: CGPoint(x: 43.2 * s, y: 67.6 * s),
            control1: CGPoint(x: 45.2 * s, y: 75.8 * s),
            control2: CGPoint(x: 46.2 * s, y: 70.4 * s)
        )
        path.addCurve(
            to: CGPoint(x: 35 * s, y: 73 * s),
            control1: CGPoint(x: 40 * s, y: 70 * s),
            control2: CGPoint(x: 37.2 * s, y: 72 * s)
        )
        path.closeSubpath()
        return path
    }
}

/// Renders the monochrome macOS Menu Bar template image (`isTemplate = true`) for C1 ("Orbit Pulse").
public enum DelphinMenuBarIcon {
    @MainActor
    public static func makeTemplateImage(pointSize: CGFloat = 18) -> NSImage {
        let image = NSImage(size: NSSize(width: pointSize, height: pointSize), flipped: true) { bounds in
            guard let cg = NSGraphicsContext.current?.cgContext else { return false }
            let s = min(bounds.width, bounds.height) / 24.0
            cg.setStrokeColor(NSColor.labelColor.cgColor)
            cg.setFillColor(NSColor.labelColor.cgColor)

            // Outer ring (cx=12, cy=12, r=9.2, stroke=1.9)
            let ringRect = CGRect(x: 2.8 * s, y: 2.8 * s, width: 18.4 * s, height: 18.4 * s)
            cg.setLineWidth(1.9 * s)
            cg.strokeEllipse(in: ringRect)

            // Minimalist dolphin silhouette (scaled from 120-space to 24-space)
            let dolphin = DelphinAppIconMark.dolphinSilhouettePath(scale: s * 0.2)
            cg.addPath(dolphin.cgPath)
            cg.fillPath()
            return true
        }
        image.isTemplate = true
        return image
    }
}
