import AppKit
import CoreGraphics
import SwiftUI

/// Modern themed floating OCR Text Reader Window styled with `DelphinThemePalette`
/// (Ocean Mist / Midnight Ray) and `DelphinAppIconMark`.
/// Displays recognized OCR text in a selectable `NSTextView` supporting:
/// - `Option` + Hover single-word lookup
/// - Highlight + `Option` multi-word sentence translation
/// - One-click 「翻譯整段」, 「📋 複製全文」, and `Esc` / `✕` dismiss
public struct OCRResultOverlayView: View {
    public static let toolbarHeight: CGFloat = 46

    @Environment(\.colorScheme) private var systemColorScheme

    private let result: OCRRecognitionResult
    private let settingsStore: DelphinSettingsStore?
    private let onTextLookup: @MainActor (_ query: String, _ contextSentence: String?, _ screenPoint: CGPoint) -> Void
    private let onTranslateAll: @MainActor (_ screenPoint: CGPoint) -> Void
    private let onCopyAll: @MainActor () -> Void
    private let onDismiss: @MainActor () -> Void

    @State private var copiedFeedback: Bool = false

    public init(
        result: OCRRecognitionResult,
        settingsStore: DelphinSettingsStore? = nil,
        onTextLookup: @escaping @MainActor (_ query: String, _ contextSentence: String?, _ screenPoint: CGPoint) -> Void,
        onTranslateAll: @escaping @MainActor (_ screenPoint: CGPoint) -> Void,
        onCopyAll: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        self.result = result
        self.settingsStore = settingsStore
        self.onTextLookup = onTextLookup
        self.onTranslateAll = onTranslateAll
        self.onCopyAll = onCopyAll
        self.onDismiss = onDismiss
    }

    private var themePreference: DelphinThemePreference {
        settingsStore?.themePreference ?? .system
    }

    private var palette: DelphinThemePalette {
        themePreference.resolvedPalette(for: systemColorScheme)
    }

    private var hasRecognizedText: Bool {
        !result.fullText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    public var body: some View {
        let p = palette
        VStack(alignment: .leading, spacing: 0) {
            headerBar(palette: p)

            Divider()
                .overlay(p.border)

            contentArea(palette: p)

            Divider()
                .overlay(p.border)

            hintFooter(palette: p)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(
            p.cardBackground,
            in: RoundedRectangle(cornerRadius: p.cornerRadius, style: .continuous)
        )
        .clipShape(RoundedRectangle(cornerRadius: p.cornerRadius, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: p.cornerRadius, style: .continuous)
                .strokeBorder(p.border, lineWidth: 1)
        )
        .shadow(color: p.cardShadowColor, radius: 20, x: 0, y: 12)
        .padding(12)
        .preferredColorScheme(themePreference.preferredColorScheme)
        .onExitCommand {
            onDismiss()
        }
    }

    private func headerBar(palette p: DelphinThemePalette) -> some View {
        HStack(spacing: 8) {
            DelphinAppIconMark(size: 22, isDark: p.isDark)

            Text("OCR 辨識結果")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(p.primaryText)
                .lineLimit(1)

            Text("\(result.allWords.count) 字 · \(Int(result.elapsedMilliseconds.rounded()))ms")
                .font(.caption2.weight(.medium).monospacedDigit())
                .foregroundStyle(p.badgeForeground)
                .padding(.horizontal, 8)
                .padding(.vertical, 3)
                .background(p.badgeBackground, in: Capsule())
                .lineLimit(1)

            Spacer(minLength: 6)

            Button {
                onTranslateAll(NSEvent.mouseLocation)
            } label: {
                HStack(spacing: 4) {
                    Image(systemName: "character.book.closed")
                        .font(.caption2.weight(.semibold))
                    Text("翻譯整段")
                        .font(.caption.weight(.semibold))
                }
                .foregroundStyle(p.accentForeground)
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(p.accent, in: Capsule())
            }
            .buttonStyle(.plain)
            .disabled(!hasRecognizedText)
            .opacity(hasRecognizedText ? 1 : 0.45)
            .help("將整段辨識文字翻譯為繁體中文")

            Button {
                onCopyAll()
                copiedFeedback = true
            } label: {
                Text(copiedFeedback ? "✓ 已複製" : "📋 複製全文")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(p.primaryText)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(p.elevatedBackground, in: Capsule())
                    .overlay(Capsule().strokeBorder(p.border, lineWidth: 1))
            }
            .buttonStyle(.plain)
            .disabled(!hasRecognizedText)
            .opacity(hasRecognizedText ? 1 : 0.45)
            .help("複製全部辨識文字")

            Button {
                onDismiss()
            } label: {
                Image(systemName: "xmark")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(p.secondaryText)
                    .frame(width: 24, height: 24)
                    .background(p.elevatedBackground, in: Circle())
                    .overlay(Circle().strokeBorder(p.border, lineWidth: 1))
            }
            .buttonStyle(.plain)
            .help("關閉 OCR 視窗 (Esc)")
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .frame(minHeight: Self.toolbarHeight)
    }

    @ViewBuilder
    private func contentArea(palette p: DelphinThemePalette) -> some View {
        if hasRecognizedText {
            SelectableOCRTextView(
                text: result.fullText,
                palette: p,
                onLookupRequested: onTextLookup
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(p.elevatedBackground.opacity(0.65))
        } else {
            VStack(spacing: 8) {
                Image(systemName: "text.viewfinder")
                    .font(.title2)
                    .foregroundStyle(p.subtleText)
                Text("未偵測到英文文字")
                    .font(.callout.weight(.medium))
                    .foregroundStyle(p.secondaryText)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(p.elevatedBackground.opacity(0.65))
        }
    }

    private func hintFooter(palette p: DelphinThemePalette) -> some View {
        HStack(spacing: 6) {
            Image(systemName: "sparkles")
                .font(.caption2)
                .foregroundStyle(p.accent)
            Text("⌥ Hover 單字查詞 · 反白句子 + ⌥ 整句翻譯 · Esc 關閉")
                .font(.caption2)
                .foregroundStyle(p.subtleText)
                .lineLimit(1)
            Spacer()
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .background(p.cardBackground)
    }
}
