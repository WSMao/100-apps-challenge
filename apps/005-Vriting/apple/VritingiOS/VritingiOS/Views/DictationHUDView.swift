import CoreKit
import SwiftUI

struct DictationHUDView: View {
    @ObservedObject var model: VritingiOSAppModel

    var body: some View {
        NavigationStack {
            VStack(spacing: 20) {
                activePromptHeader

                Spacer(minLength: 8)

                stateContent

                Spacer(minLength: 8)

                actionFooter
            }
            .padding(24)
            .navigationTitle("Dictation Session")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if !model.sessionState.isProcessing {
                        Button("Close") {
                            model.dismissHUD()
                        }
                    }
                }
            }
        }
        .interactiveDismissDisabled(model.sessionState.isRecording || model.sessionState.isProcessing)
    }

    private var activePromptHeader: some View {
        Menu {
            ForEach(model.promptPresets) { preset in
                Button {
                    model.selectActivePrompt(id: preset.id)
                } label: {
                    if preset.id == model.activePrompt.id {
                        Label(preset.name, systemImage: "checkmark")
                    } else {
                        Text(preset.name)
                    }
                }
            }
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "sparkles")
                Text(model.activePrompt.name)
                    .lineLimit(1)
                Image(systemName: "chevron.down")
                    .font(.caption2)
            }
            .font(.subheadline.weight(.medium))
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(Color.accentColor.opacity(0.14), in: Capsule())
        }
        .disabled(model.sessionState.isProcessing)
    }

    @ViewBuilder
    private var stateContent: some View {
        if let returnOutput = model.returnToAppOutput {
            VStack(spacing: 14) {
                Label("Ready for Target Insertion", systemImage: "checkmark.circle.fill")
                    .font(.headline)
                    .foregroundStyle(.green)

                Text("Switch back to your previous app using the top-left back button or app switcher. Vriting Keyboard will insert this Structured Output automatically at your cursor.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)

                ScrollView {
                    Text(returnOutput)
                        .font(.body)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                }
                .frame(maxHeight: 160)
                .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12))
            }
        } else {
            switch model.sessionState {
            case .recording:
                VStack(spacing: 16) {
                    if model.showsManualReturnBanner || (model.isExtensionTriggeredSession && model.isBackgroundMicReady) {
                        HStack(spacing: 8) {
                            Image(systemName: "arrow.uturn.backward.circle.fill")
                                .foregroundStyle(Color.accentColor)
                            Text("Background mic is live — tap the top-left Back button to return to your app, then tap Stop on Vriting Keyboard.")
                                .font(.caption)
                                .foregroundStyle(.primary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
                    }

                    Label("Listening...", systemImage: "waveform")
                        .font(.headline)
                        .foregroundStyle(.red)

                    LiveWaveformView(samples: model.waveformSamples, tint: .red)

                    Text("Speak naturally. Tap Stop when finished to generate Structured Output.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }

            case .processing:
                VStack(spacing: 16) {
                    ProgressView()
                        .controlSize(.large)
                    Text("Structuring with Gemini...")
                        .font(.headline)
                    Text("Using \(model.activePrompt.name) (\(model.preferences.targetLanguage.displayName))")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }

            case let .completed(mode, output):
                let label = (mode == .copied && !model.preferences.mirrorOutputToPasteboard)
                    ? "Saved to History"
                    : mode.confirmationLabel
                VStack(spacing: 12) {
                    Label(label, systemImage: "checkmark.circle.fill")
                        .font(.headline)
                        .foregroundStyle(.green)

                    ScrollView {
                        Text(output)
                            .font(.body)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(12)
                    }
                    .frame(maxHeight: 160)
                    .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12))
                }

            case .noSpeechDetected:
                VStack(spacing: 12) {
                    Image(systemName: "mic.slash.circle")
                        .font(.system(size: 40))
                        .foregroundStyle(.orange)
                    Text("No Speech Detected")
                        .font(.headline)
                    Text("Audio was too quiet or empty, so no Gemini request was sent.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }

            case let .failed(entryID, errorMessage):
                VStack(spacing: 12) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 38))
                        .foregroundStyle(.red)
                    Text("Dictation Failed")
                        .font(.headline)
                    Text(errorMessage)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                    if entryID != nil {
                        Text("Your recorded audio was saved in History Entries so you can retry safely.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                    }
                }

            case .idle:
                VStack(spacing: 10) {
                    Image(systemName: "mic.circle.fill")
                        .font(.system(size: 44))
                        .foregroundStyle(Color.accentColor)
                    Text("Ready to Dictate")
                        .font(.headline)
                }
            }
        }
    }

    @ViewBuilder
    private var actionFooter: some View {
        if model.returnToAppOutput != nil {
            Button("Done") {
                model.dismissHUD()
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .frame(maxWidth: .infinity)
        } else {
            switch model.sessionState {
            case .recording:
                HStack(spacing: 16) {
                    Button(role: .cancel) {
                        Task { await model.cancelDictation() }
                    } label: {
                        Label("Cancel", systemImage: "xmark")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.large)

                    Button {
                        Task { await model.stopDictation() }
                    } label: {
                        Label("Stop & Format", systemImage: "stop.fill")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(.red)
                    .controlSize(.large)
                }

            case .processing:
                EmptyView()

            case let .failed(entryID, _):
                HStack(spacing: 12) {
                    Button("Dismiss") {
                        model.dismissHUD()
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.large)
                    .frame(maxWidth: .infinity)

                    if let entryID {
                        Button {
                            Task { await model.retryFailedSessionFromHUD(entryID: entryID) }
                        } label: {
                            Label("Retry", systemImage: "arrow.clockwise")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.large)
                    } else if model.permissions.microphone == .denied {
                        Button {
                            model.openSystemSettings()
                        } label: {
                            Label("Open Settings", systemImage: "gear")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.large)
                    } else {
                        Button {
                            Task { await model.startDictation(fromKeyboardExtension: model.isExtensionTriggeredSession) }
                        } label: {
                            Label("Try Again", systemImage: "mic.fill")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.large)
                    }
                }

            case .noSpeechDetected, .completed, .idle:
                Button {
                    Task { await model.startDictation(fromKeyboardExtension: model.isExtensionTriggeredSession) }
                } label: {
                    Label("Start Dictation", systemImage: "mic.fill")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
            }
        }
    }
}
