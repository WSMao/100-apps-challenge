import Foundation

public struct UserPreferences: Codable, Equatable, Hashable, Sendable {
    public static let defaultModelID = "gemini-2.5-flash"

    public var activePromptID: UUID
    public var targetLanguage: TargetLanguage
    public var modelID: String
    public var restorePreviousClipboard: Bool
    public var globalShortcut: GlobalShortcut

    public init(
        activePromptID: UUID = PromptPreset.builtInDefaultID,
        targetLanguage: TargetLanguage = .auto,
        modelID: String = UserPreferences.defaultModelID,
        restorePreviousClipboard: Bool = false,
        globalShortcut: GlobalShortcut = .fnKey
    ) {
        self.activePromptID = activePromptID
        self.targetLanguage = targetLanguage
        self.modelID = modelID
        self.restorePreviousClipboard = restorePreviousClipboard
        self.globalShortcut = globalShortcut
    }
}
