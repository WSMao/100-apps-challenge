import Foundation

public struct UserPreferences: Codable, Equatable, Hashable, Sendable {
    public static let defaultModelID = "gemini-4-hydrogen"

    public var activePromptID: UUID
    public var targetLanguage: TargetLanguage
    public var modelID: String
    public var restorePreviousClipboard: Bool
    public var globalShortcut: GlobalShortcut
    public var mirrorOutputToPasteboard: Bool

    public init(
        activePromptID: UUID = PromptPreset.builtInDefaultID,
        targetLanguage: TargetLanguage = TargetLanguage.defaultForSystemLocale(),
        modelID: String = UserPreferences.defaultModelID,
        restorePreviousClipboard: Bool = false,
        globalShortcut: GlobalShortcut = .fnKey,
        mirrorOutputToPasteboard: Bool = true
    ) {
        self.activePromptID = activePromptID
        self.targetLanguage = targetLanguage
        self.modelID = Self.normalizedModelID(modelID)
        self.restorePreviousClipboard = restorePreviousClipboard
        self.globalShortcut = globalShortcut
        self.mirrorOutputToPasteboard = mirrorOutputToPasteboard
    }

    private enum CodingKeys: String, CodingKey {
        case activePromptID
        case targetLanguage
        case modelID
        case restorePreviousClipboard
        case globalShortcut
        case mirrorOutputToPasteboard
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.activePromptID = try container.decodeIfPresent(UUID.self, forKey: .activePromptID) ?? PromptPreset.builtInDefaultID
        self.targetLanguage = try container.decodeIfPresent(TargetLanguage.self, forKey: .targetLanguage) ?? TargetLanguage.defaultForSystemLocale()
        let rawModelID = try container.decodeIfPresent(String.self, forKey: .modelID) ?? UserPreferences.defaultModelID
        self.modelID = Self.normalizedModelID(rawModelID)
        self.restorePreviousClipboard = try container.decodeIfPresent(Bool.self, forKey: .restorePreviousClipboard) ?? false
        self.globalShortcut = try container.decodeIfPresent(GlobalShortcut.self, forKey: .globalShortcut) ?? .fnKey
        self.mirrorOutputToPasteboard = try container.decodeIfPresent(Bool.self, forKey: .mirrorOutputToPasteboard) ?? true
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
