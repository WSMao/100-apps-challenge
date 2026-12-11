import CoreKit
import SwiftUI

public struct HistoryListView: View {
    @ObservedObject private var appModel: VritingAppModel

    public init(appModel: VritingAppModel) {
        self.appModel = appModel
    }

    public var body: some View {
        Group {
            if appModel.historyEntries.isEmpty {
                emptyState
            } else {
                ScrollView {
                    LazyVStack(spacing: 10) {
                        if !appModel.isAPIKeyConfigured {
                            apiKeyBanner
                        }
                        ForEach(appModel.historyEntries) { entry in
                            HistoryEntryRowView(entry: entry, appModel: appModel)
                        }
                    }
                    .padding(16)
                }
                .accessibilityIdentifier("history-entries-list")
            }
        }
    }

    private var emptyState: some View {
        VStack(spacing: 14) {
            if !appModel.isAPIKeyConfigured {
                apiKeyBanner
                    .padding(.horizontal, 24)
            }

            Spacer()

            Image(systemName: "waveform.badge.mic")
                .font(.system(size: 40))
                .foregroundStyle(.secondary)

            Text("No History Entries Yet")
                .font(.title3.weight(.semibold))

            Text("Press \(appModel.preferences.globalShortcut.displayLabel) anywhere on macOS to start a Dictation Session. Your Structured Output will be inserted at the cursor and saved here automatically.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 420)

            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var apiKeyBanner: some View {
        HStack(spacing: 10) {
            Image(systemName: "key.fill")
                .foregroundStyle(.orange)
            Text("GEMINI_API_KEY is not configured. Copy apple/Secrets.xcconfig.example to apple/Secrets.xcconfig and rebuild to enable Gemini structuring.")
                .font(.caption)
                .foregroundStyle(.primary)
            Spacer()
        }
        .padding(10)
        .background(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .fill(Color.orange.opacity(0.12))
                .overlay(
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .strokeBorder(Color.orange.opacity(0.35), lineWidth: 1)
                )
        )
    }
}
