import Foundation

public struct UserPreferences: Codable, Equatable, Hashable, Sendable {
    public static let defaultModelID = "gemini-4-hydrogen"

    public var activePromptID: UUID
    public var targetLanguage: TargetLanguage
    public var modelID: String
    public var restorePreviousClipboard: Bool
    public var globalShortcut: GlobalShortcut

    public init(
        activePromptID: UUID = PromptPreset.builtInDefaultID,
        targetLanguage: TargetLanguage = TargetLanguage.defaultForSystemLocale(),
        modelID: String = UserPreferences.defaultModelID,
        restorePreviousClipboard: Bool = false,
        globalShortcut: GlobalShortcut = .fnKey
    ) {
        self.activePromptID = activePromptID
        self.targetLanguage = targetLanguage
        self.modelID = Self.normalizedModelID(modelID)
        self.restorePreviousClipboard = restorePreviousClipboard
        self.globalShortcut = globalShortcut
    }

    /// Maps retired/deprecated Gemini model IDs to active equivalents while preserving valid custom IDs.
    public static func normalizedModelID(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return defaultModelID
        }

        let lower = trimmed.lowercased()
        if lower == "gemini-2.5-flash-lite" || lower == "gemini-2.0-flash-lite" || lower == "gemini-3.1-flash-lite" {
            return "gemini-3.5-flash-lite"
        }
        if lower.hasPrefix("gemini-2.5-")
            || lower.hasPrefix("gemini-2.0-")
            || lower.hasPrefix("gemini-1.5-")
            || lower == "gemini-3-pro-preview"
            || lower == "gemini-3.5-flash"
            || lower == "gemini-3.7-flash"
            || lower == "gemini-4-argon" {
            return defaultModelID
        }
        return trimmed
    }
}
