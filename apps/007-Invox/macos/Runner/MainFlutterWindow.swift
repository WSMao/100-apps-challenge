import Cocoa
import FlutterMacOS
import Vision

class MainFlutterWindow: NSWindow {
  override func awakeFromNib() {
    let flutterViewController = FlutterViewController()
    let windowFrame = self.frame
    self.contentViewController = flutterViewController
    self.setFrame(windowFrame, display: true)

    RegisterGeneratedPlugins(registry: flutterViewController)
    registerDesktopOcrChannel(controller: flutterViewController)

    super.awakeFromNib()
  }

  private func registerDesktopOcrChannel(controller: FlutterViewController) {
    let channel = FlutterMethodChannel(
      name: "invox/desktop_ocr",
      binaryMessenger: controller.engine.binaryMessenger
    )
    channel.setMethodCallHandler { call, result in
      guard call.method == "recognizeText" else {
        result(FlutterMethodNotImplemented)
        return
      }
      let args = call.arguments as? [String: Any]
      let imagePath = args?["imagePath"] as? String
      let imageBytes = (args?["imageBytes"] as? FlutterStandardTypedData)?.data

      Self.recognizeTextInBackground(imagePath: imagePath, imageBytes: imageBytes) { blocks in
        DispatchQueue.main.async {
          result(blocks)
        }
      }
    }
  }

  nonisolated private static func recognizeTextInBackground(
    imagePath: String?,
    imageBytes: Data?,
    completion: @escaping ([[String: Any]]) -> Void
  ) {
    DispatchQueue.global(qos: .userInitiated).async {
      let handler: VNImageRequestHandler
      if let data = imageBytes, !data.isEmpty {
        handler = VNImageRequestHandler(data: data, options: [:])
      } else if let path = imagePath, !path.isEmpty {
        handler = VNImageRequestHandler(url: URL(fileURLWithPath: path), options: [:])
      } else {
        completion([])
        return
      }

      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.usesLanguageCorrection = true
      request.recognitionLanguages = ["zh-Hant", "zh-Hans", "en-US"]

      do {
        try handler.perform([request])
      } catch {
        completion([])
        return
      }

      let observations = request.results ?? []
      var blocks: [[String: Any]] = []
      blocks.reserveCapacity(observations.count)
      for obs in observations {
        guard let candidate = obs.topCandidates(1).first else { continue }
        let rawString = candidate.string
        let text = rawString.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { continue }
        let box = obs.boundingBox
        let top = max(0.0, min(1.0, 1.0 - box.maxY))
        let left = max(0.0, min(1.0, box.minX))
        let width = max(0.0, min(1.0 - left, box.width))
        let height = max(0.0, min(1.0 - top, box.height))

        // Extract exact per-character X edges via Vision boundingBox(for:)
        var charEdges: [Double] = []
        if let trimmedRange = rawString.range(of: text) {
          let utf16Count = text.utf16.count
          charEdges.reserveCapacity(utf16Count + 1)
          var cursor = trimmedRange.lowerBound
          var prevRight = Double(left)
          charEdges.append(Double(left))
          while cursor < trimmedRange.upperBound {
            let next = rawString.index(after: cursor)
            let unitCount = rawString[cursor..<next].utf16.count
            var charRight = prevRight
            if let charBox = try? candidate.boundingBox(for: cursor..<next)?.boundingBox {
              charRight = max(prevRight, min(1.0, Double(charBox.maxX)))
            }
            for u in 1...max(1, unitCount) {
              let frac = Double(u) / Double(max(1, unitCount))
              charEdges.append(prevRight + (charRight - prevRight) * frac)
            }
            prevRight = charRight
            cursor = next
          }
          if charEdges.count != utf16Count + 1 {
            charEdges = []
          }
        }

        blocks.append([
          "text": text,
          "left": Double(left),
          "top": Double(top),
          "width": Double(width),
          "height": Double(height),
          "charEdges": charEdges,
        ])
      }

      // Sort in reading order (top-to-bottom, then left-to-right within same line)
      blocks.sort { a, b in
        let topA = a["top"] as? Double ?? 0.0
        let topB = b["top"] as? Double ?? 0.0
        if abs(topA - topB) > 0.015 {
          return topA < topB
        }
        let leftA = a["left"] as? Double ?? 0.0
        let leftB = b["left"] as? Double ?? 0.0
        return leftA < leftB
      }

      completion(blocks)
    }
  }
}
