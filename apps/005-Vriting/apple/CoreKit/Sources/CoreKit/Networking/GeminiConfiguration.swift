import Foundation

public struct GeminiConfiguration: Equatable, Sendable {
    public static let defaultBaseURL = URL(string: "https://generativelanguage.googleapis.com")!

    public let apiKey: String
    public let baseURL: URL

    public init(apiKey: String, baseURL: URL = GeminiConfiguration.defaultBaseURL) {
        self.apiKey = apiKey
        self.baseURL = baseURL
    }

    public var isConfigured: Bool {
        let trimmed = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        return !trimmed.isEmpty && trimmed != "your_gemini_api_key_here"
    }
}

public enum GeminiClientError: Error, Equatable, LocalizedError, Sendable {
    case missingAPIKey
    case invalidModelID
    case httpError(statusCode: Int, message: String)
    case emptyResponse
    case invalidResponsePayload
    case networkFailure(String)

    public var errorDescription: String? {
        switch self {
        case .missingAPIKey:
            return "Gemini API key is not configured. Copy apple/Secrets.xcconfig.example to apple/Secrets.xcconfig and set GEMINI_API_KEY."
        case .invalidModelID:
            return "Gemini model ID is invalid."
        case let .httpError(statusCode, message):
            return "Gemini API error (\(statusCode)): \(message)"
        case .emptyResponse:
            return "Gemini returned an empty response."
        case .invalidResponsePayload:
            return "Failed to decode Gemini response."
        case let .networkFailure(description):
            return "Network error: \(description)"
        }
    }
}

public protocol StructuredOutputGenerating: Sendable {
    func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String,
        sessionMode: SessionMode,
        translationTargetLanguage: TranslationTargetLanguage?
    ) async throws -> String

    func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String,
        mode: SessionMode,
        translationTargetLanguage: TranslationTargetLanguage,
        dictionaryEntries: [DictionaryEntry]
    ) async throws -> String

    func generateAskAI(
        audio: CapturedAudio,
        modelID: String,
        dictionaryEntries: [DictionaryEntry]
    ) async throws -> AskAIResult
}

public extension StructuredOutputGenerating {
    func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String,
        mode: SessionMode,
        translationTargetLanguage: TranslationTargetLanguage,
        dictionaryEntries: [DictionaryEntry]
    ) async throws -> String {
        try await generateStructuredOutput(
            audio: audio,
            preset: preset,
            targetLanguage: targetLanguage,
            modelID: modelID,
            sessionMode: mode,
            translationTargetLanguage: mode == .translate ? translationTargetLanguage : nil
        )
    }

    func generateAskAI(
        audio: CapturedAudio,
        modelID: String
    ) async throws -> AskAIResult {
        try await generateAskAI(
            audio: audio,
            modelID: modelID,
            dictionaryEntries: []
        )
    }

    func generateAskAI(
        audio: CapturedAudio,
        modelID: String,
        dictionaryEntries: [DictionaryEntry]
    ) async throws -> AskAIResult {
        let raw = try await generateStructuredOutput(
            audio: audio,
            preset: .builtInDefault,
            targetLanguage: .auto,
            modelID: modelID,
            mode: .askAI,
            translationTargetLanguage: .traditionalChinese,
            dictionaryEntries: dictionaryEntries
        )
        return AskAIResponseParser.parse(raw)
    }
}

public extension StructuredOutputGenerating {
    func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String
    ) async throws -> String {
        try await generateStructuredOutput(
            audio: audio,
            preset: preset,
            targetLanguage: targetLanguage,
            modelID: modelID,
            sessionMode: .dictate,
            translationTargetLanguage: nil
        )
    }
}
