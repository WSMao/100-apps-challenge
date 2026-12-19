import AppKit
import CoreGraphics
import DelphinCore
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
    private let sentenceTranslator: (any SentenceTranslating)?
    private let onTextLookup: @MainActor (_ query: String, _ contextSentence: String?, _ screenPoint: CGPoint) -> Void
    private let onTranslateAll: @MainActor (_ screenPoint: CGPoint) -> Void
    private let onCopyAll: @MainActor () -> Void
    private let onDismiss: @MainActor () -> Void

    @State private var copiedFeedback: Bool = false
    @State private var copiedTranslationFeedback: Bool = false
    @State private var translatedText: String?
    @State private var isTranslating: Bool = false
    @State private var translationFailed: Bool = false
    @State private var translationAttempt: Int = 0

    public init(
        result: OCRRecognitionResult,
        settingsStore: DelphinSettingsStore? = nil,
        sentenceTranslator: (any SentenceTranslating)? = FreeSentenceTranslationClient(),
        onTextLookup: @escaping @MainActor (_ query: String, _ contextSentence: String?, _ screenPoint: CGPoint) -> Void,
        onTranslateAll: @escaping @MainActor (_ screenPoint: CGPoint) -> Void,
        onCopyAll: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        self.result = result
        self.settingsStore = settingsStore
        self.sentenceTranslator = sentenceTranslator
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
        .task(id: "\(result.fullText)#\(translationAttempt)") {
            await loadTranslationIfNeeded()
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
            VStack(alignment: .leading, spacing: 0) {
                // Original recognized text (selectable, supports Option+Hover & Highlight+Option)
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text("原文")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(p.subtleText)
                        Spacer()
                    }
                    .padding(.horizontal, 14)
                    .padding(.top, 8)

                    SelectableOCRTextView(
                        text: result.fullText,
                        palette: p,
                        onLookupRequested: onTextLookup
                    )
                    .frame(maxWidth: .infinity, minHeight: 96, maxHeight: .infinity)
                }
                .background(p.elevatedBackground.opacity(0.65))

                Divider()
                    .overlay(p.border)

                // Bilingual Traditional Chinese translation pane
                bilingualTranslationPane(palette: p)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            VStack(spacing: 8) {
                Image(systemName: "text.viewfinder")
                    .font(.title2)
                    .foregroundStyle(p.subtleText)
                Text("未偵測到文字")
                    .font(.callout.weight(.medium))
                    .foregroundStyle(p.secondaryText)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(p.elevatedBackground.opacity(0.65))
        }
    }

    private func bilingualTranslationPane(palette p: DelphinThemePalette) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text("中文翻譯")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(p.accent)

                if isTranslating {
                    ProgressView()
                        .controlSize(.mini)
                    Text("翻譯中…")
                        .font(.caption2)
                        .foregroundStyle(p.subtleText)
                }

                Spacer()

                if let translated = translatedText, !translated.isEmpty {
                    Button {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(translated, forType: .string)
                        copiedTranslationFeedback = true
                    } label: {
                        Text(copiedTranslationFeedback ? "✓ 已複製譯文" : "複製譯文")
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(p.secondaryText)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 2)
                            .background(p.elevatedBackground, in: Capsule())
                            .overlay(Capsule().strokeBorder(p.border, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                } else if translationFailed {
                    Button {
                        translationAttempt += 1
                    } label: {
                        Text("重試翻譯")
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(p.accent)
                    }
                    .buttonStyle(.plain)
                }
            }

            ScrollView {
                if let translated = translatedText, !translated.isEmpty {
                    Text(translated)
                        .font(.system(size: 14))
                        .lineSpacing(5)
                        .foregroundStyle(p.primaryText)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .textSelection(.enabled)
                } else if isTranslating {
                    Text("正在取得繁體中文對照譯文…")
                        .font(.callout)
                        .foregroundStyle(p.subtleText)
                        .frame(maxWidth: .infinity, alignment: .leading)
                } else if translationFailed {
                    Text("暫時無法取得中文翻譯（離線或網路異常）")
                        .font(.callout)
                        .foregroundStyle(p.subtleText)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 72, maxHeight: 160)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(p.cardBackground)
    }

    private func loadTranslationIfNeeded() async {
        let trimmed = result.fullText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, let sentenceTranslator else { return }

        isTranslating = true
        translationFailed = false
        copiedTranslationFeedback = false

        let translated = try? await sentenceTranslator.translateToTraditionalChinese(trimmed)
        isTranslating = false
        if let translated, !translated.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            translatedText = translated.trimmingCharacters(in: .whitespacesAndNewlines)
            translationFailed = false
        } else {
            translatedText = nil
            translationFailed = true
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
