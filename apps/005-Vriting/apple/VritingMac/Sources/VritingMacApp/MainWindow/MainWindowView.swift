import CoreKit
import SwiftUI

public enum MainWindowTab: String, CaseIterable, Identifiable {
    case history = "History"
    case dictionary = "Dictionary"
    case settings = "Settings"

    public var id: String { rawValue }

    public var systemImage: String {
        switch self {
        case .history: return "clock.arrow.circlepath"
        case .dictionary: return "character.book.closed"
        case .settings: return "slider.horizontal.3"
        }
    }
}

public struct MainWindowView: View {
    @ObservedObject private var appModel: VritingAppModel
    @State private var selectedTab: MainWindowTab = .history

    public init(appModel: VritingAppModel) {
        self.appModel = appModel
    }

    public var body: some View {
        VStack(spacing: 0) {
            headerBar
            Divider()

            switch selectedTab {
            case .history:
                HistoryListView(appModel: appModel)
            case .dictionary:
                DictionaryView(appModel: appModel)
            case .settings:
                SettingsView(appModel: appModel)
            }
        }
        .frame(minWidth: 680, minHeight: 500)
        .background(Color(nsColor: .windowBackgroundColor))
    }

    private var headerBar: some View {
        HStack(spacing: 14) {
            HStack(spacing: 8) {
                Image(systemName: appModel.menuBarPresentation.symbolName)
                    .font(.title3)
                    .foregroundStyle(statusColor)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Vriting")
                        .font(.headline)
                    Text("\(appModel.menuBarPresentation.statusTitle) • Active Prompt: \(appModel.activePrompt.name)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }

            Spacer()

            Picker("", selection: $selectedTab) {
                ForEach(MainWindowTab.allCases) { tab in
                    Label(tab.rawValue, systemImage: tab.systemImage)
                        .tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .frame(width: 290)
            .accessibilityIdentifier("main-window-tab-picker")

            Button {
                Task { await appModel.toggleDictationSession() }
            } label: {
                Label(
                    appModel.sessionState.isRecording ? "Stop" : "Dictate (\(appModel.preferences.globalShortcut.displayLabel))",
                    systemImage: appModel.sessionState.isRecording ? "stop.fill" : "mic.fill"
                )
            }
            .buttonStyle(.borderedProminent)
            .tint(appModel.sessionState.isRecording ? .red : .accentColor)
            .disabled(appModel.sessionState.isProcessing)
            .accessibilityIdentifier("main-window-dictate-button")
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 12)
    }

    private var statusColor: Color {
        switch appModel.sessionState {
        case .recording: return .red
        case .processing: return .blue
        case .completed: return .green
        case .noSpeechDetected: return .secondary
        case .failed: return .orange
        case .idle: return .accentColor
        }
    }
}
