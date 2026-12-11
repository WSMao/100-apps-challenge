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
    @State private var showPromptSwitcher = false
    @State private var isEarHovered = false
    private let onSizeChange: (CGSize) -> Void

    public init(appModel: VritingAppModel, onSizeChange: @escaping (CGSize) -> Void) {
        self.appModel = appModel
        self.onSizeChange = onSizeChange
    }

    public var body: some View {
        VStack(alignment: .center, spacing: 0) {
            if showPromptSwitcher, case .recording = appModel.sessionState {
                upwardPromptMenu
                    .padding(.bottom, 6)
            }

            if case let .recording(_, activePrompt) = appModel.sessionState {
                dockedPromptEar(activePrompt: activePrompt)
                    .padding(.bottom, -2)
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
                showPromptSwitcher = false
                isEarHovered = false
            }
        }
    }

    @ViewBuilder
    private func dockedPromptEar(activePrompt: PromptPreset) -> some View {
        let highlighted = isEarHovered || showPromptSwitcher
        let restFill = Color(red: 0.11, green: 0.11, blue: 0.14).opacity(0.78)
        let activeFill = Color(red: 0.20, green: 0.36, blue: 0.76).opacity(0.88)
        let activeBorder = Color(red: 0.43, green: 0.65, blue: 1.0).opacity(0.80)

        Button {
            withAnimation(.easeOut(duration: 0.14)) {
                showPromptSwitcher.toggle()
            }
        } label: {
            HStack(spacing: 4) {
                Text(activePrompt.name)
                    .font(.system(size: 11.5, weight: .medium))
                    .lineLimit(1)
                Image(systemName: "chevron.up")
                    .font(.system(size: 8.5, weight: .semibold))
                    .rotationEffect(.degrees(showPromptSwitcher ? 180 : 0))
                    .opacity(highlighted ? 0.95 : 0.68)
            }
            .fixedSize(horizontal: true, vertical: true)
            .padding(.horizontal, 10)
            .padding(.top, 3)
            .padding(.bottom, 5)
            .foregroundStyle(highlighted ? Color.white : Color.white.opacity(0.66))
            .background(
                Capsule(style: .continuous)
                    .fill(highlighted ? activeFill : restFill)
                    .overlay(
                        Capsule(style: .continuous)
                            .strokeBorder(highlighted ? activeBorder : Color.clear, lineWidth: 1)
                    )
            )
            .shadow(
                color: highlighted ? Color(red: 0.35, green: 0.59, blue: 1.0).opacity(0.32) : .clear,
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
        .help("Switch Active Prompt before submitting")
        .accessibilityIdentifier("pill-overlay-prompt-switcher")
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
        .frame(width: 236)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(Color(red: 0.10, green: 0.10, blue: 0.13).opacity(0.95))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .strokeBorder(Color.white.opacity(0.16), lineWidth: 1)
                )
        )
        .shadow(color: .black.opacity(0.34), radius: 10, x: 0, y: 4)
        .accessibilityIdentifier("pill-overlay-prompt-menu")
    }

    private var promptMenuRows: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(appModel.promptPresets) { preset in
                let isSelected = preset.id == appModel.activePrompt.id
                Button {
                    appModel.selectActivePrompt(id: preset.id)
                    withAnimation(.easeOut(duration: 0.12)) {
                        showPromptSwitcher = false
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
                    .padding(.horizontal, 8)
                    .padding(.vertical, 6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(isSelected ? Color.accentColor.opacity(0.32) : Color.clear)
                    )
                    .foregroundStyle(isSelected ? Color.white : Color.white.opacity(0.85))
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

            case .recording:
                recordingContent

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
        .padding(.horizontal, 16)
        .frame(height: Self.mainPillHeight)
        .fixedSize(horizontal: true, vertical: true)
        .background(
            Capsule(style: .continuous)
                .fill(Color(red: 0.09, green: 0.09, blue: 0.11).opacity(0.92))
                .overlay(
                    Capsule(style: .continuous)
                        .strokeBorder(borderColor, lineWidth: 1)
                )
        )
        .shadow(color: .black.opacity(0.28), radius: 8, x: 0, y: 4)
        .foregroundStyle(.white)
    }

    @ViewBuilder
    private var recordingContent: some View {
        Button {
            Task { await appModel.cancelDictationSession() }
        } label: {
            Image(systemName: "xmark")
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(Color.white.opacity(0.78))
                .frame(width: 24, height: 24)
                .background(Circle().fill(Color.white.opacity(0.12)))
        }
        .buttonStyle(.plain)
        .help("Cancel Dictation Session (Esc)")
        .accessibilityIdentifier("pill-overlay-cancel")

        LiveWaveformView(samples: appModel.waveformSamples)
            .frame(width: 124, height: 26)

        Button {
            Task { await appModel.toggleDictationSession() }
        } label: {
            Image(systemName: "arrow.up")
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(.black)
                .frame(width: 24, height: 24)
                .background(Circle().fill(Color.white))
        }
        .buttonStyle(.plain)
        .help("Stop and structure (\(appModel.preferences.globalShortcut.displayLabel))")
        .accessibilityIdentifier("pill-overlay-submit")
    }

    @ViewBuilder
    private var processingContent: some View {
        PillSpinnerView()

        Text("Processing")
            .font(.system(size: 13, weight: .semibold))
            .lineLimit(1)
    }

    @ViewBuilder
    private func completedContent(mode: DeliveryMode) -> some View {
        Image(systemName: "checkmark.circle.fill")
            .foregroundStyle(Color.green)
            .font(.system(size: 16))

        Text(mode.confirmationLabel)
            .font(.system(size: 13, weight: .semibold))
            .lineLimit(1)
            .accessibilityIdentifier("pill-overlay-confirmation")
    }

    @ViewBuilder
    private var noSpeechContent: some View {
        Image(systemName: "waveform.slash")
            .foregroundStyle(Color.white.opacity(0.75))
            .font(.system(size: 15))

        Text("No speech detected")
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(Color.white.opacity(0.88))
            .lineLimit(1)
            .accessibilityIdentifier("pill-overlay-no-speech")
    }

    @ViewBuilder
    private func failedContent(entryID: UUID?, errorMessage: String) -> some View {
        Image(systemName: "exclamationmark.triangle.fill")
            .foregroundStyle(Color.orange)
            .font(.system(size: 14))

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
                .frame(width: 22, height: 22)
                .background(Circle().fill(Color.white.opacity(0.10)))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("pill-overlay-dismiss")
    }

    private var borderColor: Color {
        switch appModel.sessionState {
        case .recording:
            return Color.white.opacity(0.22)
        case .processing:
            return Color.blue.opacity(0.55)
        case .completed:
            return Color.green.opacity(0.55)
        case .noSpeechDetected:
            return Color.white.opacity(0.24)
        case .failed:
            return Color.orange.opacity(0.65)
        case .idle:
            return Color.white.opacity(0.16)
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

    var body: some View {
        HStack(alignment: .center, spacing: 3) {
            ForEach(Array(samples.enumerated()), id: \.offset) { _, sample in
                Capsule(style: .continuous)
                    .fill(Color.white.opacity(0.94))
                    .frame(width: 3, height: max(4, CGFloat(sample) * 26))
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
