import AppKit
import SwiftUI

/// Menu Bar popover content for quick word lookup, opening the main window, and triggering OCR.
public struct MenuBarContentView: View {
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

    public var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Delphin", systemImage: "character.book.closed.fill")
                    .font(.headline)
                Spacer()
                Text("待複習 \(container.flashcardReviewViewModel.stats.dueCount)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            if !container.captureCoordinator.isAccessibilityGranted {
                AccessibilityPermissionView(
                    coordinator: container.captureCoordinator,
                    style: .banner
                )
            }

            HStack(spacing: 6) {
                TextField("輸入英文單字或片語查詢…", text: $quickQuery)
                    .textFieldStyle(.roundedBorder)
                    .onSubmit {
                        triggerQuickLookup()
                    }
                Button("查詞") {
                    triggerQuickLookup()
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
                .disabled(quickQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }

            Divider()

            Button {
                onOpenMainWindow()
            } label: {
                Label("開啟 Delphin 主視窗", systemImage: "macwindow")
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(.plain)

            Button {
                container.onTriggerRegionOCR?()
            } label: {
                HStack {
                    Label("區域截圖 OCR", systemImage: "viewfinder")
                    Spacer()
                    Text(container.settingsStore.ocrShortcut)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            .buttonStyle(.plain)
            .disabled(container.onTriggerRegionOCR == nil)

            Divider()

            Button(role: .destructive) {
                onQuit()
            } label: {
                Label("結束 Delphin", systemImage: "power")
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(.plain)
        }
        .padding(12)
        .frame(width: 280)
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
