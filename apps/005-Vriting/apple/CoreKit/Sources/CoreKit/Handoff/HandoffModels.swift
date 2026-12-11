import Foundation

public enum HandoffSessionStatus: String, Codable, Equatable, Sendable {
    case idle
    case recording
    case processing
    case noSpeechDetected
    case completed
    case failed
}

public struct HandoffPromptSummary: Identifiable, Codable, Equatable, Hashable, Sendable {
    public let id: UUID
    public let name: String

    public init(id: UUID, name: String) {
        self.id = id
        self.name = name
    }

    public init(preset: PromptPreset) {
        self.id = preset.id
        self.name = preset.name
    }
}

public struct HandoffHistorySummary: Identifiable, Codable, Equatable, Hashable, Sendable {
    public let id: UUID
    public let createdAt: Date
    public let promptPresetName: String
    public let previewText: String
    public let fullText: String

    public init(
        id: UUID,
        createdAt: Date,
        promptPresetName: String,
        previewText: String,
        fullText: String
    ) {
        self.id = id
        self.createdAt = createdAt
        self.promptPresetName = promptPresetName
        self.previewText = previewText
        self.fullText = fullText
    }

    public static func from(entry: HistoryEntry) -> HandoffHistorySummary? {
        guard let output = entry.structuredOutput else { return nil }
        let trimmed = output.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let singleLine = trimmed
            .components(separatedBy: .newlines)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
            .joined(separator: " ")
        return HandoffHistorySummary(
            id: entry.id,
            createdAt: entry.createdAt,
            promptPresetName: entry.promptPresetName,
            previewText: String(singleLine.prefix(HandoffSnapshot.maxPreviewLength)),
            fullText: String(output.prefix(HandoffSnapshot.maxEntryTextLength))
        )
    }
}

public enum KeyboardCommandKind: String, Codable, Equatable, Sendable {
    case startDictation
    case stopDictation
    case cancelDictation
}

public struct KeyboardCommand: Identifiable, Codable, Equatable, Sendable {
    public let id: UUID
    public let kind: KeyboardCommandKind
    public let presetID: UUID?
    public let createdAt: Date

    public init(
        id: UUID = UUID(),
        kind: KeyboardCommandKind,
        presetID: UUID? = nil,
        createdAt: Date = Date()
    ) {
        self.id = id
        self.kind = kind
        self.presetID = presetID
        self.createdAt = createdAt
    }
}

public struct PendingInsertionToken: Codable, Equatable, Sendable {
    public let id: UUID
    public let structuredOutput: String
    public let createdAt: Date
    public let promptPresetName: String

    public init(
        id: UUID = UUID(),
        structuredOutput: String,
        createdAt: Date = Date(),
        promptPresetName: String
    ) {
        self.id = id
        self.structuredOutput = structuredOutput
        self.createdAt = createdAt
        self.promptPresetName = promptPresetName
    }
}

public struct HandoffSnapshot: Codable, Equatable, Sendable {
    public static let maxHistorySummaries = 8
    public static let maxPromptSummaries = 16
    public static let maxEntryTextLength = 4_000
    public static let maxPreviewLength = 80
    public static let maxPendingTextLength = 16_000

    public var sessionStatus: HandoffSessionStatus
    public var activePromptID: UUID
    public var activePromptName: String
    public var availablePrompts: [HandoffPromptSummary]
    public var pendingInsertion: PendingInsertionToken?
    public var recentHistory: [HandoffHistorySummary]
    public var lastErrorMessage: String?
    public var isBackgroundMicReady: Bool
    public var hostHeartbeatAt: Date?
    public var updatedAt: Date

    public init(
        sessionStatus: HandoffSessionStatus = .idle,
        activePromptID: UUID = PromptPreset.builtInDefaultID,
        activePromptName: String = PromptPreset.builtInDefault.name,
        availablePrompts: [HandoffPromptSummary] = [HandoffPromptSummary(preset: .builtInDefault)],
        pendingInsertion: PendingInsertionToken? = nil,
        recentHistory: [HandoffHistorySummary] = [],
        lastErrorMessage: String? = nil,
        isBackgroundMicReady: Bool = false,
        hostHeartbeatAt: Date? = nil,
        updatedAt: Date = Date()
    ) {
        self.sessionStatus = sessionStatus
        self.activePromptID = activePromptID
        self.activePromptName = activePromptName
        self.availablePrompts = availablePrompts
        self.pendingInsertion = pendingInsertion
        self.recentHistory = recentHistory
        self.lastErrorMessage = lastErrorMessage
        self.isBackgroundMicReady = isBackgroundMicReady
        self.hostHeartbeatAt = hostHeartbeatAt
        self.updatedAt = updatedAt
    }

    private enum CodingKeys: String, CodingKey {
        case sessionStatus
        case activePromptID
        case activePromptName
        case availablePrompts
        case pendingInsertion
        case recentHistory
        case lastErrorMessage
        case isBackgroundMicReady
        case hostHeartbeatAt
        case updatedAt
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.sessionStatus = try container.decodeIfPresent(HandoffSessionStatus.self, forKey: .sessionStatus) ?? .idle
        self.activePromptID = try container.decodeIfPresent(UUID.self, forKey: .activePromptID) ?? PromptPreset.builtInDefaultID
        self.activePromptName = try container.decodeIfPresent(String.self, forKey: .activePromptName) ?? PromptPreset.builtInDefault.name
        self.availablePrompts = try container.decodeIfPresent([HandoffPromptSummary].self, forKey: .availablePrompts) ?? [HandoffPromptSummary(preset: .builtInDefault)]
        self.pendingInsertion = try container.decodeIfPresent(PendingInsertionToken.self, forKey: .pendingInsertion)
        self.recentHistory = try container.decodeIfPresent([HandoffHistorySummary].self, forKey: .recentHistory) ?? []
        self.lastErrorMessage = try container.decodeIfPresent(String.self, forKey: .lastErrorMessage)
        self.isBackgroundMicReady = try container.decodeIfPresent(Bool.self, forKey: .isBackgroundMicReady) ?? false
        self.hostHeartbeatAt = try container.decodeIfPresent(Date.self, forKey: .hostHeartbeatAt)
        self.updatedAt = try container.decodeIfPresent(Date.self, forKey: .updatedAt) ?? Date(timeIntervalSince1970: 0)
    }

    public static var empty: HandoffSnapshot {
        HandoffSnapshot(updatedAt: Date(timeIntervalSince1970: 0))
    }

    public func bounded() -> HandoffSnapshot {
        var cappedPrompts = Array(availablePrompts.prefix(Self.maxPromptSummaries)).map {
            HandoffPromptSummary(id: $0.id, name: String($0.name.prefix(64)))
        }
        if !cappedPrompts.contains(where: { $0.id == activePromptID }),
           let activeMatch = availablePrompts.first(where: { $0.id == activePromptID }) {
            let trimmedActive = HandoffPromptSummary(id: activeMatch.id, name: String(activeMatch.name.prefix(64)))
            if cappedPrompts.count >= Self.maxPromptSummaries {
                cappedPrompts[cappedPrompts.count - 1] = trimmedActive
            } else {
                cappedPrompts.append(trimmedActive)
            }
        }
        let cappedHistory = Array(recentHistory.prefix(Self.maxHistorySummaries)).map { item in
            HandoffHistorySummary(
                id: item.id,
                createdAt: item.createdAt,
                promptPresetName: String(item.promptPresetName.prefix(64)),
                previewText: String(item.previewText.prefix(Self.maxPreviewLength)),
                fullText: String(item.fullText.prefix(Self.maxEntryTextLength))
            )
        }
        let cappedPending = pendingInsertion.map { token in
            PendingInsertionToken(
                id: token.id,
                structuredOutput: String(token.structuredOutput.prefix(Self.maxPendingTextLength)),
                createdAt: token.createdAt,
                promptPresetName: String(token.promptPresetName.prefix(64))
            )
        }
        return HandoffSnapshot(
            sessionStatus: sessionStatus,
            activePromptID: activePromptID,
            activePromptName: String(activePromptName.prefix(64)),
            availablePrompts: cappedPrompts.isEmpty ? [HandoffPromptSummary(preset: .builtInDefault)] : cappedPrompts,
            pendingInsertion: cappedPending,
            recentHistory: cappedHistory,
            lastErrorMessage: lastErrorMessage.map { String($0.prefix(240)) },
            isBackgroundMicReady: isBackgroundMicReady,
            hostHeartbeatAt: hostHeartbeatAt,
            updatedAt: updatedAt
        )
    }

    public static func from(
        sessionState: DictationSessionState,
        activePrompt: PromptPreset,
        prompts: [PromptPreset],
        historyEntries: [HistoryEntry],
        pendingInsertion: PendingInsertionToken?,
        isBackgroundMicReady: Bool = false,
        hostHeartbeatAt: Date? = nil,
        updatedAt: Date = Date()
    ) -> HandoffSnapshot {
        let status: HandoffSessionStatus
        var errorMessage: String?
        switch sessionState {
        case .idle:
            status = .idle
        case .noSpeechDetected:
            status = .noSpeechDetected
        case .recording:
            status = .recording
        case .processing:
            status = .processing
        case .completed:
            status = .completed
        case let .failed(_, message):
            status = .failed
            errorMessage = message
        }

        let promptSummaries = prompts.map(HandoffPromptSummary.init(preset:))
        let historySummaries = historyEntries.compactMap(HandoffHistorySummary.from(entry:))

        return HandoffSnapshot(
            sessionStatus: status,
            activePromptID: activePrompt.id,
            activePromptName: activePrompt.name,
            availablePrompts: promptSummaries,
            pendingInsertion: pendingInsertion,
            recentHistory: historySummaries,
            lastErrorMessage: errorMessage,
            isBackgroundMicReady: isBackgroundMicReady,
            hostHeartbeatAt: hostHeartbeatAt,
            updatedAt: updatedAt
        ).bounded()
    }
}
