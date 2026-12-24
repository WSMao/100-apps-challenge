import CoreImage
import UIKit

/// Quadrilateral corners in Vision's normalized bottom-left `[0, 1]` space
/// (directly compatible with `CIImage` pixel coordinates when scaled by extent).
struct VisionDocumentCorners {
  let topLeft: CGPoint
  let topRight: CGPoint
  let bottomRight: CGPoint
  let bottomLeft: CGPoint
}

/// Applies `CIPerspectiveCorrection` to a captured camera frame and encodes a
/// flattened, compressed JPEG targeting ~150–300 KB (ADR-0005).
final class DocumentPerspectiveCorrector {
  private lazy var ciContext: CIContext = CIContext(options: [.useSoftwareRenderer: false])

  init() {}

  init(ciContext: CIContext) {
    self.ciContext = ciContext
  }

  /// Downscales an already-flattened `UIImage` (from `VNDocumentCameraViewController`)
  /// and compresses it to JPEG within `maxBytes` (default 300 KB).
  func normalizeAndCompress(
    uiImage: UIImage,
    maxDimension: CGFloat = 1800,
    maxBytes: Int = 320_000,
    initialQuality: CGFloat = 0.85,
    minQuality: CGFloat = 0.45
  ) -> (cgImage: CGImage, jpegData: Data, width: Double, height: Double)? {
    let upright = renderUpright(uiImage, maxDimension: maxDimension)
    guard let cgImage = upright.cgImage,
          let data = compressJpeg(
            upright,
            maxBytes: maxBytes,
            initialQuality: initialQuality,
            minQuality: minQuality
          ) else {
      return nil
    }
    return (
      cgImage: cgImage,
      jpegData: data,
      width: Double(cgImage.width),
      height: Double(cgImage.height)
    )
  }

  private func renderUpright(_ image: UIImage, maxDimension: CGFloat) -> UIImage {
    let size = image.size
    let longest = max(size.width, size.height)
    let scale = (longest > maxDimension && longest > 0) ? (maxDimension / longest) : 1.0
    let targetSize = CGSize(
      width: max(1, (size.width * scale).rounded()),
      height: max(1, (size.height * scale).rounded())
    )
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = true
    let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
    return renderer.image { _ in
      image.draw(in: CGRect(origin: .zero, size: targetSize))
    }
  }

  /// Corrects perspective using `CIPerspectiveCorrection` when document corners
  /// are available, downscales long edge to `maxDimension`, and compresses JPEG
  /// to stay within `maxBytes` (default 300 KB).
  func correctAndCompress(
    image: CIImage,
    corners: VisionDocumentCorners?,
    maxDimension: CGFloat = 1600,
    maxBytes: Int = 300_000,
    initialQuality: CGFloat = 0.82,
    minQuality: CGFloat = 0.45
  ) -> Data? {
    let workingImage: CIImage
    if let corners = corners,
       let corrected = applyPerspectiveCorrection(to: image, corners: corners) {
      workingImage = corrected
    } else {
      workingImage = image
    }

    let scaledImage = downscaleIfNeeded(workingImage, maxDimension: maxDimension)
    guard let cgImage = ciContext.createCGImage(scaledImage, from: scaledImage.extent) else {
      return nil
    }
    let uiImage = UIImage(cgImage: cgImage)
    return compressJpeg(
      uiImage,
      maxBytes: maxBytes,
      initialQuality: initialQuality,
      minQuality: minQuality
    )
  }

  func applyPerspectiveCorrection(
    to image: CIImage,
    corners: VisionDocumentCorners
  ) -> CIImage? {
    guard let filter = CIFilter(name: "CIPerspectiveCorrection") else {
      return nil
    }
    let extent = image.extent
    let toPixel: (CGPoint) -> CIVector = { pt in
      CIVector(
        x: extent.origin.x + pt.x * extent.width,
        y: extent.origin.y + pt.y * extent.height
      )
    }

    filter.setValue(image, forKey: kCIInputImageKey)
    filter.setValue(toPixel(corners.topLeft), forKey: "inputTopLeft")
    filter.setValue(toPixel(corners.topRight), forKey: "inputTopRight")
    filter.setValue(toPixel(corners.bottomRight), forKey: "inputBottomRight")
    filter.setValue(toPixel(corners.bottomLeft), forKey: "inputBottomLeft")

    guard let output = filter.outputImage, !output.extent.isEmpty else {
      return nil
    }
    return output
  }

  private func downscaleIfNeeded(_ image: CIImage, maxDimension: CGFloat) -> CIImage {
    let longestEdge = max(image.extent.width, image.extent.height)
    guard longestEdge > maxDimension, longestEdge > 0 else {
      return image
    }
    let scale = maxDimension / longestEdge
    guard let filter = CIFilter(name: "CILanczosScaleTransform") else {
      return image.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    }
    filter.setValue(image, forKey: kCIInputImageKey)
    filter.setValue(scale, forKey: kCIInputScaleKey)
    filter.setValue(1.0, forKey: kCIInputAspectRatioKey)
    return filter.outputImage ?? image
  }

  private func compressJpeg(
    _ image: UIImage,
    maxBytes: Int,
    initialQuality: CGFloat,
    minQuality: CGFloat
  ) -> Data? {
    var quality = initialQuality
    var data = image.jpegData(compressionQuality: quality)

    while let current = data, current.count > maxBytes, quality > minQuality {
      quality = max(minQuality, quality - 0.1)
      data = image.jpegData(compressionQuality: quality)
    }
    return data
  }
}
