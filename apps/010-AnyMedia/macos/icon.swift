// Draws the app icon: `swift icon.swift <folder.iconset>`.
import AppKit

let folder = CommandLine.arguments[1]
for (points, scale) in [16, 32, 128, 256, 512].flatMap({ size in [(size, 1), (size, 2)] }) {
  let pixels = points * scale
  let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8, samplesPerPixel: 4,
    hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
  // Drawn on a 1024 grid, with the margin macOS icons have.
  let transform = NSAffineTransform()
  transform.scale(by: CGFloat(pixels) / 1024)
  transform.concat()
  let tile = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 185, yRadius: 185)
  NSGradient(
    starting: NSColor(red: 0.22, green: 0.74, blue: 0.97, alpha: 1),
    ending: NSColor(red: 0.01, green: 0.29, blue: 0.55, alpha: 1))!.draw(in: tile, angle: -90)
  NSColor.white.set()
  // A download arrow.
  let arrow = NSBezierPath()
  arrow.move(to: NSPoint(x: 330, y: 610))
  arrow.line(to: NSPoint(x: 694, y: 610))
  arrow.line(to: NSPoint(x: 512, y: 380))
  arrow.close()
  arrow.lineWidth = 50
  arrow.lineJoinStyle = .round
  arrow.fill()
  arrow.stroke()
  NSBezierPath(roundedRect: NSRect(x: 452, y: 590, width: 120, height: 190), xRadius: 40, yRadius: 40).fill()
  NSBezierPath(roundedRect: NSRect(x: 305, y: 240, width: 414, height: 60), xRadius: 30, yRadius: 30).fill()
  let name = "icon_\(points)x\(points)\(scale == 2 ? "@2x" : "").png"
  try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: folder).appending(path: name))
}
