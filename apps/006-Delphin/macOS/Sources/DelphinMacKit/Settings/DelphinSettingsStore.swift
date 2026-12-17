import Foundation
import Observation
import DelphinCore

/// Persisted macOS application settings including App Blacklist (for #302 global capture),
/// shortcut labels, and optional Cloudflare Workers dictionary cache proxy URL.
@MainActor
@Observable
public final class DelphinSettingsStore {
    public static let defaultAppBlacklist: Set<String> = [
        "com.apple.Terminal",
        "com.apple.dt.Xcode",
        "com.googlecode.iterm2",
        "com.microsoft.VSCode"
    ]
    public static let defaultGlobalLookupShortcut = "⌥ + Hover / ⌥⌘D"
    public static let defaultOCRShortcut = "⌥⇧O"

    private enum Keys {
        static let appBlacklist = "delphin.settings.appBlacklist"
        static let globalLookupShortcut = "delphin.settings.globalLookupShortcut"
        static let ocrShortcut = "delphin.settings.ocrShortcut"
        static let cloudProxyURLString = "delphin.settings.cloudProxyURLString"
        static let themePreference = "delphin.settings.themePreference"
    }

    private let userDefaults: UserDefaults
    private let defaultProxyURLString: String

    public var appBlacklist: Set<String> {
        didSet { persistBlacklist() }
    }

    public var globalLookupShortcut: String {
        didSet { userDefaults.set(globalLookupShortcut, forKey: Keys.globalLookupShortcut) }
    }

    public var ocrShortcut: String {
        didSet {
            userDefaults.set(ocrShortcut, forKey: Keys.ocrShortcut)
            if ocrShortcut != oldValue {
                onOCRShortcutChanged?(ocrShortcut)
            }
        }
    }

    /// Optional observer invoked whenever `ocrShortcut` changes so global hotkey monitors can re-register.
    public var onOCRShortcutChanged: ((String) -> Void)?

    public var cloudProxyURLString: String {
        didSet { userDefaults.set(cloudProxyURLString, forKey: Keys.cloudProxyURLString) }
    }

    public var themePreference: DelphinThemePreference {
        didSet { userDefaults.set(themePreference.rawValue, forKey: Keys.themePreference) }
    }

    public var sortedAppBlacklist: [String] {
        appBlacklist.sorted()
    }

    public var cloudProxyURL: URL? {
        DelphinProxyDefaults.validatedHTTPURL(from: cloudProxyURLString)
    }

    public init(
        userDefaults: UserDefaults = .standard,
        environment: [String: String] = ProcessInfo.processInfo.environment
    ) {
        self.userDefaults = userDefaults
        let resolvedDefaultProxy = DelphinProxyDefaults.resolvedBaseURL(environment: environment).absoluteString
        self.defaultProxyURLString = resolvedDefaultProxy

        if let storedBlacklist = userDefaults.stringArray(forKey: Keys.appBlacklist) {
            self.appBlacklist = Set(storedBlacklist)
        } else {
            self.appBlacklist = Self.defaultAppBlacklist
            userDefaults.set(Array(Self.defaultAppBlacklist).sorted(), forKey: Keys.appBlacklist)
        }

        self.globalLookupShortcut = userDefaults.string(forKey: Keys.globalLookupShortcut)
            ?? Self.defaultGlobalLookupShortcut
        self.ocrShortcut = userDefaults.string(forKey: Keys.ocrShortcut)
            ?? Self.defaultOCRShortcut
        self.cloudProxyURLString = userDefaults.string(forKey: Keys.cloudProxyURLString)
            ?? resolvedDefaultProxy
        if let storedTheme = userDefaults.string(forKey: Keys.themePreference),
           let parsedTheme = DelphinThemePreference(rawValue: storedTheme) {
            self.themePreference = parsedTheme
        } else {
            self.themePreference = .system
        }
    }

    public func isAppBlacklisted(_ bundleIdentifier: String) -> Bool {
        let trimmed = bundleIdentifier.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return false }
        return appBlacklist.contains(trimmed)
    }

    public func addToBlacklist(_ bundleIdentifier: String) {
        let trimmed = bundleIdentifier.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        appBlacklist.insert(trimmed)
    }

    public func removeFromBlacklist(_ bundleIdentifier: String) {
        let trimmed = bundleIdentifier.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        appBlacklist.remove(trimmed)
    }

    public func resetToDefaults() {
        appBlacklist = Self.defaultAppBlacklist
        globalLookupShortcut = Self.defaultGlobalLookupShortcut
        ocrShortcut = Self.defaultOCRShortcut
        cloudProxyURLString = defaultProxyURLString
        themePreference = .system
    }

    private func persistBlacklist() {
        userDefaults.set(Array(appBlacklist).sorted(), forKey: Keys.appBlacklist)
    }
}
