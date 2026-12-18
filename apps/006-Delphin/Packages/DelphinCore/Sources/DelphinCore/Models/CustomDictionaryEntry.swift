import Foundation
import SwiftData

/// CloudKit-compatible SwiftData model representing a user-defined custom dictionary entry.
/// All stored properties carry default values and avoid `@Attribute(.unique)` as required by CloudKit.
@Model
public final class CustomDictionaryEntry {
    public var id: UUID = UUID()
    public var term: String = ""
    public var normalizedTerm: String = ""
    public var phonetic: String = ""
    public var definition: String = ""
    public var examplesData: Data = Data()
    public var createdAt: Date = Date()
    public var updatedAt: Date = Date()

    public init(
        id: UUID = UUID(),
        term: String,
        phonetic: String = "",
        definition: String,
        examples: [String] = [],
        createdAt: Date = Date(),
        updatedAt: Date = Date()
    ) {
        let trimmedTerm = term.trimmingCharacters(in: .whitespacesAndNewlines)
        self.id = id
        self.term = trimmedTerm
        self.normalizedTerm = Self.normalizeTerm(trimmedTerm)
        self.phonetic = phonetic.trimmingCharacters(in: .whitespacesAndNewlines)
        self.definition = definition.trimmingCharacters(in: .whitespacesAndNewlines)
        self.examplesData = Self.encodeExamples(examples)
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    /// Multiple example sentences stored as JSON inside CloudKit-safe `examplesData`.
    public var examples: [String] {
        get {
            Self.decodeExamples(examplesData)
        }
        set {
            examplesData = Self.encodeExamples(newValue)
        }
    }

    /// Normalizes a term or phrase for case- and whitespace-insensitive lookup.
    public static func normalizeTerm(_ term: String) -> String {
        term
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { !$0.isEmpty }
            .joined(separator: " ")
            .lowercased()
    }

    /// Creates an isolated in-memory `ModelContainer` suitable for testing and previews.
    public static func makeInMemoryContainer() throws -> ModelContainer {
        let schema = Schema([CustomDictionaryEntry.self])
        let configuration = ModelConfiguration(
            schema: schema,
            isStoredInMemoryOnly: true,
            cloudKitDatabase: .none
        )
        return try ModelContainer(for: schema, configurations: [configuration])
    }

    static func sanitizeExamples(_ examples: [String]) -> [String] {
        examples
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }

    static func encodeExamples(_ examples: [String]) -> Data {
        let cleaned = sanitizeExamples(examples)
        return (try? JSONEncoder().encode(cleaned)) ?? Data()
    }

    static func decodeExamples(_ data: Data) -> [String] {
        guard !data.isEmpty else { return [] }
        return (try? JSONDecoder().decode([String].self, from: data)) ?? []
    }
}

/// Sendable value snapshot of `CustomDictionaryEntry` for cross-actor & SwiftUI usage under Swift 6.
public struct CustomDictionaryItem: Identifiable, Codable, Sendable, Equatable, Hashable {
    public let id: UUID
    public let term: String
    public let normalizedTerm: String
    public let phonetic: String
    public let definition: String
    public let examples: [String]
    public let createdAt: Date
    public let updatedAt: Date

    public init(
        id: UUID,
        term: String,
        normalizedTerm: String,
        phonetic: String,
        definition: String,
        examples: [String],
        createdAt: Date,
        updatedAt: Date
    ) {
        self.id = id
        self.term = term
        self.normalizedTerm = normalizedTerm
        self.phonetic = phonetic
        self.definition = definition
        self.examples = examples
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    init(entry: CustomDictionaryEntry) {
        self.id = entry.id
        self.term = entry.term
        self.normalizedTerm = entry.normalizedTerm
        self.phonetic = entry.phonetic
        self.definition = entry.definition
        self.examples = entry.examples
        self.createdAt = entry.createdAt
        self.updatedAt = entry.updatedAt
    }
}

/// Errors thrown by `CustomDictionaryRepository` operations.
public enum CustomDictionaryError: Error, Equatable, Sendable, LocalizedError {
    case emptyTerm
    case emptyDefinition
    case duplicateTerm(String)
    case entryNotFound(UUID)

    public var errorDescription: String? {
        switch self {
        case .emptyTerm:
            return "Term cannot be empty."
        case .emptyDefinition:
            return "Definition cannot be empty."
        case .duplicateTerm(let term):
            return "A custom dictionary entry for '\(term)' already exists."
        case .entryNotFound(let id):
            return "Custom dictionary entry with id '\(id.uuidString)' was not found."
        }
    }
}
