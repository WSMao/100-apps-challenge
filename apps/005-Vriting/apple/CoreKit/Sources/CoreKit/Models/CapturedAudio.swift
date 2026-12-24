import Foundation

public struct CapturedAudio: Equatable, Sendable {
    public let data: Data
    public let mimeType: String
    public let duration: TimeInterval

    public init(data: Data, mimeType: String = "audio/wav", duration: TimeInterval) {
        self.data = data
        self.mimeType = mimeType
        self.duration = duration
    }
}

public enum DictationSessionState: Equatable, Sendable {
    case idle
    case recording(audioLevel: Float, activePrompt: PromptPreset, mode: SessionMode = .dictate)
    case processing(activePrompt: PromptPreset, mode: SessionMode = .dictate)
    case completed(deliveryMode: DeliveryMode, structuredOutput: String)
    case noSpeechDetected
    case failed(historyEntryID: UUID?, errorMessage: String)

    public var isRecording: Bool {
        if case .recording = self { return true }
        return false
    }

    public var isProcessing: Bool {
        if case .processing = self { return true }
        return false
    }

    public var activeRecordingMode: SessionMode? {
        if case let .recording(_, _, mode) = self {
            return mode
        }
        return nil
    }

    public var activeMode: SessionMode? {
        switch self {
        case let .recording(_, _, mode):
            return mode
        case let .processing(_, mode):
            return mode
        default:
            return nil
        }
    }

    /// Stable key representing the structural UI state while ignoring high-frequency `audioLevel` ticks.
    public var presentationKey: String {
        switch self {
        case .idle:
            return "idle"
        case let .recording(_, activePrompt, mode):
            return "recording:\(mode.rawValue):\(activePrompt.id.uuidString):\(activePrompt.name)"
        case let .processing(activePrompt, mode):
            return "processing:\(mode.rawValue):\(activePrompt.id.uuidString):\(activePrompt.name)"
        case let .completed(deliveryMode, _):
            return "completed:\(deliveryMode.rawValue)"
        case .noSpeechDetected:
            return "noSpeechDetected"
        case let .failed(historyEntryID, errorMessage):
            return "failed:\(historyEntryID?.uuidString ?? "none"):\(errorMessage)"
        }
    }
}
