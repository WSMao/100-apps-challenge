import CoreGraphics
import SwiftUI

/// Interactive OCR overlay aligned directly over the captured screen region.
/// Highlights every recognized English word at its Vision bounding coordinates so users can click any word
/// to open the floating lookup card, copy the entire paragraph in one click, or dismiss with `Esc`.
public struct OCRResultOverlayView: View {
    public static let toolbarHeight: CGFloat = 36

    private let result: OCRRecognitionResult
    private let hitTester: OCRWordHitTester
    private let onWordClicked: @MainActor (OCRWordHit) -> Void
    private let onCopyAll: @MainActor () -> Void
    private let onDismiss: @MainActor () -> Void

    @State private var hoveredWordID: UUID?
    @State private var selectedWordID: UUID?
    @State private var copiedFeedback: Bool = false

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
        VStack(alignment: .leading, spacing: 6) {
            toolbar

            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 6, style: .continuous)
                    .fill(.black.opacity(0.14))
                    .overlay(
                        RoundedRectangle(cornerRadius: 6, style: .continuous)
                            .strokeBorder(Color.accentColor.opacity(0.85), lineWidth: 1.5)
                    )

                if result.allWords.isEmpty {
                    Text("未偵測到英文文字")
                        .font(.callout)
                        .foregroundStyle(.white)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(.black.opacity(0.7), in: Capsule())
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
                            RoundedRectangle(cornerRadius: 3, style: .continuous)
                                .fill(
                                    isSelected
                                        ? Color.accentColor.opacity(0.35)
                                        : (isHovered ? Color.yellow.opacity(0.32) : Color.accentColor.opacity(0.14))
                                )
                                .overlay(
                                    RoundedRectangle(cornerRadius: 3, style: .continuous)
                                        .strokeBorder(
                                            isSelected || isHovered
                                                ? Color.accentColor
                                                : Color.accentColor.opacity(0.45),
                                            lineWidth: isSelected || isHovered ? 1.5 : 0.75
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
            Image(systemName: "text.viewfinder")
                .foregroundStyle(Color.accentColor)

            Text("\(result.allWords.count) 字")
                .font(.caption.weight(.medium))

            Text("\(Int(result.elapsedMilliseconds.rounded())) ms")
                .font(.caption2.monospacedDigit())
                .foregroundStyle(.secondary)

            Spacer(minLength: 4)

            Button {
                onCopyAll()
                copiedFeedback = true
            } label: {
                Label(copiedFeedback ? "已複製" : "複製全文", systemImage: copiedFeedback ? "checkmark" : "doc.on.doc")
                    .font(.caption.weight(.medium))
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.mini)
            .disabled(result.fullText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

            Button {
                onDismiss()
            } label: {
                Image(systemName: "xmark")
                    .font(.caption.weight(.semibold))
            }
            .buttonStyle(.bordered)
            .controlSize(.mini)
            .help("關閉 OCR 覆蓋層 (Esc)")
        }
        .padding(.horizontal, 10)
        .frame(height: Self.toolbarHeight)
        .frame(minWidth: max(result.regionRect.width, 220))
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .strokeBorder(.white.opacity(0.22), lineWidth: 1)
        )
        .shadow(radius: 6, y: 2)
    }
}
