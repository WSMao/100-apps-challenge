import Cocoa
import FlutterMacOS
import ImageIO
import UniformTypeIdentifiers
import Vision

class MainFlutterWindow: NSWindow {
  override func awakeFromNib() {
    let flutterViewController = FlutterViewController()
    let windowFrame = self.frame
    self.contentViewController = flutterViewController
    self.setFrame(windowFrame, display: true)

    RegisterGeneratedPlugins(registry: flutterViewController)
    registerDesktopOcrChannel(controller: flutterViewController)
    registerDesktopShareChannel(controller: flutterViewController)

    super.awakeFromNib()
  }

  private func registerDesktopShareChannel(controller: FlutterViewController) {
    let channel = FlutterMethodChannel(
      name: "invox/desktop_share",
      binaryMessenger: controller.engine.binaryMessenger
    )
    channel.setMethodCallHandler { [weak self] call, result in
      guard call.method == "savePdf" else {
        result(FlutterMethodNotImplemented)
        return
      }
      let args = call.arguments as? [String: Any]
      let fileName = (args?["fileName"] as? String) ?? "Invox.pdf"
      guard let pdfData = (args?["bytes"] as? FlutterStandardTypedData)?.data else {
        result(FlutterError(code: "INVALID_ARGS", message: "Missing PDF bytes", details: nil))
        return
      }
      DispatchQueue.main.async {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = fileName
        panel.canCreateDirectories = true
        if #available(macOS 11.0, *) {
          panel.allowedContentTypes = [.pdf]
        } else {
          panel.allowedFileTypes = ["pdf"]
        }

        let handleResponse: (NSApplication.ModalResponse) -> Void = { response in
          guard response == .OK, let url = panel.url else {
            result(nil)
            return
          }
          do {
            try pdfData.write(to: url, options: .atomic)
            NSWorkspace.shared.activateFileViewerSelecting([url])
            result(url.path)
          } catch {
            result(FlutterError(
              code: "WRITE_FAILED",
              message: error.localizedDescription,
              details: nil
            ))
          }
        }

        if let window = self {
          panel.beginSheetModal(for: window, completionHandler: handleResponse)
        } else {
          handleResponse(panel.runModal())
        }
      }
    }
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
      let quarterTurns = (args?["quarterTurns"] as? Int) ?? 0

      Self.recognizeTextInBackground(
        imagePath: imagePath,
        imageBytes: imageBytes,
        quarterTurns: quarterTurns
      ) { blocks in
        DispatchQueue.main.async {
          result(blocks)
        }
      }
    }
  }

  /// Combines the image's EXIF orientation with additional clockwise 90°
  /// [quarterTurns] from Flutter's `RotatedBox` so Vision always analyzes the
  /// photo in the exact upright orientation the user sees on screen.
  nonisolated private static func resolveOrientation(
    base: CGImagePropertyOrientation,
    quarterTurns: Int
  ) -> CGImagePropertyOrientation {
    let turns = ((quarterTurns % 4) + 4) % 4
    if turns == 0 { return base }
    let cwCycle: [CGImagePropertyOrientation] = [.up, .right, .down, .left]
    let cwMirrored: [CGImagePropertyOrientation] = [
      .upMirrored, .rightMirrored, .downMirrored, .leftMirrored,
    ]
    if let idx = cwCycle.firstIndex(of: base) {
      return cwCycle[(idx + turns) % 4]
    }
    if let idx = cwMirrored.firstIndex(of: base) {
      return cwMirrored[(idx + turns) % 4]
    }
    return cwCycle[turns]
  }

  nonisolated private static func readExifOrientation(
    imagePath: String?,
    imageBytes: Data?
  ) -> CGImagePropertyOrientation {
    let source: CGImageSource?
    if let data = imageBytes, !data.isEmpty {
      source = CGImageSourceCreateWithData(data as CFData, nil)
    } else if let path = imagePath, !path.isEmpty {
      source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil)
    } else {
      source = nil
    }
    guard
      let src = source,
      let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
      let raw = props[kCGImagePropertyOrientation] as? UInt32,
      let parsed = CGImagePropertyOrientation(rawValue: raw)
    else {
      return .up
    }
    return parsed
  }

  nonisolated private static func recognizeTextInBackground(
    imagePath: String?,
    imageBytes: Data?,
    quarterTurns: Int,
    completion: @escaping ([[String: Any]]) -> Void
  ) {
    DispatchQueue.global(qos: .userInitiated).async {
      // Drain Vision / CoreML / CGImageSource autoreleased pixel buffers
      // immediately after each OCR pass so background threads never retain
      // hundreds of megabytes of intermediate textures.
      let blocks: [[String: Any]] = autoreleasepool {
        let baseOrientation = readExifOrientation(imagePath: imagePath, imageBytes: imageBytes)
        let orientation = resolveOrientation(base: baseOrientation, quarterTurns: quarterTurns)

        let handler: VNImageRequestHandler
        if let data = imageBytes, !data.isEmpty {
          handler = VNImageRequestHandler(data: data, orientation: orientation, options: [:])
        } else if let path = imagePath, !path.isEmpty {
          handler = VNImageRequestHandler(
            url: URL(fileURLWithPath: path),
            orientation: orientation,
            options: [:]
          )
        } else {
          return []
        }

        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        request.recognitionLanguages = ["zh-Hant", "en-US"]
        request.customWords = [
          "統一發票", "電子發票證明聯", "三聯式", "二聯式", "收銀機",
          "中華民國", "民國", "買受人", "買方", "賣方", "營業人",
          "統一編號", "統編", "統一發票專用章", "字軌", "發票號碼",
          "銷售額合計", "應稅銷售額", "未稅金額", "營業稅", "稅額",
          "總計新臺幣", "總計新台幣", "總計", "合計",
          "零", "壹", "貳", "參", "肆", "伍", "陸", "柒", "捌", "玖",
          "拾", "佰", "仟", "萬", "億", "元整",
        ]

        do {
          try handler.perform([request])
        } catch {
          return []
        }

        let observations = request.results ?? []
        var resultBlocks: [[String: Any]] = []
        resultBlocks.reserveCapacity(observations.count)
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

          resultBlocks.append([
            "text": text,
            "left": Double(left),
            "top": Double(top),
            "width": Double(width),
            "height": Double(height),
            "charEdges": charEdges,
          ])
        }

        // Sort in reading order (top-to-bottom, then left-to-right within same line)
        resultBlocks.sort { a, b in
          let topA = a["top"] as? Double ?? 0.0
          let topB = b["top"] as? Double ?? 0.0
          if abs(topA - topB) > 0.015 {
            return topA < topB
          }
          let leftA = a["left"] as? Double ?? 0.0
          let leftB = b["left"] as? Double ?? 0.0
          return leftA < leftB
        }

        return resultBlocks
      }

      completion(blocks)
    }
  }
}
