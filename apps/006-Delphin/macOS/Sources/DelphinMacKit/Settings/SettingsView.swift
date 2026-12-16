import SwiftUI

/// Main Window Settings tab for App Blacklist, global shortcuts, and Cloud Proxy configuration.
public struct SettingsView: View {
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
        Form {
            if let captureCoordinator {
                Section("輔助使用權限與全域取詞") {
                    AccessibilityPermissionView(coordinator: captureCoordinator)
                }
            }

            Section("快捷鍵設定") {
                LabeledContent("全域取詞快捷鍵") {
                    TextField("⌥ + Hover / ⌥⌘D", text: $settingsStore.globalLookupShortcut)
                        .textFieldStyle(.roundedBorder)
                        .frame(width: 220)
                }
                LabeledContent("區域截圖 OCR 快捷鍵") {
                    TextField("⌥⇧O", text: $settingsStore.ocrShortcut)
                        .textFieldStyle(.roundedBorder)
                        .frame(width: 220)
                }
            }

            Section("App 黑名單（停用自動懸停取詞）") {
                HStack {
                    TextField("輸入 Bundle Identifier（例：com.apple.Terminal）", text: $newBundleID)
                        .textFieldStyle(.roundedBorder)
                    Button("加入黑名單") {
                        settingsStore.addToBlacklist(newBundleID)
                        newBundleID = ""
                    }
                    .disabled(newBundleID.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }

                if settingsStore.sortedAppBlacklist.isEmpty {
                    Text("目前黑名單為空")
                        .font(.callout)
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(settingsStore.sortedAppBlacklist, id: \.self) { bundleID in
                        HStack {
                            Text(bundleID)
                                .font(.body.monospaced())
                            Spacer()
                            Button(role: .destructive) {
                                settingsStore.removeFromBlacklist(bundleID)
                            } label: {
                                Image(systemName: "minus.circle")
                            }
                            .buttonStyle(.borderless)
                        }
                    }
                }
            }

            Section("雲端字典快取代理 (Cloudflare Workers)") {
                TextField("https://delphin-proxy.example.workers.dev", text: $settingsStore.cloudProxyURLString)
                    .textFieldStyle(.roundedBorder)
                    .onChange(of: settingsStore.cloudProxyURLString) { _, _ in
                        onProxyURLChanged(settingsStore.cloudProxyURL)
                    }
                Text("留空時僅使用自建詞庫與內建離線 SQLite 詞庫（< 50ms 毫秒級離線查詞）。")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Section {
                HStack {
                    Spacer()
                    Button("恢復預設設定", role: .destructive) {
                        settingsStore.resetToDefaults()
                        onProxyURLChanged(settingsStore.cloudProxyURL)
                    }
                }
            }
        }
        .formStyle(.grouped)
    }
}
