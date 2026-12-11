import Foundation

public enum AudioCaptureError: Error, Equatable, LocalizedError, Sendable {
    case microphonePermissionDenied
    case alreadyRecording
    case notRecording
    case emptyAudio
    case noSpeechDetected
    case interrupted
    case engineFailure(String)

    public var errorDescription: String? {
        switch self {
        case .microphonePermissionDenied:
            return "Microphone access is required to start a Dictation Session."
        case .alreadyRecording:
            return "A Dictation Session is already recording."
        case .notRecording:
            return "No active recording to stop."
        case .emptyAudio:
            return "No audio was captured during the Dictation Session."
        case .noSpeechDetected:
            return "No speech detected."
        case .interrupted:
            return "Dictation Session was interrupted by the system audio session."
        case let .engineFailure(message):
            return "Audio engine error: \(message)"
        }
    }
}

@MainActor
public protocol AudioCapturing: AnyObject {
    func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws
    func stopCapture() async throws -> CapturedAudio
    func cancelCapture() async
}

@MainActor
public protocol BackgroundAudioStandbyControlling: AnyObject {
    var isBackgroundStandbyActive: Bool { get }
    var onBackgroundStandbyChanged: (@MainActor (Bool) -> Void)? { get set }
    func enableBackgroundStandby() throws
    func disableBackgroundStandby()
}

@MainActor
public protocol AudioPlaying: AnyObject {
    var playingURL: URL? { get }
    func play(url: URL, onFinish: @escaping @MainActor () -> Void) throws
    func stop()
}
