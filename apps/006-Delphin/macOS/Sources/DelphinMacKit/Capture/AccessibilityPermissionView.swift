import AppKit
import SwiftUI

/// Displays live macOS Accessibility permission status and guides first-launch users
/// to grant permission in System Settings → Privacy & Security → Accessibility.
public struct AccessibilityPermissionView: View {
    public enum PresentationStyle: Sendable {
        case full
        case banner
    }

    public static let accessibilitySettingsURL = URL(
        string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
    )!

    private let coordinator: WordCaptureCoordinator
    private let style: PresentationStyle
    private let openSystemSettings: () -> Void

    public init(
        coordinator: WordCaptureCoordinator,
        style: PresentationStyle = .full,
        openSystemSettings: @escaping () -> Void = {
            NSWorkspace.shared.open(AccessibilityPermissionView.accessibilitySettingsURL)
        }
    ) {
        self.coordinator = coordinator
        self.style = style
        self.openSystemSettings = openSystemSettings
    }

    public var body: some View {
        Group {
            switch style {
            case .full:
                fullCard
            case .banner:
                compactBanner
            }
        }
        .onAppear {
            coordinator.refreshAccessibilityPermission()
        }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            coordinator.refreshAccessibilityPermission()
        }
    }

    private var fullCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: coordinator.isAccessibilityGranted ? "checkmark.shield.fill" : "exclamationmark.shield.fill")
                    .foregroundStyle(coordinator.isAccessibilityGranted ? .green : .orange)
                    .font(.title3)

                VStack(alignment: .leading, spacing: 2) {
                    Text(coordinator.isAccessibilityGranted ? "已授權 macOS 輔助使用權限" : "需要 macOS 輔助使用權限")
                        .font(.headline)
                    Text(
                        coordinator.isAccessibilityGranted
                            ? "Option + 懸停取詞與反白 + Option 全域查詞已就緒。"
                            : "請開啟「系統設定 → 隱私權與安全性 → 輔助使用」並勾選 Delphin，以啟用全系統無干擾取詞。"
                    )
                    .font(.caption)
                    .foregroundStyle(.secondary)
                }

                Spacer()

                Button {
                    coordinator.refreshAccessibilityPermission()
                } label: {
                    Image(systemName: "arrow.clockwise")
                }
                .buttonStyle(.borderless)
                .help("重新檢查權限狀態")
            }

            if !coordinator.isAccessibilityGranted {
                HStack(spacing: 8) {
                    Button("請求系統授權") {
                        coordinator.requestAccessibilityPermission()
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)

                    Button("開啟系統設定 → 輔助使用") {
                        openSystemSettings()
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
            }
        }
        .padding(.vertical, 4)
    }

    private var compactBanner: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("需要「輔助使用」權限以啟用全域取詞", systemImage: "exclamationmark.triangle.fill")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.orange)
            HStack(spacing: 6) {
                Button("前往設定授權") {
                    coordinator.requestAccessibilityPermission()
                    openSystemSettings()
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.mini)

                Button("重檢") {
                    coordinator.refreshAccessibilityPermission()
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)
            }
        }
        .padding(8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
    }
}
