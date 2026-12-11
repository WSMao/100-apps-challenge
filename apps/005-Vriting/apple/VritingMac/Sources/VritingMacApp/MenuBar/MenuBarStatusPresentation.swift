import CoreKit
import Foundation

public struct MenuBarStatusPresentation: Equatable, Sendable {
    public let symbolName: String
    public let statusTitle: String
    public let primaryActionTitle: String
    public let canCancel: Bool
    public let isHighlighted: Bool

    public init(state: DictationSessionState) {
        switch state {
        case .idle:
            self.symbolName = "waveform.circle"
            self.statusTitle = "Idle"
            self.primaryActionTitle = "Start Dictation Session"
            self.canCancel = false
            self.isHighlighted = false
        case let .recording(_, activePrompt):
            self.symbolName = "record.circle.fill"
            self.statusTitle = "Recording — \(activePrompt.name)"
            self.primaryActionTitle = "Stop & Structure"
            self.canCancel = true
            self.isHighlighted = true
        case let .processing(activePrompt):
            self.symbolName = "sparkles"
            self.statusTitle = "AI Processing — \(activePrompt.name)"
            self.primaryActionTitle = "Processing…"
            self.canCancel = false
            self.isHighlighted = true
        case let .completed(mode, _):
            self.symbolName = "checkmark.circle.fill"
            self.statusTitle = mode.confirmationLabel
            self.primaryActionTitle = "Start Dictation Session"
            self.canCancel = false
            self.isHighlighted = false
        case .noSpeechDetected:
            self.symbolName = "waveform.slash"
            self.statusTitle = "No Speech Detected"
            self.primaryActionTitle = "Start Dictation Session"
            self.canCancel = false
            self.isHighlighted = false
        case let .failed(historyEntryID, _):
            self.symbolName = "exclamationmark.triangle.fill"
            self.statusTitle = historyEntryID != nil ? "Failed — Audio Saved" : "Failed"
            self.primaryActionTitle = "Start Dictation Session"
            self.canCancel = false
            self.isHighlighted = true
        }
    }
}
