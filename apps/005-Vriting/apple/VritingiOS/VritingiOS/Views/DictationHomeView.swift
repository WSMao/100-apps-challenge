import CoreKit
import SwiftUI

struct DictationHomeView: View {
    @ObservedObject var model: VritingiOSAppModel

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    if !model.isAPIKeyConfigured {
                        apiKeyWarningBanner
                    }

                    heroDictationCard

                    backgroundStandbyCard

                    if model.permissions.needsAttention {
                        PermissionsOnboardingView(model: model)
                    }

                    if let latest = model.historyEntries.first(where: { !$0.isFailed }),
                       let output = latest.structuredOutput {
                        latestOutputCard(entry: latest, output: output)
                    }
                }
                .padding(20)
            }
            .navigationTitle("Vriting")
        }
    }

    private var apiKeyWarningBanner: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "key.slash.fill")
                .foregroundStyle(.orange)
            VStack(alignment: .leading, spacing: 2) {
                Text("GEMINI_API_KEY Not Configured")
                    .font(.subheadline.weight(.semibold))
                Text("Copy apple/Secrets.xcconfig.example to apple/Secrets.xcconfig and rebuild to run live Gemini Dictation Sessions.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
    }

    private var heroDictationCard: some View {
        VStack(spacing: 16) {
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
                    Text("Active Prompt: \(model.activePrompt.name)")
                        .lineLimit(1)
                    Image(systemName: "chevron.down")
                        .font(.caption2)
                }
                .font(.subheadline.weight(.medium))
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .background(Color.accentColor.opacity(0.12), in: Capsule())
            }

            Button {
                Task { await model.startDictation() }
            } label: {
                VStack(spacing: 10) {
                    Image(systemName: "mic.fill")
                        .font(.system(size: 36, weight: .semibold))
                    Text("Start Dictation Session")
                        .font(.headline)
                }
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 28)
                .background(Color.accentColor, in: RoundedRectangle(cornerRadius: 20))
            }
            .accessibilityIdentifier("startDictationButton")

            Text("Output language: \(model.preferences.targetLanguage.displayName) · Model: \(model.preferences.modelID)")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(20)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 20))
    }

    private var backgroundStandbyCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label(
                    model.isBackgroundMicReady ? "Stay-in-App Keyboard Mic Active" : "Stay-in-App Keyboard Mic",
                    systemImage: model.isBackgroundMicReady ? "waveform.badge.mic" : "keyboard.badge.ellipsis"
                )
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(model.isBackgroundMicReady ? .green : .primary)

                Spacer()

                Button {
                    if model.isBackgroundMicReady {
                        model.disableBackgroundMicStandby()
                    } else {
                        Task { _ = await model.enableBackgroundMicStandby() }
                    }
                } label: {
                    Text(model.isBackgroundMicReady ? "Turn Off" : "Activate")
                        .font(.caption.weight(.semibold))
                }
                .buttonStyle(.borderedProminent)
                .tint(model.isBackgroundMicReady ? .secondary : .accentColor)
                .controlSize(.small)
            }

            Text(
                model.isBackgroundMicReady
                    ? "Vriting is ready in the background. Tap Dictate on Vriting Keyboard in any app without switching apps (auto-sleeps after 10 min idle)."
                    : "Activate once to keep the mic ready in the background so Vriting Keyboard can start, stop, and insert text without leaving your active app."
            )
            .font(.caption)
            .foregroundStyle(.secondary)
        }
        .padding(16)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
    }

    private func latestOutputCard(entry: HistoryEntry, output: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Latest Structured Output")
                    .font(.subheadline.weight(.semibold))
                Spacer()
                Button {
                    model.copyHistoryEntry(entry)
                } label: {
                    Label(
                        model.copiedEntryID == entry.id ? "Copied" : "Copy",
                        systemImage: model.copiedEntryID == entry.id ? "checkmark" : "doc.on.doc"
                    )
                    .font(.caption.weight(.medium))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }

            Text(output)
                .font(.body)
                .lineLimit(6)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(16)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
    }
}
