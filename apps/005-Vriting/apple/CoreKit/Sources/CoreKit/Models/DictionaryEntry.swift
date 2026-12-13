import Foundation

public enum DictionaryEntrySource: String, CaseIterable, Codable, Equatable, Hashable, Identifiable, Sendable {
    case manual
    case auto

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .manual:
            return "Manually-added"
        case .auto:
            return "Auto-added"
        }
    }

    public var glyph: String {
        switch self {
        case .manual:
            return "✎"
        case .auto:
            return "✦"
        }
    }
}

public struct DictionaryEntry: Identifiable, Codable, Equatable, Hashable, Sendable {
    public let id: UUID
    public var term: String
    public var note: String?
    public var source: DictionaryEntrySource
    public let createdAt: Date
    public var updatedAt: Date

    public init(
        id: UUID = UUID(),
        term: String,
        note: String? = nil,
        source: DictionaryEntrySource = .manual,
        createdAt: Date = Date(),
        updatedAt: Date = Date()
    ) {
        self.id = id
        self.term = term
        self.note = note
        self.source = source
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    public var normalizedNote: String? {
        guard let trimmed = note?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
            return nil
        }
        return trimmed
    }
}
