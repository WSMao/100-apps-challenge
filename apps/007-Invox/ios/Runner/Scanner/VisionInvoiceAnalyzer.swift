import CoreImage
import Flutter
import Foundation
import Vision

/// Single-frame recognition result produced by Apple Vision on-device.
struct VisionFrameResult {
  let qrPayloads: [String]
  let qrRawBytes: [Data]
  let ocrBlocks: [[String: Any]]
  let documentCorners: VisionDocumentCorners?
  let normalizedQuad: NormalizedQuad?

  func toEventPayload() -> [String: Any] {
    var payload: [String: Any] = [
      "qrPayloads": qrPayloads,
      "qrRawBytes": qrRawBytes.map { FlutterStandardTypedData(bytes: $0) },
      "ocrBlocks": ocrBlocks,
    ]
    if let quad = normalizedQuad {
      payload["documentQuad"] = quad.toDictionary()
    }
    return payload
  }
}

/// Runs `VNDetectDocumentSegmentationRequest`, `VNDetectBarcodesRequest` (QR),
/// and `VNRecognizeTextRequest` (zh-Hant OCR with top-left normalized bounding
/// boxes) in a single Apple Vision pass.
final class VisionInvoiceAnalyzer {
  /// Runs high-accuracy QR barcode detection and `zh-Hant` OCR on an already
  /// upright, perspective-corrected static `CGImage` from `VNDocumentCameraViewController`.
  func analyze(cgImage: CGImage) -> VisionFrameResult {
    let barcodeRequest = VNDetectBarcodesRequest()
    barcodeRequest.symbologies = [.qr]

    let textRequest = VNRecognizeTextRequest()
    textRequest.recognitionLanguages = ["zh-Hant", "en-US"]
    textRequest.recognitionLevel = .accurate
    textRequest.usesLanguageCorrection = true

    let handler = VNImageRequestHandler(
      cgImage: cgImage,
      orientation: .up,
      options: [:]
    )

    do {
      try handler.perform([barcodeRequest, textRequest])
    } catch {
      return VisionFrameResult(
        qrPayloads: [],
        qrRawBytes: [],
        ocrBlocks: [],
        documentCorners: nil,
        normalizedQuad: nil
      )
    }

    var qrPayloads: [String] = []
    var qrRawBytes: [Data] = []
    if let barcodeResults = barcodeRequest.results {
      for obs in barcodeResults {
        if let text = obs.payloadStringValue, !text.isEmpty {
          qrPayloads.append(text)
          if let data = text.data(using: .utf8) {
            qrRawBytes.append(data)
          }
        }
      }
    }

    var ocrBlocks: [[String: Any]] = []
    if let textResults = textRequest.results {
      for obs in textResults {
        guard let candidate = obs.topCandidates(1).first,
              !candidate.string.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
          continue
        }
        let rect = ScannerCoordinateMapper.visionRectToTopLeftNormalized(obs.boundingBox)
        ocrBlocks.append([
          "text": candidate.string,
          "confidence": Double(candidate.confidence),
          "left": rect.left,
          "top": rect.top,
          "width": rect.width,
          "height": rect.height,
        ])
      }
    }

    return VisionFrameResult(
      qrPayloads: qrPayloads,
      qrRawBytes: qrRawBytes,
      ocrBlocks: ocrBlocks,
      documentCorners: nil,
      normalizedQuad: nil
    )
  }

  func analyze(pixelBuffer: CVPixelBuffer, orientation: CGImagePropertyOrientation = .right) -> VisionFrameResult {
    let documentRequest = VNDetectDocumentSegmentationRequest()

    let barcodeRequest = VNDetectBarcodesRequest()
    barcodeRequest.symbologies = [.qr]

    let textRequest = VNRecognizeTextRequest()
    textRequest.recognitionLanguages = ["zh-Hant", "en-US"]
    textRequest.recognitionLevel = .accurate
    textRequest.usesLanguageCorrection = true

    let handler = VNImageRequestHandler(
      cvPixelBuffer: pixelBuffer,
      orientation: orientation,
      options: [:]
    )

    do {
      try handler.perform([documentRequest, barcodeRequest, textRequest])
    } catch {
      return VisionFrameResult(
        qrPayloads: [],
        qrRawBytes: [],
        ocrBlocks: [],
        documentCorners: nil,
        normalizedQuad: nil
      )
    }

    var qrPayloads: [String] = []
    var qrRawBytes: [Data] = []
    if let barcodeResults = barcodeRequest.results {
      for obs in barcodeResults {
        if let text = obs.payloadStringValue, !text.isEmpty {
          qrPayloads.append(text)
          if let data = text.data(using: .utf8) {
            qrRawBytes.append(data)
          }
        }
      }
    }

    var ocrBlocks: [[String: Any]] = []
    if let textResults = textRequest.results {
      for obs in textResults {
        guard let candidate = obs.topCandidates(1).first,
              !candidate.string.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
          continue
        }
        let rect = ScannerCoordinateMapper.visionRectToTopLeftNormalized(obs.boundingBox)
        ocrBlocks.append([
          "text": candidate.string,
          "confidence": Double(candidate.confidence),
          "left": rect.left,
          "top": rect.top,
          "width": rect.width,
          "height": rect.height,
        ])
      }
    }

    var documentCorners: VisionDocumentCorners?
    var normalizedQuad: NormalizedQuad?
    if let docObs = documentRequest.results?.first {
      documentCorners = VisionDocumentCorners(
        topLeft: docObs.topLeft,
        topRight: docObs.topRight,
        bottomRight: docObs.bottomRight,
        bottomLeft: docObs.bottomLeft
      )
      normalizedQuad = ScannerCoordinateMapper.visionQuadToTopLeftNormalized(
        topLeft: docObs.topLeft,
        topRight: docObs.topRight,
        bottomRight: docObs.bottomRight,
        bottomLeft: docObs.bottomLeft
      )
    }

    return VisionFrameResult(
      qrPayloads: qrPayloads,
      qrRawBytes: qrRawBytes,
      ocrBlocks: ocrBlocks,
      documentCorners: documentCorners,
      normalizedQuad: normalizedQuad
    )
  }
}
