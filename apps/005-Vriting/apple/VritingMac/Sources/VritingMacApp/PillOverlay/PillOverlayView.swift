import CoreKit
import SwiftUI

public struct PillOverlayView: View {
    @ObservedObject private var appModel: VritingAppModel
    @State private var showPromptSwitcher = false
    private let onSizeChange: () -> Void

    public init(appModel: VritingAppModel, onSizeChange: @escaping () -> Void) {
        self.appModel = appModel
        self.onSizeChange = onSizeChange
    }

    public var body: some View {
        VStack(spacing: 8) {
            if showPromptSwitcher, case .recording = appModel.sessionState {
                promptSwitcherTray
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
            }

            mainPill
        }
        .padding(8)
        .onChange(of: showPromptSwitcher) { _, _ in
            onSizeChange()
        }
        .onChange(of: appModel.sessionState.presentationKey) { _, _ in
            if !appModel.sessionState.isRecording {
                showPromptSwitcher = false
            }
            onSizeChange()
        }
    }

    @ViewBuilder
    private var mainPill: some View {
        HStack(spacing: 12) {
            switch appModel.sessionState {
            case .idle:
                EmptyView()

            case let .recording(_, activePrompt):
                recordingContent(activePrompt: activePrompt)

            case let .processing(activePrompt):
                processingContent(activePrompt: activePrompt)

            case let .completed(mode, _):
                completedContent(mode: mode)

            case .noSpeechDetected:
                noSpeechContent

            case let .failed(entryID, errorMessage):
                failedContent(entryID: entryID, errorMessage: errorMessage)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(
            Capsule(style: .continuous)
                .fill(.ultraThinMaterial)
                .overlay(
                    Capsule(style: .continuous)
                        .fill(Color.black.opacity(0.72))
                )
                .overlay(
                    Capsule(style: .continuous)
                        .strokeBorder(borderColor, lineWidth: 1)
                )
        )
        .shadow(color: .black.opacity(0.32), radius: 14, x: 0, y: 6)
        .foregroundStyle(.white)
    }

    @ViewBuilder
    private func recordingContent(activePrompt: PromptPreset) -> some View {
        Circle()
            .fill(Color.red)
            .frame(width: 9, height: 9)
            .accessibilityLabel("Recording")

        LiveWaveformView(samples: appModel.waveformSamples)
            .frame(width: 112, height: 24)

        Button {
            withAnimation(.easeOut(duration: 0.14)) {
                showPromptSwitcher.toggle()
            }
        } label: {
            HStack(spacing: 4) {
                Image(systemName: "sparkles")
                    .font(.caption2)
                Text(activePrompt.name)
                    .font(.caption.weight(.medium))
                    .lineLimit(1)
                Image(systemName: showPromptSwitcher ? "chevron.down" : "chevron.up")
                    .font(.system(size: 9, weight: .semibold))
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(Capsule().fill(Color.white.opacity(0.14)))
        }
        .buttonStyle(.plain)
        .help("Switch Active Prompt before submitting")
        .accessibilityIdentifier("pill-overlay-prompt-switcher")

        Button {
            Task { await appModel.toggleDictationSession() }
        } label: {
            Image(systemName: "arrow.up.circle.fill")
                .font(.system(size: 18))
                .foregroundStyle(.white)
        }
        .buttonStyle(.plain)
        .help("Stop and structure (\(appModel.preferences.globalShortcut.displayLabel))")
        .accessibilityIdentifier("pill-overlay-submit")

        Button {
            Task { await appModel.cancelDictationSession() }
        } label: {
            Image(systemName: "xmark.circle.fill")
                .font(.system(size: 16))
                .foregroundStyle(Color.white.opacity(0.65))
        }
        .buttonStyle(.plain)
        .help("Cancel Dictation Session (Esc)")
        .accessibilityIdentifier("pill-overlay-cancel")
    }

    @ViewBuilder
    private func processingContent(activePrompt: PromptPreset) -> some View {
        ProgressView()
            .controlSize(.small)
            .tint(.white)

        Text("AI Processing…")
            .font(.system(size: 13, weight: .semibold))

        Text(activePrompt.name)
            .font(.caption)
            .foregroundStyle(Color.white.opacity(0.7))
            .lineLimit(1)
    }

    @ViewBuilder
    private func completedContent(mode: DeliveryMode) -> some View {
        Image(systemName: "checkmark.circle.fill")
            .foregroundStyle(Color.green)
            .font(.system(size: 16))

        Text(mode.confirmationLabel)
            .font(.system(size: 13, weight: .semibold))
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
            .accessibilityIdentifier("pill-overlay-no-speech")
    }

    @ViewBuilder
    private func failedContent(entryID: UUID?, errorMessage: String) -> some View {
        Image(systemName: "exclamationmark.triangle.fill")
            .foregroundStyle(Color.orange)
            .font(.system(size: 15))

        VStack(alignment: .leading, spacing: 1) {
            Text(entryID != nil ? "Request failed — audio saved" : "Dictation failed")
                .font(.caption.weight(.semibold))
            Text(errorMessage)
                .font(.caption2)
                .foregroundStyle(Color.white.opacity(0.75))
                .lineLimit(1)
                .frame(maxWidth: 220, alignment: .leading)
        }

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
            Image(systemName: "xmark.circle.fill")
                .foregroundStyle(Color.white.opacity(0.7))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("pill-overlay-dismiss")
    }

    private var promptSwitcherTray: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(appModel.promptPresets) { preset in
                    let isSelected = preset.id == appModel.activePrompt.id
                    Button {
                        appModel.selectActivePrompt(id: preset.id)
                        withAnimation(.easeOut(duration: 0.12)) {
                            showPromptSwitcher = false
                        }
                    } label: {
                        HStack(spacing: 4) {
                            if isSelected {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 10, weight: .bold))
                            }
                            Text(preset.name)
                                .font(.caption.weight(isSelected ? .semibold : .regular))
                                .lineLimit(1)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(
                            Capsule()
                                .fill(isSelected ? Color.accentColor : Color.white.opacity(0.14))
                        )
                        .foregroundStyle(.white)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
        }
        .frame(maxWidth: 460)
        .background(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(Color.black.opacity(0.84))
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(Color.white.opacity(0.16), lineWidth: 1)
                )
        )
        .shadow(color: .black.opacity(0.28), radius: 10, x: 0, y: 4)
    }

    private var borderColor: Color {
        switch appModel.sessionState {
        case .recording:
            return Color.red.opacity(0.55)
        case .processing:
            return Color.blue.opacity(0.55)
        case .completed:
            return Color.green.opacity(0.55)
        case .noSpeechDetected:
            return Color.white.opacity(0.25)
        case .failed:
            return Color.orange.opacity(0.65)
        case .idle:
            return Color.white.opacity(0.16)
        }
    }
}

private struct LiveWaveformView: View {
    let samples: [Float]

    var body: some View {
        HStack(alignment: .center, spacing: 3) {
            ForEach(Array(samples.enumerated()), id: \.offset) { _, sample in
                Capsule(style: .continuous)
                    .fill(Color.white.opacity(0.92))
                    .frame(width: 3, height: max(4, CGFloat(sample) * 26))
                    .animation(.easeOut(duration: 0.04), value: sample)
            }
        }
    }
}
