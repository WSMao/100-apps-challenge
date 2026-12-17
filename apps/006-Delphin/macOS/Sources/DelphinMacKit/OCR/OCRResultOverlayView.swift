import CoreGraphics
import SwiftUI

/// Interactive OCR overlay aligned directly over the captured screen region.
/// Matches Screen 4 of `delphin-ui-concepts.html`:
/// - Top floating dark translucent HUD (`已辨識 N 個英文單字 · 點擊任意單字直接查詞`, `📋 複製全文`, `Esc 關閉`)
/// - Dashed sky-blue selection region border with interactive highlighted clickable word boxes.
public struct OCRResultOverlayView: View {
    public static let toolbarHeight: CGFloat = 38

    private let result: OCRRecognitionResult
    private let hitTester: OCRWordHitTester
    private let onWordClicked: @MainActor (OCRWordHit) -> Void
    private let onCopyAll: @MainActor () -> Void
    private let onDismiss: @MainActor () -> Void

    @State private var hoveredWordID: UUID?
    @State private var selectedWordID: UUID?
    @State private var copiedFeedback: Bool = false

    private let skyHighlight = Color(delphinHex: "#38BDF8")
    private let emeraldDot = Color(delphinHex: "#34D399")

    public init(
        result: OCRRecognitionResult,
        hitTester: OCRWordHitTester = OCRWordHitTester(),
        onWordClicked: @escaping @MainActor (OCRWordHit) -> Void,
        onCopyAll: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        self.result = result
        self.hitTester = hitTester
        self.onWordClicked = onWordClicked
        self.onCopyAll = onCopyAll
        self.onDismiss = onDismiss
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            toolbar

            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(Color.black.opacity(0.28))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .stroke(
                                skyHighlight.opacity(0.9),
                                style: StrokeStyle(lineWidth: 2, dash: [7, 5])
                            )
                    )

                if result.allWords.isEmpty {
                    Text("未偵測到英文文字")
                        .font(.callout.weight(.medium))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .background(Color.black.opacity(0.72), in: Capsule())
                        .overlay(Capsule().strokeBorder(Color.white.opacity(0.18), lineWidth: 1))
                        .frame(
                            width: result.regionRect.width,
                            height: result.regionRect.height
                        )
                } else {
                    ForEach(result.allWords) { word in
                        let localRect = hitTester.overlayLocalRect(
                            forNormalizedBox: word.normalizedBoundingBox,
                            in: result.regionRect.size
                        )
                        let isHovered = hoveredWordID == word.id
                        let isSelected = selectedWordID == word.id

                        Button {
                            selectedWordID = word.id
                            if let hit = hitTester.makeHit(for: word, in: result) {
                                onWordClicked(hit)
                            }
                        } label: {
                            RoundedRectangle(cornerRadius: 4, style: .continuous)
                                .fill(
                                    isSelected
                                        ? skyHighlight.opacity(0.45)
                                        : (isHovered ? skyHighlight.opacity(0.35) : skyHighlight.opacity(0.16))
                                )
                                .overlay(
                                    RoundedRectangle(cornerRadius: 4, style: .continuous)
                                        .strokeBorder(
                                            isSelected || isHovered
                                                ? skyHighlight
                                                : skyHighlight.opacity(0.55),
                                            lineWidth: isSelected || isHovered ? 1.5 : 1
                                        )
                                )
                                .frame(
                                    width: max(localRect.width, 12),
                                    height: max(localRect.height, 12)
                                )
                        }
                        .buttonStyle(.plain)
                        .help("點擊查詢「\(hitTester.cleanWordForLookup(word.text))」")
                        .onHover { hovering in
                            hoveredWordID = hovering ? word.id : (hoveredWordID == word.id ? nil : hoveredWordID)
                        }
                        .position(x: localRect.midX, y: localRect.midY)
                    }
                }
            }
            .frame(width: result.regionRect.width, height: result.regionRect.height)
        }
        .onExitCommand {
            onDismiss()
        }
    }

    private var toolbar: some View {
        HStack(spacing: 8) {
            HStack(spacing: 7) {
                Circle()
                    .fill(emeraldDot)
                    .frame(width: 7, height: 7)

                Text("已辨識 \(result.allWords.count) 個英文單字 · 點擊任意單字直接查詞")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.white)
                    .lineLimit(1)

                Text("\(Int(result.elapsedMilliseconds.rounded()))ms")
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(Color.white.opacity(0.72))
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(Color.black.opacity(0.68), in: Capsule())
            .overlay(Capsule().strokeBorder(Color.white.opacity(0.16), lineWidth: 1))

            Spacer(minLength: 4)

            Button {
                onCopyAll()
                copiedFeedback = true
            } label: {
                Text(copiedFeedback ? "✓ 已複製" : "📋 複製全文")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(Color.white.opacity(0.18), in: Capsule())
                    .overlay(Capsule().strokeBorder(Color.white.opacity(0.24), lineWidth: 1))
            }
            .buttonStyle(.plain)
            .disabled(result.fullText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            .opacity(result.fullText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? 0.5 : 1)

            Button {
                onDismiss()
            } label: {
                Text("Esc 關閉")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(Color.white.opacity(0.9))
                    .padding(.horizontal, 11)
                    .padding(.vertical, 6)
                    .background(Color.black.opacity(0.58), in: Capsule())
                    .overlay(Capsule().strokeBorder(Color.white.opacity(0.16), lineWidth: 1))
            }
            .buttonStyle(.plain)
            .help("關閉 OCR 覆蓋層 (Esc)")
        }
        .frame(height: Self.toolbarHeight)
        .frame(minWidth: max(result.regionRect.width, 320))
    }
}
