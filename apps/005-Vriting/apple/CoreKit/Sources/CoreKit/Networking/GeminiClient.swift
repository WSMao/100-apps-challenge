import Foundation

public final class GeminiClient: StructuredOutputGenerating, @unchecked Sendable {
    public static let interactionsAPIRevision = "2026-05-20"

    private let configuration: GeminiConfiguration
    private let session: URLSession

    public init(configuration: GeminiConfiguration, session: URLSession = .shared) {
        self.configuration = configuration
        self.session = session
    }

    public func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String,
        sessionMode: SessionMode = .dictate,
        translationTargetLanguage: TranslationTargetLanguage? = nil
    ) async throws -> String {
        try await generateStructuredOutput(
            audio: audio,
            preset: preset,
            targetLanguage: targetLanguage,
            modelID: modelID,
            mode: sessionMode,
            translationTargetLanguage: translationTargetLanguage ?? .traditionalChinese,
            dictionaryEntries: []
        )
    }

    public func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String,
        mode: SessionMode,
        translationTargetLanguage: TranslationTargetLanguage,
        dictionaryEntries: [DictionaryEntry]
    ) async throws -> String {
        let assembled = PromptAssembler.assemble(
            mode: mode,
            preset: preset,
            translationTargetLanguage: translationTargetLanguage,
            dictionaryEntries: dictionaryEntries
        )
        return try await performInteraction(
            audio: audio,
            assembled: assembled,
            modelID: modelID,
            tools: mode == .askAI ? [.googleSearch] : nil
        )
    }

    public func generateAskAI(
        audio: CapturedAudio,
        modelID: String,
        dictionaryEntries: [DictionaryEntry] = []
    ) async throws -> AskAIResult {
        let assembled = PromptAssembler.assemble(
            mode: .askAI,
            preset: .builtInDefault,
            dictionaryEntries: dictionaryEntries
        )
        let rawText = try await performInteraction(
            audio: audio,
            assembled: assembled,
            modelID: modelID,
            tools: [.googleSearch]
        )
        return AskAIResponseParser.parse(rawText)
    }

    private func performInteraction(
        audio: CapturedAudio,
        assembled: AssembledPrompt,
        modelID: String,
        tools: [CreateInteractionRequest.Tool]?
    ) async throws -> String {
        guard configuration.isConfigured else {
            throw GeminiClientError.missingAPIKey
        }

        let trimmedModel = modelID.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedModel.isEmpty else {
            throw GeminiClientError.invalidModelID
        }
        let resolvedModel = UserPreferences.normalizedModelID(trimmedModel)

        let endpoint = configuration.baseURL
            .appendingPathComponent("v1")
            .appendingPathComponent("interactions")

        let generationConfig: CreateInteractionRequest.GenerationConfig? =
            Self.supportsThinkingLevel(resolvedModel) ? .init(thinkingLevel: "low") : nil

        let payload = CreateInteractionRequest(
            model: resolvedModel,
            store: false,
            systemInstruction: assembled.systemInstruction,
            input: [
                .text(assembled.userPrompt),
                .audio(mimeType: audio.mimeType, data: audio.data.base64EncodedString())
            ],
            tools: tools,
            generationConfig: generationConfig
        )

        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(configuration.apiKey, forHTTPHeaderField: "x-goog-api-key")
        request.setValue(Self.interactionsAPIRevision, forHTTPHeaderField: "Api-Revision")
        request.httpBody = try JSONEncoder().encode(payload)

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            throw GeminiClientError.networkFailure(error.localizedDescription)
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw GeminiClientError.invalidResponsePayload
        }

        guard (200..<300).contains(httpResponse.statusCode) else {
            let apiError = try? JSONDecoder().decode(GeminiErrorEnvelope.self, from: data)
            let message = apiError?.error.message
                ?? String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines)
                ?? HTTPURLResponse.localizedString(forStatusCode: httpResponse.statusCode)
            throw GeminiClientError.httpError(statusCode: httpResponse.statusCode, message: message)
        }

        let decoded: InteractionResponse
        do {
            decoded = try JSONDecoder().decode(InteractionResponse.self, from: data)
        } catch {
            throw GeminiClientError.invalidResponsePayload
        }

        let combinedText = decoded.steps?
            .filter { $0.type == "model_output" }
            .flatMap { $0.content ?? [] }
            .filter { $0.type == "text" }
            .compactMap(\.text)
            .joined()
            .trimmingCharacters(in: .whitespacesAndNewlines)

        guard let combinedText, !combinedText.isEmpty else {
            throw GeminiClientError.emptyResponse
        }

        return combinedText
    }

    private static func supportsThinkingLevel(_ modelID: String) -> Bool {
        let lower = modelID.lowercased()
        return lower.hasPrefix("gemini-4-") || lower.hasPrefix("gemini-3.")
    }
}

// MARK: - Interactions API Request / Response DTOs

private struct CreateInteractionRequest: Encodable {
    struct InputItem: Encodable {
        let type: String
        let text: String?
        let mimeType: String?
        let data: String?

        enum CodingKeys: String, CodingKey {
            case type
            case text
            case mimeType = "mime_type"
            case data
        }

        static func text(_ value: String) -> InputItem {
            InputItem(type: "text", text: value, mimeType: nil, data: nil)
        }

        static func audio(mimeType: String, data: String) -> InputItem {
            InputItem(type: "audio", text: nil, mimeType: mimeType, data: data)
        }
    }

    struct Tool: Encodable {
        let type: String

        static let googleSearch = Tool(type: "google_search")
    }

    struct GenerationConfig: Encodable {
        let thinkingLevel: String

        enum CodingKeys: String, CodingKey {
            case thinkingLevel = "thinking_level"
        }
    }

    let model: String
    let store: Bool
    let systemInstruction: String
    let input: [InputItem]
    let tools: [Tool]?
    let generationConfig: GenerationConfig?

    enum CodingKeys: String, CodingKey {
        case model
        case store
        case systemInstruction = "system_instruction"
        case input
        case tools
        case generationConfig = "generation_config"
    }
}

private struct InteractionResponse: Decodable {
    struct ContentItem: Decodable {
        let type: String
        let text: String?
    }

    struct Step: Decodable {
        let type: String
        let content: [ContentItem]?
    }

    let steps: [Step]?
}

private struct GeminiErrorEnvelope: Decodable {
    struct ErrorDetail: Decodable {
        let code: Int?
        let message: String
    }
    let error: ErrorDetail
}
