import AppKit
import SwiftUI

/// Sidebar navigation tabs for the standalone Delphin macOS Main Window.
public enum MainWindowTab: String, CaseIterable, Identifiable, Sendable {
    case flashcards
    case review
    case customDictionary
    case history
    case settings

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .flashcards: return "生字本"
        case .review: return "FSRS 複習"
        case .customDictionary: return "自建詞庫"
        case .history: return "查詢紀錄"
        case .settings: return "設定"
        }
    }

    public var systemImage: String {
        switch self {
        case .flashcards: return "rectangle.stack"
        case .review: return "brain.head.profile"
        case .customDictionary: return "book.closed"
        case .history: return "clock.arrow.circlepath"
        case .settings: return "gearshape"
        }
    }
}

/// Standalone Main Window providing Flashcards, FSRS Review, Custom Dictionary CRUD, Lookup History, and Settings.
public struct MainWindowView: View {
    private let container: DelphinAppContainer
    @State private var selectedTab: MainWindowTab = .flashcards

    public init(container: DelphinAppContainer) {
        self.container = container
    }

    public var body: some View {
        NavigationSplitView {
            List(MainWindowTab.allCases, selection: $selectedTab) { tab in
                Label {
                    HStack {
                        Text(tab.title)
                        Spacer()
                        if tab == .review, container.flashcardReviewViewModel.stats.dueCount > 0 {
                            Text("\(container.flashcardReviewViewModel.stats.dueCount)")
                                .font(.caption2.monospacedDigit().weight(.semibold))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 1)
                                .background(Color.accentColor.opacity(0.18), in: Capsule())
                        }
                    }
                } icon: {
                    Image(systemName: tab.systemImage)
                }
                .tag(tab)
            }
            .navigationSplitViewColumnWidth(min: 170, ideal: 200, max: 240)
            .listStyle(.sidebar)
        } detail: {
            switch selectedTab {
            case .flashcards:
                FlashcardsBrowserView(viewModel: container.flashcardReviewViewModel)
            case .review:
                FSRSReviewView(viewModel: container.flashcardReviewViewModel)
            case .customDictionary:
                CustomDictionaryView(viewModel: container.customDictionaryViewModel)
            case .history:
                LookupHistoryView(viewModel: container.lookupViewModel) { record in
                    Task {
                        await container.lookupCoordinator.present(
                            query: record.resolvedWord ?? record.query,
                            contextSentence: record.contextSentence,
                            sourceApp: record.sourceApp,
                            at: NSEvent.mouseLocation,
                            ignoreBlacklist: true
                        )
                    }
                }
            case .settings:
                SettingsView(
                    settingsStore: container.settingsStore,
                    captureCoordinator: container.captureCoordinator
                ) { newProxyURL in
                    container.rebuildDictionaryPipeline(proxyURL: newProxyURL)
                }
            }
        }
        .frame(minWidth: 780, minHeight: 520)
        .onAppear {
            container.flashcardReviewViewModel.refresh()
        }
    }
}
