import AppKit
import CoreGraphics
import Foundation
import Testing
@testable import DelphinMacKit

@Suite("AppleVisionOCRRecognizer & ScreenCaptureCoordinateConverter", .serialized)
struct AppleVisionOCRRecognizerTests {

    private func renderSyntheticEnglishImage(
        text: String,
        size: CGSize = CGSize(width: 640, height: 160)
    ) throws -> CGImage {
        let width = Int(size.width)
        let height = Int(size.height)
        guard let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(
                data: nil,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: width * 4,
                space: colorSpace,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              ) else {
            throw ScreenCaptureError.captureFailed("Unable to create graphics context")
        }

        // Fill crisp white background
        context.setFillColor(NSColor.white.cgColor)
        context.fill(CGRect(origin: .zero, size: size))

        // Draw crisp black English text using NSGraphicsContext
        let graphicsContext = NSGraphicsContext(cgContext: context, flipped: false)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = graphicsContext

        let attributes: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 42, weight: .medium),
            .foregroundColor: NSColor.black
        ]
        let attributed = NSAttributedString(string: text, attributes: attributes)
        attributed.draw(in: CGRect(x: 24, y: 40, width: size.width - 48, height: size.height - 60))

        NSGraphicsContext.restoreGraphicsState()

        guard let image = context.makeImage() else {
            throw ScreenCaptureError.captureFailed("Unable to render synthetic text image")
        }
        return image
    }

    @Test("Recognizes English text on-device with word-level screen bounding boxes under 500ms")
    func recognizesSyntheticEnglishImageLocally() async throws {
        let image = try renderSyntheticEnglishImage(text: "Dolphins navigate oceans")
        let regionRect = CGRect(x: 200, y: 300, width: 640, height: 160)

        let recognizer = AppleVisionOCRRecognizer()
        let result = try await recognizer.recognize(image: image, regionRect: regionRect)

        #expect(result.regionRect == regionRect)
        #expect(!result.blocks.isEmpty)

        let recognizedLower = result.fullText.lowercased()
        #expect(recognizedLower.contains("dolphins"))
        #expect(recognizedLower.contains("navigate"))
        #expect(recognizedLower.contains("oceans"))

        let words = result.allWords
        #expect(words.count >= 3)
        for word in words {
            #expect(word.screenBoundingBox.width > 0)
            #expect(word.screenBoundingBox.height > 0)
            #expect(word.screenBoundingBox.minX >= regionRect.minX - 2)
            #expect(word.screenBoundingBox.maxX <= regionRect.maxX + 2)
            #expect(word.screenBoundingBox.minY >= regionRect.minY - 2)
            #expect(word.screenBoundingBox.maxY <= regionRect.maxY + 2)
        }

        // Verify local performance budget (< 500ms after Vision warm-up; allow generous first-run or measure warm run)
        let warmResult = try await recognizer.recognize(image: image, regionRect: regionRect)
        #expect(warmResult.elapsedMilliseconds < 500.0)
    }

    @Test("Converts AppKit bottom-left screen rects to Quartz top-left capture rects across multi-monitor layouts")
    func convertsAppKitRectToQuartzDisplayRect() {
        // Primary display: 1920x1080 (AppKit frame: 0, 0, 1920, 1080)
        // Secondary display on the left: 1440x900 (AppKit frame: -1440, 180, 1440, 900)
        let primaryHeight: CGFloat = 1080

        let primaryRegion = CGRect(x: 100, y: 200, width: 400, height: 150)
        let quartzPrimary = ScreenCaptureCoordinateConverter.quartzRect(
            fromAppKitRect: primaryRegion,
            primaryDisplayHeight: primaryHeight
        )
        // Quartz Y = primaryHeight - (origin.y + height) = 1080 - 350 = 730
        #expect(quartzPrimary == CGRect(x: 100, y: 730, width: 400, height: 150))

        let leftMonitorRegion = CGRect(x: -1000, y: 300, width: 300, height: 100)
        let quartzLeft = ScreenCaptureCoordinateConverter.quartzRect(
            fromAppKitRect: leftMonitorRegion,
            primaryDisplayHeight: primaryHeight
        )
        // Quartz X stays -1000, Quartz Y = 1080 - (300 + 100) = 680
        #expect(quartzLeft == CGRect(x: -1000, y: 680, width: 300, height: 100))
    }

    @Test("Extracts only genuine English words from mixed Chinese and English text without splitting CJK into garbage")
    func extractsOnlyEnglishWordsFromMixedChineseEnglishImage() async throws {
        let image = try renderSyntheticEnglishImage(text: "設定 Config 檔案")
        let regionRect = CGRect(x: 100, y: 200, width: 640, height: 160)

        let recognizer = AppleVisionOCRRecognizer()
        let result = try await recognizer.recognize(image: image, regionRect: regionRect)

        let words = result.allWords.map(\.text)
        #expect(words == ["Config"])
    }
}
