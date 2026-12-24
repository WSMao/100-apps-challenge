import CoreImage
import XCTest
@testable import Runner

final class ScannerBridgeTests: XCTestCase {
  func testVisionRectToTopLeftNormalizedConvertsBottomLeftOrigin() {
    // Vision bounding box near the top of the image: y = 0.80, height = 0.10
    let visionRect = CGRect(x: 0.25, y: 0.80, width: 0.50, height: 0.10)

    let normalized = ScannerCoordinateMapper.visionRectToTopLeftNormalized(visionRect)

    XCTAssertEqual(normalized.left, 0.25, accuracy: 0.0001)
    XCTAssertEqual(normalized.top, 0.10, accuracy: 0.0001)
    XCTAssertEqual(normalized.width, 0.50, accuracy: 0.0001)
    XCTAssertEqual(normalized.height, 0.10, accuracy: 0.0001)
  }

  func testVisionRectToTopLeftNormalizedClampsOutOfBoundsValues() {
    let outOfBounds = CGRect(x: -0.1, y: 0.95, width: 1.4, height: 0.2)

    let normalized = ScannerCoordinateMapper.visionRectToTopLeftNormalized(outOfBounds)

    XCTAssertEqual(normalized.left, 0.0, accuracy: 0.0001)
    XCTAssertEqual(normalized.top, 0.0, accuracy: 0.0001)
    XCTAssertLessThanOrEqual(normalized.left + normalized.width, 1.0001)
    XCTAssertLessThanOrEqual(normalized.top + normalized.height, 1.0001)
  }

  func testVisionQuadToTopLeftNormalizedFlipsYAxisForAllCorners() {
    let quad = ScannerCoordinateMapper.visionQuadToTopLeftNormalized(
      topLeft: CGPoint(x: 0.1, y: 0.9),
      topRight: CGPoint(x: 0.9, y: 0.9),
      bottomRight: CGPoint(x: 0.85, y: 0.1),
      bottomLeft: CGPoint(x: 0.15, y: 0.1)
    )

    XCTAssertEqual(quad.topLeft.x, 0.1, accuracy: 0.0001)
    XCTAssertEqual(quad.topLeft.y, 0.1, accuracy: 0.0001)
    XCTAssertEqual(quad.bottomRight.x, 0.85, accuracy: 0.0001)
    XCTAssertEqual(quad.bottomRight.y, 0.9, accuracy: 0.0001)
  }

  func testPerspectiveCorrectorProducesCompressedJpegWithinBudget() {
    let synthetic = CIImage(color: .white).cropped(to: CGRect(x: 0, y: 0, width: 1200, height: 1800))
    let corners = VisionDocumentCorners(
      topLeft: CGPoint(x: 0.1, y: 0.9),
      topRight: CGPoint(x: 0.9, y: 0.92),
      bottomRight: CGPoint(x: 0.92, y: 0.08),
      bottomLeft: CGPoint(x: 0.08, y: 0.1)
    )
    let corrector = DocumentPerspectiveCorrector(
      ciContext: CIContext(options: [.useSoftwareRenderer: true])
    )

    let jpegData = corrector.correctAndCompress(
      image: synthetic,
      corners: corners,
      maxBytes: 300_000
    )

    XCTAssertNotNil(jpegData)
    if let data = jpegData {
      XCTAssertGreaterThan(data.count, 0)
      XCTAssertLessThanOrEqual(data.count, 300_000)
      // Verify JPEG magic header FF D8
      XCTAssertEqual(data[0], 0xFF)
      XCTAssertEqual(data[1], 0xD8)
    }
  }
}
