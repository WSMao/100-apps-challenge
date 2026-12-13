import Foundation

public enum SessionMode: String, CaseIterable, Codable, Equatable, Hashable, Identifiable, Sendable {
    case dictate
    case translate
    case askAI

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .dictate:
            return "Dictate"
        case .translate:
            return "Translate"
        case .askAI:
            return "Ask AI"
        }
    }
}
