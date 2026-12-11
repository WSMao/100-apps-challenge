import AVFoundation
import Foundation

@MainActor
public protocol AudioSessionConfiguring: AnyObject {
    func activateForRecording() throws
    func deactivateAfterRecording()
    func activateForPlayback() throws
    func deactivateAfterPlayback()
}

@MainActor
public final class NoOpAudioSessionConfigurator: AudioSessionConfiguring {
    public init() {}

    public func activateForRecording() throws {}
    public func deactivateAfterRecording() {}
    public func activateForPlayback() throws {}
    public func deactivateAfterPlayback() {}
}

#if os(iOS)
@MainActor
public final class IOSAudioSessionConfigurator: AudioSessionConfiguring {
    private let session: AVAudioSession

    public init(session: AVAudioSession = .sharedInstance()) {
        self.session = session
    }

    public func activateForRecording() throws {
        do {
            try session.setCategory(
                .playAndRecord,
                mode: .measurement,
                options: [.defaultToSpeaker, .allowBluetoothHFP, .mixWithOthers]
            )
            try session.setActive(true, options: [])
        } catch {
            throw AudioCaptureError.engineFailure("Failed to configure iOS recording audio session: \(error.localizedDescription)")
        }
    }

    public func deactivateAfterRecording() {
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
    }

    public func activateForPlayback() throws {
        try session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try session.setActive(true, options: [])
    }

    public func deactivateAfterPlayback() {
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
    }
}
#endif

@MainActor
public enum PlatformAudioSessionConfigurator {
    public static func makeDefault() -> AudioSessionConfiguring {
        #if os(iOS)
        return IOSAudioSessionConfigurator()
        #else
        return NoOpAudioSessionConfigurator()
        #endif
    }
}
