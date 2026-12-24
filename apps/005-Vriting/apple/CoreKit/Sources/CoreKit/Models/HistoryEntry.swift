import Foundation

public enum DeliveryMode: String, Codable, Equatable, Hashable, Sendable {
    case pasted
    case copied

    public var confirmationLabel: String {
        switch self {
        case .pasted:
            return "Pasted"
        case .copied:
            return "Copied to Clipboard"
        }
    }
}

public enum HistoryEntryStatus: Codable, Equatable, Hashable, Sendable {
    case completed(structuredOutput: String, deliveryMode: DeliveryMode?)
    case failed(audioFilePath: String, audioMimeType: String, errorMessage: String)
}

public struct HistoryEntry: Identifiable, Codable, Equatable, Hashable, Sendable {
    public let id: UUID
    public let createdAt: Date
    public var updatedAt: Date
    public var promptPresetID: UUID?
    public var promptPresetName: String
    public var targetLanguage: TargetLanguage
    public var modelID: String
    public var status: HistoryEntryStatus
    public var sessionMode: SessionMode
    public var translationTargetLanguage: TranslationTargetLanguage?
    public var askAIQuestion: String?

    public init(
        id: UUID = UUID(),
        createdAt: Date = Date(),
        updatedAt: Date? = nil,
        promptPresetID: UUID?,
        promptPresetName: String,
        targetLanguage: TargetLanguage,
        modelID: String,
        status: HistoryEntryStatus,
        sessionMode: SessionMode = .dictate,
        translationTargetLanguage: TranslationTargetLanguage? = nil,
        askAIQuestion: String? = nil
    ) {
        self.id = id
        self.createdAt = createdAt
        self.updatedAt = updatedAt ?? createdAt
        self.promptPresetID = promptPresetID
        self.promptPresetName = promptPresetName
        self.targetLanguage = targetLanguage
        self.modelID = modelID
        self.status = status
        self.sessionMode = sessionMode
        self.translationTargetLanguage = translationTargetLanguage
        self.askAIQuestion = askAIQuestion
    }

    public static func completed(
        id: UUID = UUID(),
        createdAt: Date = Date(),
        promptPresetID: UUID?,
        promptPresetName: String,
        targetLanguage: TargetLanguage,
        modelID: String,
        structuredOutput: String,
        deliveryMode: DeliveryMode?,
        sessionMode: SessionMode = .dictate,
        translationTargetLanguage: TranslationTargetLanguage? = nil,
        askAIQuestion: String? = nil
    ) -> HistoryEntry {
        HistoryEntry(
            id: id,
            createdAt: createdAt,
            updatedAt: createdAt,
            promptPresetID: promptPresetID,
            promptPresetName: promptPresetName,
            targetLanguage: targetLanguage,
            modelID: modelID,
            status: .completed(structuredOutput: structuredOutput, deliveryMode: deliveryMode),
            sessionMode: sessionMode,
            translationTargetLanguage: translationTargetLanguage,
            askAIQuestion: askAIQuestion
        )
    }

    public static func failed(
        id: UUID = UUID(),
        createdAt: Date = Date(),
        promptPresetID: UUID?,
        promptPresetName: String,
        targetLanguage: TargetLanguage,
        modelID: String,
        audioFilePath: String,
        audioMimeType: String,
        errorMessage: String,
        sessionMode: SessionMode = .dictate,
        translationTargetLanguage: TranslationTargetLanguage? = nil,
        askAIQuestion: String? = nil
    ) -> HistoryEntry {
        HistoryEntry(
            id: id,
            createdAt: createdAt,
            updatedAt: createdAt,
            promptPresetID: promptPresetID,
            promptPresetName: promptPresetName,
            targetLanguage: targetLanguage,
            modelID: modelID,
            status: .failed(
                audioFilePath: audioFilePath,
                audioMimeType: audioMimeType,
                errorMessage: errorMessage
            ),
            sessionMode: sessionMode,
            translationTargetLanguage: translationTargetLanguage,
            askAIQuestion: askAIQuestion
        )
    }

    public var structuredOutput: String? {
        if case let .completed(output, _) = status {
            return output
        }
        return nil
    }

    public var deliveryMode: DeliveryMode? {
        if case let .completed(_, mode) = status {
            return mode
        }
        return nil
    }

    public var isFailed: Bool {
        if case .failed = status { return true }
        return false
    }

    public var failedAudioFileURL: URL? {
        if case let .failed(path, _, _) = status, !path.isEmpty {
            return URL(fileURLWithPath: path)
        }
        return nil
    }

    public var failedAudioMimeType: String? {
        if case let .failed(_, mimeType, _) = status {
            return mimeType
        }
        return nil
    }

    public var errorMessage: String? {
        if case let .failed(_, _, message) = status {
            return message
        }
        return nil
    }
}
