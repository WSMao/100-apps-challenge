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
    case recording(audioLevel: Float, activePrompt: PromptPreset)
    case processing(activePrompt: PromptPreset)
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

    /// Stable key representing the structural UI state while ignoring high-frequency `audioLevel` ticks.
    public var presentationKey: String {
        switch self {
        case .idle:
            return "idle"
        case let .recording(_, activePrompt):
            return "recording:\(activePrompt.id.uuidString):\(activePrompt.name)"
        case let .processing(activePrompt):
            return "processing:\(activePrompt.id.uuidString):\(activePrompt.name)"
        case let .completed(deliveryMode, _):
            return "completed:\(deliveryMode.rawValue)"
        case .noSpeechDetected:
            return "noSpeechDetected"
        case let .failed(historyEntryID, errorMessage):
            return "failed:\(historyEntryID?.uuidString ?? "none"):\(errorMessage)"
        }
    }
}
