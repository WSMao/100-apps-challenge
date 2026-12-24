import CoreGraphics
import Foundation

/// Top-left normalized bounding box in `[0.0, 1.0]` coordinate space matching
/// Flutter's `NormalizedBoundingBox`.
struct NormalizedRect: Equatable {
  let left: Double
  let top: Double
  let width: Double
  let height: Double

  func toDictionary() -> [String: Double] {
    [
      "left": left,
      "top": top,
      "width": width,
      "height": height,
    ]
  }
}

/// Top-left normalized quadrilateral corners in `[0.0, 1.0]` coordinate space
/// matching Flutter's `ScannerQuad`.
struct NormalizedQuad: Equatable {
  let topLeft: CGPoint
  let topRight: CGPoint
  let bottomRight: CGPoint
  let bottomLeft: CGPoint

  func toDictionary() -> [String: [String: Double]] {
    [
      "topLeft": ["x": Double(topLeft.x), "y": Double(topLeft.y)],
      "topRight": ["x": Double(topRight.x), "y": Double(topRight.y)],
      "bottomRight": ["x": Double(bottomRight.x), "y": Double(bottomRight.y)],
      "bottomLeft": ["x": Double(bottomLeft.x), "y": Double(bottomLeft.y)],
    ]
  }
}

/// Pure coordinate conversion helpers between Apple Vision (bottom-left origin,
/// normalized `[0, 1]`) and Flutter UI (top-left origin, normalized `[0, 1]`).
enum ScannerCoordinateMapper {
  static func clampUnit(_ value: Double) -> Double {
    min(max(value, 0.0), 1.0)
  }

  /// Converts a Vision bounding box (bottom-left origin) into a top-left
  /// normalized rectangle clamped to `[0.0, 1.0]`.
  static func visionRectToTopLeftNormalized(_ visionRect: CGRect) -> NormalizedRect {
    let left = clampUnit(Double(visionRect.origin.x))
    let rawTop = 1.0 - Double(visionRect.origin.y) - Double(visionRect.size.height)
    let top = clampUnit(rawTop)
    let width = clampUnit(min(Double(visionRect.size.width), 1.0 - left))
    let height = clampUnit(min(Double(visionRect.size.height), 1.0 - top))
    return NormalizedRect(left: left, top: top, width: width, height: height)
  }

  /// Converts a Vision normalized point (bottom-left origin) into a top-left
  /// normalized point clamped to `[0.0, 1.0]`.
  static func visionPointToTopLeftNormalized(_ visionPoint: CGPoint) -> CGPoint {
    CGPoint(
      x: clampUnit(Double(visionPoint.x)),
      y: clampUnit(1.0 - Double(visionPoint.y))
    )
  }

  /// Converts Vision document corners (bottom-left normalized) into a top-left
  /// normalized `NormalizedQuad`.
  static func visionQuadToTopLeftNormalized(
    topLeft: CGPoint,
    topRight: CGPoint,
    bottomRight: CGPoint,
    bottomLeft: CGPoint
  ) -> NormalizedQuad {
    NormalizedQuad(
      topLeft: visionPointToTopLeftNormalized(topLeft),
      topRight: visionPointToTopLeftNormalized(topRight),
      bottomRight: visionPointToTopLeftNormalized(bottomRight),
      bottomLeft: visionPointToTopLeftNormalized(bottomLeft)
    )
  }
}
