import AppKit
import SwiftUI

/// Menu Bar popover content for quick word lookup, opening the main window, and triggering OCR.
public struct MenuBarContentView: View {
    @Environment(\.colorScheme) private var systemColorScheme
    private let container: DelphinAppContainer
    private let onOpenMainWindow: () -> Void
    private let onQuit: () -> Void

    @State private var quickQuery: String = ""

    public init(
        container: DelphinAppContainer,
        onOpenMainWindow: @escaping () -> Void,
        onQuit: @escaping () -> Void
    ) {
        self.container = container
        self.onOpenMainWindow = onOpenMainWindow
        self.onQuit = onQuit
    }

    private var palette: DelphinThemePalette {
        container.settingsStore.themePreference.resolvedPalette(for: systemColorScheme)
    }

    public var body: some View {
        let p = palette
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                HStack(spacing: 7) {
                    DelphinAppIconMark(size: 22, isDark: p.isDark)
                    Text("Delphin")
                        .font(.headline.bold())
                        .foregroundStyle(p.primaryText)
                }
                Spacer()
                Text("待複習 \(container.flashcardReviewViewModel.stats.dueCount)")
                    .font(.caption2.weight(.semibold))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(p.badgeBackground, in: Capsule())
                    .foregroundStyle(p.badgeForeground)
            }

            if !container.captureCoordinator.isAccessibilityGranted {
                AccessibilityPermissionView(
                    coordinator: container.captureCoordinator,
                    style: .banner
                )
            }

            HStack(spacing: 6) {
                TextField("輸入英文單字或片語查詢…", text: $quickQuery)
                    .textFieldStyle(.plain)
                    .font(.callout)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(p.elevatedBackground, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(p.border, lineWidth: 1))
                    .onSubmit {
                        triggerQuickLookup()
                    }
                Button {
                    triggerQuickLookup()
                } label: {
                    Text("查詞")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(p.accentForeground)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(p.accent, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                }
                .buttonStyle(.plain)
                .disabled(quickQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .opacity(quickQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? 0.5 : 1)
            }

            Rectangle()
                .fill(p.border)
                .frame(height: 1)

            Button {
                onOpenMainWindow()
            } label: {
                Label("開啟 Delphin 主視窗", systemImage: "macwindow")
                    .font(.subheadline)
                    .foregroundStyle(p.primaryText)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 3)
            }
            .buttonStyle(.plain)

            Button {
                container.onTriggerRegionOCR?()
            } label: {
                HStack {
                    Label("區域截圖 OCR", systemImage: "viewfinder")
                        .font(.subheadline)
                        .foregroundStyle(p.primaryText)
                    Spacer()
                    Text(container.settingsStore.ocrShortcut)
                        .font(.caption.monospaced())
                        .foregroundStyle(p.subtleText)
                }
                .padding(.vertical, 3)
            }
            .buttonStyle(.plain)
            .disabled(container.onTriggerRegionOCR == nil)

            Rectangle()
                .fill(p.border)
                .frame(height: 1)

            Button(role: .destructive) {
                onQuit()
            } label: {
                Label("結束 Delphin", systemImage: "power")
                    .font(.subheadline)
                    .foregroundStyle(p.ratingAgainForeground)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 2)
            }
            .buttonStyle(.plain)
        }
        .padding(14)
        .frame(width: 290)
        .background(p.cardBackground)
        .preferredColorScheme(container.settingsStore.themePreference.preferredColorScheme)
        .onExitCommand {
            NSApp.keyWindow?.close()
        }
        .onAppear {
            container.flashcardReviewViewModel.refresh()
            container.captureCoordinator.refreshAccessibilityPermission()
        }
    }

    private func triggerQuickLookup() {
        let query = quickQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return }
        let anchor = NSEvent.mouseLocation
        quickQuery = ""
        Task {
            await container.lookupCoordinator.present(
                query: query,
                contextSentence: nil,
                sourceApp: Bundle.main.bundleIdentifier,
                at: anchor,
                ignoreBlacklist: true
            )
        }
    }
}
