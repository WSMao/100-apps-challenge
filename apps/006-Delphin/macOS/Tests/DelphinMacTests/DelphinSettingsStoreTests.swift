import Foundation
import Testing
import DelphinCore
@testable import DelphinMacKit

@Suite("DelphinSettingsStore")
@MainActor
struct DelphinSettingsStoreTests {

    private func makeIsolatedDefaults() -> (UserDefaults, String) {
        let suiteName = "com.wsmao.delphin.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        return (defaults, suiteName)
    }

    @Test("Initializes with default developer apps in blacklist and default shortcuts")
    func initializesWithDefaults() {
        let (defaults, suiteName) = makeIsolatedDefaults()
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = DelphinSettingsStore(userDefaults: defaults, environment: [:])

        #expect(store.appBlacklist.contains("com.apple.Terminal"))
        #expect(store.appBlacklist.contains("com.apple.dt.Xcode"))
        #expect(store.isAppBlacklisted("com.apple.Terminal"))
        #expect(store.isAppBlacklisted("com.apple.Safari") == false)
        #expect(store.globalLookupShortcut.isEmpty == false)
        #expect(store.ocrShortcut.isEmpty == false)
        #expect(store.cloudProxyURL == DelphinProxyDefaults.defaultBaseURL)
    }

    @Test("Respects DELPHIN_PROXY_BASE_URL environment override when no user override is saved")
    func respectsEnvironmentProxyOverride() {
        let (defaults, suiteName) = makeIsolatedDefaults()
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = DelphinSettingsStore(
            userDefaults: defaults,
            environment: ["DELPHIN_PROXY_BASE_URL": "https://env-proxy.delphin.app"]
        )
        #expect(store.cloudProxyURL == URL(string: "https://env-proxy.delphin.app"))
    }

    @Test("Adds, removes, and persists app blacklist entries across store instances")
    func persistsBlacklistMutations() {
        let (defaults, suiteName) = makeIsolatedDefaults()
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = DelphinSettingsStore(userDefaults: defaults)
        store.addToBlacklist("  com.microsoft.VSCode  ")
        #expect(store.isAppBlacklisted("com.microsoft.VSCode"))

        store.removeFromBlacklist("com.apple.Terminal")
        #expect(store.isAppBlacklisted("com.apple.Terminal") == false)

        let reloaded = DelphinSettingsStore(userDefaults: defaults)
        #expect(reloaded.isAppBlacklisted("com.microsoft.VSCode"))
        #expect(reloaded.isAppBlacklisted("com.apple.Terminal") == false)
    }

    @Test("Persists shortcut configuration and cloud proxy URL")
    func persistsShortcutsAndProxyURL() {
        let (defaults, suiteName) = makeIsolatedDefaults()
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = DelphinSettingsStore(userDefaults: defaults)
        store.globalLookupShortcut = "⌥⌘L"
        store.ocrShortcut = "⇧⌘O"
        store.cloudProxyURLString = "https://dict.delphin.workers.dev"

        let reloaded = DelphinSettingsStore(userDefaults: defaults)
        #expect(reloaded.globalLookupShortcut == "⌥⌘L")
        #expect(reloaded.ocrShortcut == "⇧⌘O")
        #expect(reloaded.cloudProxyURL == URL(string: "https://dict.delphin.workers.dev"))
    }

    @Test("Ignores empty bundle IDs and resets back to defaults")
    func ignoresEmptyAndResets() {
        let (defaults, suiteName) = makeIsolatedDefaults()
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = DelphinSettingsStore(userDefaults: defaults, environment: [:])
        let originalCount = store.appBlacklist.count
        store.addToBlacklist("   ")
        #expect(store.appBlacklist.count == originalCount)

        store.removeFromBlacklist("com.apple.dt.Xcode")
        store.cloudProxyURLString = "https://custom.example.com"
        store.resetToDefaults()

        #expect(store.isAppBlacklisted("com.apple.dt.Xcode"))
        #expect(store.cloudProxyURL == DelphinProxyDefaults.defaultBaseURL)
    }
}
