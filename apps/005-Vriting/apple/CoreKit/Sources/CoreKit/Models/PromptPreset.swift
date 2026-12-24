import Foundation

public struct PromptPreset: Identifiable, Codable, Equatable, Hashable, Sendable {
    public static let builtInDefaultID = UUID(uuidString: "00000000-0000-0000-0000-000000000001")!

    public let id: UUID
    public var name: String
    public var instructions: String
    public let isBuiltIn: Bool
    public let createdAt: Date
    public var updatedAt: Date

    public init(
        id: UUID = UUID(),
        name: String,
        instructions: String,
        isBuiltIn: Bool = false,
        createdAt: Date = Date(),
        updatedAt: Date = Date()
    ) {
        self.id = id
        self.name = name
        self.instructions = instructions
        self.isBuiltIn = isBuiltIn
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    public static var builtInDefault: PromptPreset {
        PromptPreset(
            id: builtInDefaultID,
            name: "Clean Structured Text",
            instructions: """
            Transform the spoken audio into clean, clear, well-structured written text.
            Remove filler words, stutters, and false starts. When the speaker corrects themselves mid-sentence, keep only their final intended meaning.
            Organize multi-point thoughts into concise paragraphs or bullet points when appropriate, while preserving the speaker's exact intent and technical terms.
            """,
            isBuiltIn: true,
            createdAt: Date(timeIntervalSince1970: 0),
            updatedAt: Date(timeIntervalSince1970: 0)
        )
    }
}
