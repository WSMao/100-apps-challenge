import AppKit
import CoreKit
import SwiftUI

private struct PillContentSizeKey: PreferenceKey {
    static let defaultValue: CGSize = .zero

    static func reduce(value: inout CGSize, nextValue: () -> CGSize) {
        let next = nextValue()
        if next.width > 0 && next.height > 0 {
            value = next
        }
    }
}

public struct PillOverlayView: View {
    public static let mainPillHeight: CGFloat = 48

    @ObservedObject private var appModel: VritingAppModel
    @State private var showEarMenu = false
    @State private var isEarHovered = false
    private let onSizeChange: (CGSize) -> Void

    public init(appModel: VritingAppModel, onSizeChange: @escaping (CGSize) -> Void) {
        self.appModel = appModel
        self.onSizeChange = onSizeChange
    }

    public var body: some View {
        VStack(alignment: .center, spacing: 0) {
            if showEarMenu, case let .recording(_, _, mode) = appModel.sessionState {
                if mode == .dictate {
                    upwardPromptMenu
                        .padding(.bottom, 8)
                } else if mode == .translate {
                    upwardLanguageMenu
                        .padding(.bottom, 8)
                }
            }

            if case let .recording(_, activePrompt, mode) = appModel.sessionState {
                dockedModeEar(mode: mode, activePrompt: activePrompt)
                    .padding(.bottom, -4)
                    .zIndex(0)
            }

            mainPill
                .zIndex(1)
        }
        .padding(.horizontal, 12)
        .padding(.top, 12)
        .padding(.bottom, 10)
        .background(Color.clear)
        .background(
            GeometryReader { proxy in
                Color.clear
                    .preference(key: PillContentSizeKey.self, value: proxy.size)
            }
        )
        .onPreferenceChange(PillContentSizeKey.self) { newSize in
            onSizeChange(newSize)
        }
        .onChange(of: appModel.sessionState.presentationKey) { _, _ in
            if !appModel.sessionState.isRecording {
                showEarMenu = false
                isEarHovered = false
            }
        }
    }

    @ViewBuilder
    private func dockedModeEar(mode: SessionMode, activePrompt: PromptPreset) -> some View {
        let restFill = Color(red: 28 / 255, green: 28 / 255, blue: 36 / 255).opacity(0.80)
        let activeFill = Color(red: 51 / 255, green: 92 / 255, blue: 194 / 255).opacity(0.90)
        let activeBorder = Color(red: 110 / 255, green: 166 / 255, blue: 255 / 255).opacity(0.80)

        if mode == .askAI {
            HStack(spacing: 5) {
                Text("✦")
                    .foregroundStyle(Color(red: 52 / 255, green: 211 / 255, blue: 153 / 255))
                Text("Ask AI")
                    .font(.system(size: 11.5, weight: .medium))
                    .foregroundStyle(Color.white.opacity(0.84))
            }
            .fixedSize(horizontal: true, vertical: true)
            .padding(.horizontal, 12)
            .padding(.top, 4)
            .padding(.bottom, 6)
            .background(Capsule(style: .continuous).fill(restFill))
            .accessibilityIdentifier("pill-overlay-ask-ai-ear")
        } else {
            let highlighted = isEarHovered || showEarMenu
            Button {
                withAnimation(.easeOut(duration: 0.14)) {
                    showEarMenu.toggle()
                }
            } label: {
                HStack(spacing: 6) {
                    if mode == .dictate {
                        Text(activePrompt.name)
                            .font(.system(size: 11.5, weight: .medium))
                            .lineLimit(1)
                    } else {
                        Text("Translating to")
                            .font(.system(size: 11.5, weight: .regular))
                            .opacity(0.75)
                        Text(appModel.preferences.translationTargetLanguage.displayName)
                            .font(.system(size: 11.5, weight: .semibold))
                            .lineLimit(1)
                    }

                    Image(systemName: "chevron.up")
                        .font(.system(size: 8.5, weight: .semibold))
                        .rotationEffect(.degrees(showEarMenu ? 180 : 0))
                        .opacity(highlighted ? 0.95 : 0.70)
                }
                .fixedSize(horizontal: true, vertical: true)
                .padding(.horizontal, 12)
                .padding(.top, 4)
                .padding(.bottom, 6)
                .foregroundStyle(highlighted ? Color.white : Color.white.opacity(0.76))
                .background(
                    Capsule(style: .continuous)
                        .fill(highlighted ? activeFill : restFill)
                        .overlay(
                            Capsule(style: .continuous)
                                .strokeBorder(highlighted ? activeBorder : Color.clear, lineWidth: 1)
                        )
                )
                .shadow(
                    color: highlighted ? Color(red: 90 / 255, green: 150 / 255, blue: 1.0).opacity(0.35) : .clear,
                    radius: 8,
                    x: 0,
                    y: 0
                )
                .animation(.easeOut(duration: 0.15), value: highlighted)
                .background(
                    AlwaysActiveHoverTracker { hovering in
                        isEarHovered = hovering
                    }
                )
            }
            .buttonStyle(.plain)
            .help(mode == .dictate ? "Switch Active Prompt before submitting" : "Switch Translation Target Language")
            .accessibilityIdentifier(mode == .dictate ? "pill-overlay-prompt-switcher" : "pill-overlay-language-switcher")
        }
    }

    private var upwardPromptMenu: some View {
        let needsScroll = appModel.promptPresets.count > 6
        return VStack(alignment: .leading, spacing: 4) {
            Text("Active Prompt")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(Color.white.opacity(0.5))
                .padding(.horizontal, 8)
                .padding(.top, 4)

            Group {
                if needsScroll {
                    ScrollView(.vertical, showsIndicators: true) {
                        promptMenuRows
                    }
                    .frame(maxHeight: 190)
                } else {
                    promptMenuRows
                }
            }
        }
        .padding(6)
        .frame(width: 232)
        .background(pillMenuBackground)
        .shadow(color: .black.opacity(0.44), radius: 14, x: 0, y: 6)
        .accessibilityIdentifier("pill-overlay-prompt-menu")
    }

    private var upwardLanguageMenu: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Translation Target Language")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(Color.white.opacity(0.5))
                .padding(.horizontal, 8)
                .padding(.top, 4)

            VStack(alignment: .leading, spacing: 2) {
                ForEach(TranslationTargetLanguage.allCases) { language in
                    let isSelected = language == appModel.preferences.translationTargetLanguage
                    Button {
                        appModel.updateTranslationTargetLanguage(language)
                        withAnimation(.easeOut(duration: 0.12)) {
                            showEarMenu = false
                        }
                    } label: {
                        HStack(spacing: 8) {
                            Text(language.displayName)
                                .font(.system(size: 12, weight: isSelected ? .semibold : .regular))
                                .lineLimit(1)
                            Spacer()
                            if isSelected {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 10.5, weight: .bold))
                                    .foregroundStyle(Color(red: 129 / 255, green: 140 / 255, blue: 248 / 255))
                            }
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .fill(isSelected ? Color.white.opacity(0.14) : Color.clear)
                        )
                        .foregroundStyle(isSelected ? Color.white : Color.white.opacity(0.84))
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("pill-overlay-language-option-\(language.rawValue)")
                }
            }
        }
        .padding(6)
        .frame(width: 232)
        .background(pillMenuBackground)
        .shadow(color: .black.opacity(0.44), radius: 14, x: 0, y: 6)
        .accessibilityIdentifier("pill-overlay-language-menu")
    }

    private var pillMenuBackground: some View {
        RoundedRectangle(cornerRadius: 12, style: .continuous)
            .fill(Color(red: 16 / 255, green: 17 / 255, blue: 22 / 255).opacity(0.94))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(Color.white.opacity(0.12), lineWidth: 1)
            )
    }

    private var promptMenuRows: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(appModel.promptPresets) { preset in
                let isSelected = preset.id == appModel.activePrompt.id
                Button {
                    appModel.selectActivePrompt(id: preset.id)
                    withAnimation(.easeOut(duration: 0.12)) {
                        showEarMenu = false
                    }
                } label: {
                    HStack(spacing: 8) {
                        Text(preset.name)
                            .font(.system(size: 12, weight: isSelected ? .semibold : .regular))
                            .lineLimit(1)
                        Spacer()
                        if isSelected {
                            Image(systemName: "checkmark")
                                .font(.system(size: 10.5, weight: .bold))
                                .foregroundStyle(Color(red: 0.49, green: 0.78, blue: 1.0))
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(isSelected ? Color.white.opacity(0.14) : Color.clear)
                    )
                    .foregroundStyle(isSelected ? Color.white : Color.white.opacity(0.84))
                }
                .buttonStyle(.plain)
            }
        }
    }

    @ViewBuilder
    private var mainPill: some View {
        HStack(spacing: 12) {
            switch appModel.sessionState {
            case .idle:
                EmptyView()

            case let .recording(_, _, mode):
                recordingContent(mode: mode)

            case .processing:
                processingContent

            case let .completed(mode, _):
                completedContent(mode: mode)

            case .noSpeechDetected:
                noSpeechContent

            case let .failed(entryID, errorMessage):
                failedContent(entryID: entryID, errorMessage: errorMessage)
            }
        }
        .padding(.horizontal, 10)
        .frame(height: Self.mainPillHeight)
        .fixedSize(horizontal: true, vertical: true)
        .background(
            Capsule(style: .continuous)
                .fill(Color(red: 16 / 255, green: 17 / 255, blue: 22 / 255).opacity(0.92))
                .overlay(
                    Capsule(style: .continuous)
                        .strokeBorder(borderColor, lineWidth: 1)
                )
        )
        .shadow(color: .black.opacity(0.44), radius: 14, x: 0, y: 6)
        .foregroundStyle(.white)
    }

    @ViewBuilder
    private func recordingContent(mode: SessionMode) -> some View {
        Button {
            Task { await appModel.cancelDictationSession() }
        } label: {
            Image(systemName: "xmark")
                .font(.system(size: 11.5, weight: .bold))
                .foregroundStyle(Color.white.opacity(0.85))
                .frame(width: 28, height: 28)
                .background(Circle().fill(Color.white.opacity(0.12)))
        }
        .buttonStyle(.plain)
        .help("Cancel Dictation Session (Esc)")
        .accessibilityIdentifier("pill-overlay-cancel")

        LiveWaveformView(
            samples: appModel.waveformSamples,
            barColor: mode == .askAI
                ? Color(red: 110 / 255, green: 231 / 255, blue: 183 / 255)
                : Color.white.opacity(0.95)
        )
        .frame(width: 124, height: 24)
        .padding(.horizontal, 4)

        Button {
            Task { await appModel.stopActiveSession() }
        } label: {
            Image(systemName: "checkmark")
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(Color(red: 15 / 255, green: 23 / 255, blue: 42 / 255))
                .frame(width: 28, height: 28)
                .background(Circle().fill(Color.white))
        }
        .buttonStyle(.plain)
        .help("Confirm & Submit (\(appModel.preferences.shortcut(for: mode).displayLabel) or Fn)")
        .accessibilityIdentifier("pill-overlay-confirm")
    }

    @ViewBuilder
    private var processingContent: some View {
        PillSpinnerView()
            .padding(.leading, 6)

        Text("Processing")
            .font(.system(size: 13, weight: .semibold))
            .lineLimit(1)
            .padding(.trailing, 6)
    }

    @ViewBuilder
    private func completedContent(mode: DeliveryMode) -> some View {
        Image(systemName: "checkmark.circle.fill")
            .foregroundStyle(Color.green)
            .font(.system(size: 16))
            .padding(.leading, 6)

        Text(mode.confirmationLabel)
            .font(.system(size: 13, weight: .semibold))
            .lineLimit(1)
            .padding(.trailing, 6)
            .accessibilityIdentifier("pill-overlay-confirmation")
    }

    @ViewBuilder
    private var noSpeechContent: some View {
        Image(systemName: "waveform.slash")
            .foregroundStyle(Color.white.opacity(0.75))
            .font(.system(size: 15))
            .padding(.leading, 6)

        Text("No speech detected")
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(Color.white.opacity(0.88))
            .lineLimit(1)
            .padding(.trailing, 6)
            .accessibilityIdentifier("pill-overlay-no-speech")
    }

    @ViewBuilder
    private func failedContent(entryID: UUID?, errorMessage: String) -> some View {
        Image(systemName: "exclamationmark.triangle.fill")
            .foregroundStyle(Color.orange)
            .font(.system(size: 14))
            .padding(.leading, 6)

        Text(entryID != nil ? "Failed — audio saved" : "Dictation failed")
            .font(.system(size: 12.5, weight: .semibold))
            .lineLimit(1)
            .help(errorMessage)

        if let entryID {
            Button("Retry") {
                Task { await appModel.retryFromPillOverlay(entryID: entryID) }
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.small)
            .tint(.orange)
            .accessibilityIdentifier("pill-overlay-retry")
        }

        Button {
            Task { await appModel.cancelDictationSession() }
        } label: {
            Image(systemName: "xmark")
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(Color.white.opacity(0.72))
                .frame(width: 24, height: 24)
                .background(Circle().fill(Color.white.opacity(0.10)))
        }
        .buttonStyle(.plain)
        .padding(.trailing, 2)
        .accessibilityIdentifier("pill-overlay-dismiss")
    }

    private var borderColor: Color {
        switch appModel.sessionState {
        case .recording:
            return Color.white.opacity(0.12)
        case .processing:
            return Color.blue.opacity(0.55)
        case .completed:
            return Color.green.opacity(0.55)
        case .noSpeechDetected:
            return Color.white.opacity(0.24)
        case .failed:
            return Color.orange.opacity(0.65)
        case .idle:
            return Color.white.opacity(0.12)
        }
    }
}

private struct PillSpinnerView: View {
    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 60.0)) { context in
            let angle = context.date.timeIntervalSinceReferenceDate
                .truncatingRemainder(dividingBy: 0.9) / 0.9 * 360.0
            ZStack {
                Circle()
                    .stroke(Color.white.opacity(0.22), lineWidth: 2)
                Circle()
                    .trim(from: 0, to: 0.72)
                    .stroke(Color.white.opacity(0.94), style: StrokeStyle(lineWidth: 2, lineCap: .round))
                    .rotationEffect(.degrees(angle))
            }
            .frame(width: 14, height: 14)
        }
        .accessibilityLabel("Processing")
    }
}

private struct LiveWaveformView: View {
    let samples: [Float]
    let barColor: Color

    var body: some View {
        HStack(alignment: .center, spacing: 3) {
            ForEach(Array(samples.enumerated()), id: \.offset) { _, sample in
                Capsule(style: .continuous)
                    .fill(barColor)
                    .frame(width: 2.5, height: max(4, CGFloat(sample) * 24))
                    .animation(.easeOut(duration: 0.04), value: sample)
            }
        }
    }
}

private struct AlwaysActiveHoverTracker: NSViewRepresentable {
    let onHoverChanged: (Bool) -> Void

    func makeNSView(context: Context) -> HoverTrackingNSView {
        let view = HoverTrackingNSView()
        view.onHoverChanged = onHoverChanged
        return view
    }

    func updateNSView(_ nsView: HoverTrackingNSView, context: Context) {
        nsView.onHoverChanged = onHoverChanged
    }
}

private final class HoverTrackingNSView: NSView {
    var onHoverChanged: ((Bool) -> Void)?
    private var trackingArea: NSTrackingArea?

    override func hitTest(_ point: NSPoint) -> NSView? {
        // Never intercept mouse clicks intended for the underlying SwiftUI Button.
        nil
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let existing = trackingArea {
            removeTrackingArea(existing)
        }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        trackingArea = area
    }

    override func mouseEntered(with event: NSEvent) {
        onHoverChanged?(true)
    }

    override func mouseExited(with event: NSEvent) {
        onHoverChanged?(false)
    }
}
