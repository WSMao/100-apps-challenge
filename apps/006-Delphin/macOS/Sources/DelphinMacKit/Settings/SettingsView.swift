import SwiftUI

/// Main Window Settings tab for Appearance (Ocean Mist / Midnight Ray / System),
/// App Blacklist, global shortcuts, and Cloud Proxy configuration.
public struct SettingsView: View {
    @Environment(\.delphinPalette) private var palette
    @Bindable private var settingsStore: DelphinSettingsStore
    private let captureCoordinator: WordCaptureCoordinator?
    private let onProxyURLChanged: (URL?) -> Void

    @State private var newBundleID: String = ""

    public init(
        settingsStore: DelphinSettingsStore,
        captureCoordinator: WordCaptureCoordinator? = nil,
        onProxyURLChanged: @escaping (URL?) -> Void = { _ in }
    ) {
        self.settingsStore = settingsStore
        self.captureCoordinator = captureCoordinator
        self.onProxyURLChanged = onProxyURLChanged
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                header

                // Appearance / Theme Card Selector
                settingsCard(
                    title: "介面風格（Ocean Mist / Midnight Ray）",
                    subtitle: "即時套用於主視窗與浮動查詞彈卡"
                ) {
                    HStack(spacing: 12) {
                        ForEach(DelphinThemePreference.allCases) { preference in
                            themeOptionCard(preference)
                        }
                    }
                }

                if let captureCoordinator {
                    settingsCard(
                        title: "輔助使用權限與全域取詞",
                        subtitle: "開啟後即可在任意閱讀軟體按住 ⌥ Option 懸停或反白查詞"
                    ) {
                        AccessibilityPermissionView(coordinator: captureCoordinator)
                    }
                }

                settingsCard(
                    title: "快捷鍵設定",
                    subtitle: "自訂全域查詞與區域截圖 OCR 快捷鍵"
                ) {
                    VStack(spacing: 12) {
                        HStack {
                            Text("全域取詞快捷鍵")
                                .font(.subheadline)
                                .foregroundStyle(palette.primaryText)
                            Spacer()
                            TextField("⌥ + Hover / ⌥⌘D", text: $settingsStore.globalLookupShortcut)
                                .textFieldStyle(.plain)
                                .font(.callout.monospaced())
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .frame(width: 220)
                                .background(palette.cardBackground, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(palette.border, lineWidth: 1))
                        }

                        HStack {
                            Text("區域截圖 OCR 快捷鍵")
                                .font(.subheadline)
                                .foregroundStyle(palette.primaryText)
                            Spacer()
                            TextField("⌥⇧O", text: $settingsStore.ocrShortcut)
                                .textFieldStyle(.plain)
                                .font(.callout.monospaced())
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .frame(width: 220)
                                .background(palette.cardBackground, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(palette.border, lineWidth: 1))
                        }
                    }
                }

                settingsCard(
                    title: "App 黑名單（停用自動懸停取詞）",
                    subtitle: "在終端機或 IDE 中自動暫停懸停取詞，避免干擾開發"
                ) {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(spacing: 8) {
                            TextField("輸入 Bundle Identifier（例：com.apple.Terminal）", text: $newBundleID)
                                .textFieldStyle(.plain)
                                .font(.callout)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 7)
                                .background(palette.cardBackground, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(palette.border, lineWidth: 1))

                            Button {
                                settingsStore.addToBlacklist(newBundleID)
                                newBundleID = ""
                            } label: {
                                Text("加入黑名單")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(palette.accentForeground)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 7)
                                    .background(palette.accent, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                            }
                            .buttonStyle(.plain)
                            .disabled(newBundleID.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                            .opacity(newBundleID.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? 0.5 : 1)
                        }

                        if settingsStore.sortedAppBlacklist.isEmpty {
                            Text("目前黑名單為空")
                                .font(.callout)
                                .foregroundStyle(palette.subtleText)
                        } else {
                            VStack(spacing: 6) {
                                ForEach(settingsStore.sortedAppBlacklist, id: \.self) { bundleID in
                                    HStack {
                                        Text(bundleID)
                                            .font(.callout.monospaced())
                                            .foregroundStyle(palette.primaryText)
                                        Spacer()
                                        Button {
                                            settingsStore.removeFromBlacklist(bundleID)
                                        } label: {
                                            Image(systemName: "minus.circle.fill")
                                                .foregroundStyle(palette.subtleText)
                                        }
                                        .buttonStyle(.plain)
                                    }
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 6)
                                    .background(palette.cardBackground, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                                    .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(palette.border, lineWidth: 1))
                                }
                            }
                        }
                    }
                }

                settingsCard(
                    title: "雲端字典快取代理 (Cloudflare Workers)",
                    subtitle: "留空時僅使用自建詞庫與內建離線 SQLite 詞庫（< 50ms 毫秒級離線查詞）"
                ) {
                    TextField("https://delphin-proxy.example.workers.dev", text: $settingsStore.cloudProxyURLString)
                        .textFieldStyle(.plain)
                        .font(.callout.monospaced())
                        .padding(.horizontal, 10)
                        .padding(.vertical, 7)
                        .background(palette.cardBackground, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(palette.border, lineWidth: 1))
                        .onChange(of: settingsStore.cloudProxyURLString) { _, _ in
                            onProxyURLChanged(settingsStore.cloudProxyURL)
                        }
                }

                HStack {
                    Spacer()
                    Button {
                        settingsStore.resetToDefaults()
                        onProxyURLChanged(settingsStore.cloudProxyURL)
                    } label: {
                        Text("恢復預設設定")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.ratingAgainForeground)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(palette.ratingAgainBackground, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 10, style: .continuous)
                                    .strokeBorder(palette.ratingAgainBorder, lineWidth: 1)
                            )
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(24)
        }
        .background(palette.cardBackground)
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("設定與黑名單")
                .font(.title2.bold())
                .foregroundStyle(palette.primaryText)
            Text("管理視覺主題、全域快捷鍵、App 黑名單與雲端代理設定")
                .font(.caption)
                .foregroundStyle(palette.subtleText)
        }
    }

    private func themeOptionCard(_ preference: DelphinThemePreference) -> some View {
        let isSelected = settingsStore.themePreference == preference
        return Button {
            settingsStore.themePreference = preference
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(preference.displayName)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(palette.primaryText)
                    Spacer()
                    themeSwatches(for: preference)
                }

                Text(preference.subtitle)
                    .font(.caption2)
                    .foregroundStyle(palette.subtleText)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                isSelected ? palette.accentSoft : palette.cardBackground,
                in: RoundedRectangle(cornerRadius: 12, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(isSelected ? palette.accent : palette.border, lineWidth: isSelected ? 2 : 1)
            )
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func themeSwatches(for preference: DelphinThemePreference) -> some View {
        switch preference {
        case .system:
            HStack(spacing: 4) {
                Circle()
                    .fill(DelphinThemePalette.oceanMist.canvasBackground)
                    .frame(width: 12, height: 12)
                    .overlay(Circle().strokeBorder(DelphinThemePalette.oceanMist.accent, lineWidth: 1))
                Circle()
                    .fill(DelphinThemePalette.midnightRay.cardBackground)
                    .frame(width: 12, height: 12)
                    .overlay(Circle().strokeBorder(DelphinThemePalette.midnightRay.accent, lineWidth: 1))
            }
        case .oceanMist:
            HStack(spacing: 4) {
                Circle()
                    .fill(DelphinThemePalette.oceanMist.canvasBackground)
                    .frame(width: 12, height: 12)
                    .overlay(Circle().strokeBorder(DelphinThemePalette.oceanMist.border, lineWidth: 1))
                Circle()
                    .fill(DelphinThemePalette.oceanMist.accent)
                    .frame(width: 12, height: 12)
            }
        case .midnightRay:
            HStack(spacing: 4) {
                Circle()
                    .fill(DelphinThemePalette.midnightRay.cardBackground)
                    .frame(width: 12, height: 12)
                    .overlay(Circle().strokeBorder(DelphinThemePalette.midnightRay.border, lineWidth: 1))
                Circle()
                    .fill(DelphinThemePalette.midnightRay.accent)
                    .frame(width: 12, height: 12)
            }
        }
    }

    private func settingsCard<Content: View>(
        title: String,
        subtitle: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.headline)
                    .foregroundStyle(palette.primaryText)
                Text(subtitle)
                    .font(.caption)
                    .foregroundStyle(palette.subtleText)
            }
            content()
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(palette.elevatedBackground, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(palette.border, lineWidth: 1)
        )
    }
}
