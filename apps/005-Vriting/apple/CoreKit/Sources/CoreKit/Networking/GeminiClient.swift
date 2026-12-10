import Foundation

public final class GeminiClient: StructuredOutputGenerating, @unchecked Sendable {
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
        modelID: String
    ) async throws -> String {
        guard configuration.isConfigured else {
            throw GeminiClientError.missingAPIKey
        }

        let trimmedModel = modelID.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedModel.isEmpty,
              let encodedModel = trimmedModel.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed)
        else {
            throw GeminiClientError.invalidModelID
        }

        let endpoint = configuration.baseURL
            .appendingPathComponent("v1beta")
            .appendingPathComponent("models")
            .appendingPathComponent("\(encodedModel):generateContent")

        let assembled = PromptAssembler.assemble(preset: preset, targetLanguage: targetLanguage)
        let payload = GenerateContentRequest(
            systemInstruction: .init(parts: [.text(assembled.systemInstruction)]),
            contents: [
                .init(
                    role: "user",
                    parts: [
                        .text(assembled.userPrompt),
                        .inlineData(mimeType: audio.mimeType, data: audio.data.base64EncodedString())
                    ]
                )
            ],
            generationConfig: .init(temperature: 0.2)
        )

        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(configuration.apiKey, forHTTPHeaderField: "x-goog-api-key")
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

        let decoded: GenerateContentResponse
        do {
            decoded = try JSONDecoder().decode(GenerateContentResponse.self, from: data)
        } catch {
            throw GeminiClientError.invalidResponsePayload
        }

        let combinedText = decoded.candidates?
            .first?
            .content?
            .parts?
            .compactMap(\.text)
            .joined()
            .trimmingCharacters(in: .whitespacesAndNewlines)

        guard let combinedText, !combinedText.isEmpty else {
            throw GeminiClientError.emptyResponse
        }

        return combinedText
    }
}

// MARK: - Request / Response DTOs

private struct GenerateContentRequest: Encodable {
    struct Content: Encodable {
        let role: String?
        let parts: [Part]

        init(role: String? = nil, parts: [Part]) {
            self.role = role
            self.parts = parts
        }
    }

    struct InlineData: Encodable {
        let mimeType: String
        let data: String
    }

    struct Part: Encodable {
        let text: String?
        let inlineData: InlineData?

        static func text(_ value: String) -> Part {
            Part(text: value, inlineData: nil)
        }

        static func inlineData(mimeType: String, data: String) -> Part {
            Part(text: nil, inlineData: InlineData(mimeType: mimeType, data: data))
        }
    }

    struct GenerationConfig: Encodable {
        let temperature: Double
    }

    let systemInstruction: Content
    let contents: [Content]
    let generationConfig: GenerationConfig
}

private struct GenerateContentResponse: Decodable {
    struct Candidate: Decodable {
        struct Content: Decodable {
            struct Part: Decodable {
                let text: String?
            }
            let parts: [Part]?
        }
        let content: Content?
    }
    let candidates: [Candidate]?
}

private struct GeminiErrorEnvelope: Decodable {
    struct ErrorDetail: Decodable {
        let code: Int?
        let message: String
    }
    let error: ErrorDetail
}
