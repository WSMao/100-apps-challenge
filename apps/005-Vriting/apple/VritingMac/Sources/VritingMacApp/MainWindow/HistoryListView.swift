import CoreKit
import SwiftUI

public struct HistoryListView: View {
    @ObservedObject private var appModel: VritingAppModel

    public init(appModel: VritingAppModel) {
        self.appModel = appModel
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                modeFilterControl
                Spacer()
            }

            if !appModel.isAPIKeyConfigured {
                apiKeyBanner
            }

            if appModel.filteredHistoryEntries.isEmpty {
                emptyState
            } else {
                ScrollView {
                    LazyVStack(spacing: 10) {
                        ForEach(appModel.filteredHistoryEntries) { entry in
                            HistoryEntryRowView(entry: entry, appModel: appModel)
                        }
                    }
                }
                .accessibilityIdentifier("history-entries-list")
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var modeFilterControl: some View {
        HStack(spacing: 2) {
            ForEach(HistoryModeFilter.allCases) { filter in
                let isSelected = appModel.historyModeFilter == filter
                Button {
                    appModel.historyModeFilter = filter
                } label: {
                    Text(filter.displayLabel)
                        .font(.caption.weight(.medium))
                        .padding(.horizontal, 11)
                        .padding(.vertical, 5)
                        .background(
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .fill(isSelected ? Color.accentColor : Color.clear)
                        )
                        .foregroundStyle(isSelected ? Color.white : Color.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("history-filter-\(filter.rawValue)")
            }
        }
        .padding(3)
        .background(
            RoundedRectangle(cornerRadius: 9, style: .continuous)
                .fill(Color.secondary.opacity(0.08))
                .overlay(
                    RoundedRectangle(cornerRadius: 9, style: .continuous)
                        .strokeBorder(Color.secondary.opacity(0.18), lineWidth: 1)
                )
        )
        .accessibilityIdentifier("history-mode-filter-bar")
    }

    private var emptyState: some View {
        VStack(spacing: 12) {
            Spacer()

            Image(systemName: emptyStateSymbolName)
                .font(.system(size: 36))
                .foregroundStyle(.secondary)

            Text(emptyStateTitle)
                .font(.headline)

            Text(emptyStateSubtitle)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 420)

            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityIdentifier("history-empty-state")
    }

    private var emptyStateSymbolName: String {
        switch appModel.historyModeFilter {
        case .all:
            return "waveform.badge.mic"
        case .dictate:
            return "mic.fill"
        case .translate:
            return "globe"
        case .askAI:
            return "sparkles"
        }
    }

    private var emptyStateTitle: String {
        switch appModel.historyModeFilter {
        case .all:
            return "No History Entries Yet"
        case .dictate:
            return "No Dictate Entries Yet"
        case .translate:
            return "No Translate Entries Yet"
        case .askAI:
            return "No Ask AI Entries Yet"
        }
    }

    private var emptyStateSubtitle: String {
        switch appModel.historyModeFilter {
        case .all:
            return "Press \(appModel.preferences.shortcut(for: .dictate).displayLabel) to Dictate, \(appModel.preferences.shortcut(for: .translate).displayLabel) to Translate, or \(appModel.preferences.shortcut(for: .askAI).displayLabel) to Ask AI. Sessions are saved here automatically."
        case .dictate:
            return "Press \(appModel.preferences.shortcut(for: .dictate).displayLabel) anywhere on macOS to start a Dictate session."
        case .translate:
            return "Press \(appModel.preferences.shortcut(for: .translate).displayLabel) anywhere on macOS to translate speech into \(appModel.preferences.translationTargetLanguage.displayName)."
        case .askAI:
            return "Press \(appModel.preferences.shortcut(for: .askAI).displayLabel) anywhere on macOS to ask AI with live Google Search grounding."
        }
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
