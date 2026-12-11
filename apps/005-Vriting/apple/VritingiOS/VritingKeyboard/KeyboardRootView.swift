import CoreKit
import SwiftUI

struct KeyboardRootView: View {
    @ObservedObject var coordinator: KeyboardHandoffCoordinator
    @ObservedObject var appearance: KeyboardAppearanceModel

    let onNextKeyboard: () -> Void
    let onCancelDictation: () -> Void
    let onInsertHistory: (HandoffHistorySummary) -> Void
    let onSpace: () -> Void
    let onBackspace: () -> Void
    let onReturn: () -> Void

    private var surfaceBackground: Color {
        appearance.isDark
            ? Color(red: 0.12, green: 0.12, blue: 0.13)
            : Color(red: 0.84, green: 0.85, blue: 0.88)
    }

    private var keyBackground: Color {
        appearance.isDark
            ? Color(red: 0.25, green: 0.25, blue: 0.27)
            : Color.white
    }

    private var secondaryKeyBackground: Color {
        appearance.isDark
            ? Color(red: 0.19, green: 0.19, blue: 0.21)
            : Color(red: 0.69, green: 0.71, blue: 0.75)
    }

    private var primaryText: Color {
        appearance.isDark ? .white : .black
    }

    private var secondaryText: Color {
        appearance.isDark ? Color.white.opacity(0.72) : Color.black.opacity(0.62)
    }

    var body: some View {
        VStack(spacing: 8) {
            if coordinator.showsFullAccessBanner {
                fullAccessBanner
            } else {
                promptSwitcherRow
                if !coordinator.snapshot.recentHistory.isEmpty {
                    recentHistoryRow
                }
            }

            if let status = coordinator.statusBannerMessage {
                Text(status)
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(statusBannerColor)
                    .lineLimit(1)
                    .padding(.horizontal, 8)
            }

            dictatePrimaryButton

            utilityKeyRow
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(surfaceBackground)
    }

    private var fullAccessBanner: some View {
        HStack(spacing: 8) {
            Image(systemName: "lock.shield")
                .foregroundStyle(.orange)
            Text("Enable Allow Full Access in Settings -> Keyboards -> Vriting to dictate and insert Structured Output.")
                .font(.caption2)
                .foregroundStyle(primaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.orange.opacity(appearance.isDark ? 0.25 : 0.18), in: RoundedRectangle(cornerRadius: 10))
    }

    private var promptSwitcherRow: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(coordinator.snapshot.availablePrompts) { prompt in
                    let isSelected = prompt.id == coordinator.snapshot.activePromptID
                    Button {
                        coordinator.selectActivePrompt(id: prompt.id)
                    } label: {
                        HStack(spacing: 4) {
                            if isSelected {
                                Image(systemName: "sparkles")
                                    .font(.caption2)
                            }
                            Text(prompt.name)
                                .font(.caption.weight(isSelected ? .semibold : .regular))
                                .lineLimit(1)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .foregroundStyle(isSelected ? Color.white : primaryText)
                        .background(
                            isSelected ? Color.accentColor : keyBackground,
                            in: Capsule()
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .frame(height: 28)
    }

    private var recentHistoryRow: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(coordinator.snapshot.recentHistory) { item in
                    Button {
                        onInsertHistory(item)
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "text.insert")
                                .font(.caption2)
                                .foregroundStyle(Color.accentColor)
                            Text(item.previewText)
                                .font(.caption)
                                .foregroundStyle(primaryText)
                                .lineLimit(1)
                                .frame(maxWidth: 150, alignment: .leading)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(keyBackground, in: RoundedRectangle(cornerRadius: 8))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .frame(height: 30)
    }

    private var dictatePrimaryButton: some View {
        HStack(spacing: 8) {
            Button {
                _ = coordinator.triggerDictation()
            } label: {
                HStack(spacing: 10) {
                    if coordinator.effectiveSessionStatus == .processing {
                        ProgressView()
                            .tint(.white)
                    } else {
                        Image(systemName: dictateButtonIcon)
                            .font(.title3.weight(.semibold))
                    }
                    VStack(alignment: .leading, spacing: 1) {
                        Text(dictateButtonTitle)
                            .font(.subheadline.weight(.semibold))
                        Text(dictateButtonSubtitle)
                            .font(.caption2)
                            .opacity(0.88)
                            .lineLimit(1)
                    }
                    Spacer()
                    Image(systemName: dictateTrailingIcon)
                        .font(.subheadline)
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity)
                .background(
                    dictateButtonColor,
                    in: RoundedRectangle(cornerRadius: 14)
                )
            }
            .buttonStyle(.plain)
            .disabled(coordinator.effectiveSessionStatus == .processing)
            .accessibilityLabel("Start Vriting Dictation Session")

            if coordinator.effectiveSessionStatus == .recording {
                Button(action: onCancelDictation) {
                    Image(systemName: "xmark")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(.white)
                        .frame(width: 44, height: 52)
                        .background(Color.secondary.opacity(0.65), in: RoundedRectangle(cornerRadius: 14))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Cancel Dictation")
            }
        }
    }

    private var statusBannerColor: Color {
        switch coordinator.effectiveSessionStatus {
        case .failed:
            return .red
        case .noSpeechDetected:
            return .orange
        case .idle, .recording, .processing, .completed:
            return secondaryText
        }
    }

    private var dictateButtonIcon: String {
        switch coordinator.effectiveSessionStatus {
        case .recording:
            return "stop.circle.fill"
        case .processing:
            return "sparkles"
        case .idle, .noSpeechDetected, .completed, .failed:
            return coordinator.isBackgroundMicReady ? "mic.fill" : "mic"
        }
    }

    private var dictateTrailingIcon: String {
        switch coordinator.effectiveSessionStatus {
        case .recording:
            return "checkmark.circle"
        case .processing:
            return "ellipsis"
        case .idle, .noSpeechDetected, .completed, .failed:
            return coordinator.isBackgroundMicReady ? "bolt.fill" : "arrow.up.forward.app"
        }
    }

    private var dictateButtonColor: Color {
        if coordinator.showsFullAccessBanner {
            return .gray
        }
        switch coordinator.effectiveSessionStatus {
        case .recording:
            return .red
        case .processing:
            return Color.accentColor.opacity(0.7)
        case .idle, .noSpeechDetected, .completed, .failed:
            return Color.accentColor
        }
    }

    private var dictateButtonTitle: String {
        switch coordinator.effectiveSessionStatus {
        case .recording:
            return "Listening — Tap to Stop & Insert"
        case .processing:
            return "Processing..."
        case .idle, .noSpeechDetected, .completed, .failed:
            return coordinator.isBackgroundMicReady
                ? "Tap to Dictate"
                : "Tap to Activate Vriting Mic"
        }
    }

    private var dictateButtonSubtitle: String {
        let prompt = coordinator.snapshot.activePromptName
        switch coordinator.effectiveSessionStatus {
        case .recording:
            return "\(prompt) · Recording in background"
        case .processing:
            return "\(prompt) · Formatting Structured Output"
        case .idle, .noSpeechDetected, .completed, .failed:
            return coordinator.isBackgroundMicReady
                ? "\(prompt) · Stay in App"
                : "\(prompt) · Opens Vriting once"
        }
    }

    private var utilityKeyRow: some View {
        HStack(spacing: 6) {
            if appearance.showsNextKeyboardButton {
                utilityButton(systemImage: "globe", accessibilityLabel: "Next Keyboard", width: 46, background: secondaryKeyBackground) {
                    onNextKeyboard()
                }
            }

            Button(action: onSpace) {
                Text("space")
                    .font(.subheadline)
                    .foregroundStyle(primaryText)
                    .frame(maxWidth: .infinity, minHeight: 40)
                    .background(keyBackground, in: RoundedRectangle(cornerRadius: 8))
            }
            .buttonStyle(.plain)

            utilityButton(systemImage: "delete.left", accessibilityLabel: "Backspace", width: 52, background: secondaryKeyBackground) {
                onBackspace()
            }

            Button(action: onReturn) {
                Text("return")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(primaryText)
                    .frame(width: 72, height: 40)
                    .background(secondaryKeyBackground, in: RoundedRectangle(cornerRadius: 8))
            }
            .buttonStyle(.plain)
        }
    }

    private func utilityButton(
        systemImage: String,
        accessibilityLabel: String,
        width: CGFloat,
        background: Color,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.body.weight(.medium))
                .foregroundStyle(primaryText)
                .frame(width: width, height: 40)
                .background(background, in: RoundedRectangle(cornerRadius: 8))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(accessibilityLabel)
    }
}
