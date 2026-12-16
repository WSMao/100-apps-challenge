import Foundation

/// Identifies what is currently being pronounced so UI buttons can reflect active playback.
public enum PlaybackTarget: Equatable, Hashable, Sendable {
    case word(String)
    case sentence(id: String, text: String)
}

/// Injectable external seam for playing raw audio data (e.g., MP3/M4A/WAV).
@MainActor
public protocol AudioDataPlaying: Sendable {
    func play(data: Data) async throws
    func stop()
}

/// Injectable external seam for text-to-speech synthesis.
@MainActor
public protocol SpeechSynthesizing: Sendable {
    func speak(_ text: String, language: String) async
    func stop()
}
