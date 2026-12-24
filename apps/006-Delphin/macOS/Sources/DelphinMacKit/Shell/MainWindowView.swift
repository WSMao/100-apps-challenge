import AppKit
import SwiftUI

/// Sidebar navigation tabs for the standalone Delphin macOS Main Window.
public enum MainWindowTab: String, CaseIterable, Identifiable, Sendable {
    case review
    case customDictionary
    case flashcards
    case history
    case settings

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .review: return "FSRS 複習"
        case .customDictionary: return "自建詞庫"
        case .flashcards: return "生字本"
        case .history: return "查詢紀錄"
        case .settings: return "設定與黑名單"
        }
    }

    public var systemImage: String {
        switch self {
        case .review: return "bolt.fill"
        case .customDictionary: return "books.vertical.fill"
        case .flashcards: return "rectangle.stack.fill"
        case .history: return "clock.arrow.circlepath"
        case .settings: return "gearshape.fill"
        }
    }
}

/// Standalone Main Window providing FSRS Review, Custom Dictionary CRUD, Flashcards, Lookup History, and Settings.
public struct MainWindowView: View {
    @Environment(\.colorScheme) private var systemColorScheme
    private let container: DelphinAppContainer
    @State private var selectedTab: MainWindowTab = .review

    public init(container: DelphinAppContainer) {
        self.container = container
    }

    private var palette: DelphinThemePalette {
        container.settingsStore.themePreference.resolvedPalette(for: systemColorScheme)
    }

    public var body: some View {
        let p = palette
        HStack(spacing: 0) {
            sidebar(palette: p)
                .frame(width: 224)

            Rectangle()
                .fill(p.border)
                .frame(width: 1)

            detailContent
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(p.cardBackground)
        }
        .background(p.cardBackground)
        .environment(\.delphinPalette, p)
        .preferredColorScheme(container.settingsStore.themePreference.preferredColorScheme)
        .frame(minWidth: 840, minHeight: 560)
        .onAppear {
            container.flashcardReviewViewModel.refresh()
            Task { await container.customDictionaryViewModel.refresh() }
        }
    }

    private func sidebar(palette p: DelphinThemePalette) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            // Branding & iCloud Sync Indicator
            HStack(spacing: 10) {
                DelphinAppIconMark(size: 30, isDark: p.isDark)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Delphin")
                        .font(.headline.bold())
                        .foregroundStyle(p.primaryText)
                    Text(container.isCloudSyncEnabled ? "iCloud 同步中 ✓" : "本機儲存模式")
                        .font(.caption2)
                        .foregroundStyle(p.subtleText)
                }
            }
            .padding(.horizontal, 8)
            .padding(.top, 4)

            // Navigation Pills
            VStack(spacing: 4) {
                ForEach(MainWindowTab.allCases) { tab in
                    sidebarRow(tab: tab, palette: p)
                }
            }

            Spacer()

            // Bottom Daily Progress Card
            dailyProgressCard(palette: p)
        }
        .padding(14)
        .frame(maxHeight: .infinity)
        .background(p.sidebarBackground)
    }

    private func sidebarRow(tab: MainWindowTab, palette p: DelphinThemePalette) -> some View {
        let isSelected = selectedTab == tab
        return Button {
            selectedTab = tab
        } label: {
            HStack(spacing: 8) {
                Image(systemName: tab.systemImage)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(isSelected ? p.accent : p.secondaryText)
                    .frame(width: 16)

                Text(tab.title)
                    .font(.subheadline.weight(isSelected ? .semibold : .medium))
                    .foregroundStyle(isSelected ? p.accent : p.secondaryText)

                Spacer()

                if let badge = badgeText(for: tab) {
                    Text(badge)
                        .font(.caption2.monospacedDigit().weight(.semibold))
                        .padding(.horizontal, 7)
                        .padding(.vertical, 2)
                        .background(
                            tab == .review && container.flashcardReviewViewModel.stats.dueCount > 0
                                ? p.accent
                                : Color.clear,
                            in: Capsule()
                        )
                        .foregroundStyle(
                            tab == .review && container.flashcardReviewViewModel.stats.dueCount > 0
                                ? p.accentForeground
                                : p.subtleText
                        )
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .background(
                isSelected ? p.accentSoft : Color.clear,
                in: RoundedRectangle(cornerRadius: 12, style: .continuous)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func badgeText(for tab: MainWindowTab) -> String? {
        switch tab {
        case .review:
            let due = container.flashcardReviewViewModel.stats.dueCount
            return due > 0 ? "\(due)" : nil
        case .customDictionary:
            let count = container.customDictionaryViewModel.entries.count
            return count > 0 ? "\(count)" : nil
        case .flashcards:
            let total = container.flashcardReviewViewModel.stats.totalCount
            return total > 0 ? "\(total)" : nil
        case .history, .settings:
            return nil
        }
    }

    private func dailyProgressCard(palette p: DelphinThemePalette) -> some View {
        let stats = container.flashcardReviewViewModel.stats
        let target = max(stats.reviewedTodayCount + stats.dueCount, 15)
        let progress = min(1.0, Double(stats.reviewedTodayCount) / Double(max(target, 1)))
        let retentionPercent = Int((stats.retentionRate * 100).rounded())

        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("今日進度")
                    .font(.caption)
                    .foregroundStyle(p.secondaryText)
                Spacer()
                Text("\(stats.reviewedTodayCount) / \(target)")
                    .font(.caption.monospacedDigit().weight(.semibold))
                    .foregroundStyle(p.primaryText)
            }

            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule()
                        .fill(p.border)
                        .frame(height: 6)
                    Capsule()
                        .fill(p.accent)
                        .frame(width: max(6, geo.size.width * progress), height: 6)
                }
            }
            .frame(height: 6)

            Text("記憶留存率 \(retentionPercent)% · 已精通 \(stats.masteredCount) 字")
                .font(.caption2)
                .foregroundStyle(p.subtleText)
                .lineLimit(1)
        }
        .padding(12)
        .background(p.elevatedBackground, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(p.border, lineWidth: 1)
        )
    }

    @ViewBuilder
    private var detailContent: some View {
        switch selectedTab {
        case .review:
            FSRSReviewView(viewModel: container.flashcardReviewViewModel)
        case .customDictionary:
            CustomDictionaryView(viewModel: container.customDictionaryViewModel)
        case .flashcards:
            FlashcardsBrowserView(viewModel: container.flashcardReviewViewModel)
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
}
