import SwiftData
import SwiftUI
import DelphinCore

/// Root iOS 18+ TabView shell launching directly into the app with zero login screens.
/// Syncs automatically via the user's system Apple ID iCloud Private Database.
public struct DelphinIOSRootView: View {
    @Bindable private var environment: DelphinIOSEnvironment
    @Environment(\.scenePhase) private var scenePhase

    public init(environment: DelphinIOSEnvironment) {
        self.environment = environment
    }

    public var body: some View {
        TabView(selection: $environment.selectedTab) {
            IOSLookupView(viewModel: environment.lookupViewModel) {
                environment.refreshReviewQueue()
            }
            .tabItem {
                Label("查詞", systemImage: "magnifyingglass")
            }
            .tag(DelphinIOSTab.lookup)

            IOSReaderView(
                pdfViewModel: environment.pdfReaderViewModel,
                webViewModel: environment.webReaderViewModel,
                photoOCRCoordinator: environment.photoOCRCoordinator,
                lookupViewModel: environment.lookupViewModel,
                onFlashcardSaved: {
                    environment.refreshReviewQueue()
                }
            )
            .tabItem {
                Label("閱讀", systemImage: "book.pages")
            }
            .tag(DelphinIOSTab.reader)

            IOSReviewView(viewModel: environment.reviewViewModel)
                .tabItem {
                    Label("複習", systemImage: "rectangle.stack")
                }
                .badge(environment.reviewViewModel.stats.dueCount)
                .tag(DelphinIOSTab.review)

            IOSCustomDictionaryView(viewModel: environment.customDictionaryViewModel)
                .tabItem {
                    Label("自建詞庫", systemImage: "text.book.closed")
                }
                .tag(DelphinIOSTab.customDictionary)
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            VStack(spacing: 0) {
                SyncStatusBannerView(monitor: environment.syncStatusMonitor)

                if let clipboardCandidate = environment.clipboardMonitor.candidate {
                    ClipboardBannerView(
                        candidate: clipboardCandidate,
                        onLookup: {
                            if let request = environment.clipboardMonitor.acceptCandidate() {
                                Task { await environment.handleCapture(request) }
                            }
                        },
                        onDismiss: {
                            environment.clipboardMonitor.dismissCandidate()
                        }
                    )
                }
            }
        }
        .modelContainer(environment.modelContainer)
        .task {
            await environment.syncStatusMonitor.refreshAccountStatus()
            environment.refreshReviewQueue()
            environment.clipboardMonitor.checkClipboard()
            await environment.consumePendingHandoffIfNeeded()
        }
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase == .active {
                environment.clipboardMonitor.checkClipboard()
                Task {
                    await environment.consumePendingHandoffIfNeeded()
                }
            }
        }
        .onChange(of: environment.selectedTab) { _, newTab in
            if newTab == .review {
                environment.refreshReviewQueue()
            }
        }
    }
}

/// Alias matching the iOS App entrypoint naming convention.
public typealias DelphinIOSAppView = DelphinIOSRootView

/// Subtle non-blocking iCloud sync status indicator shown only when actively syncing or reporting an issue.
private struct SyncStatusBannerView: View {
    let monitor: SyncStatusMonitor

    var body: some View {
        switch monitor.status {
        case .idle, .synced:
            EmptyView()
        case .syncing:
            HStack(spacing: 6) {
                ProgressView()
                    .controlSize(.mini)
                Text("iCloud 同步中…")
                    .font(.caption)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .frame(maxWidth: .infinity)
            .background(.ultraThinMaterial)
        case .unavailable(let reason):
            Label(reason, systemImage: "icloud.slash")
                .font(.caption)
                .foregroundStyle(.secondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity)
                .background(.ultraThinMaterial)
        case .error(let message):
            Label("同步異常：\(message)", systemImage: "exclamationmark.icloud")
                .font(.caption)
                .foregroundStyle(.orange)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity)
                .background(.ultraThinMaterial)
        }
    }
}
