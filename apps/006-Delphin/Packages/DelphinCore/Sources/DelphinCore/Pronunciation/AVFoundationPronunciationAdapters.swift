import AVFoundation
import Foundation

/// Errors thrown by the default `AVAudioPlayer`-backed player when audio cannot be decoded or started.
public enum AudioPlaybackError: Error, Sendable {
    case failedToStart
    case decodeFailed
}

/// Default `AVAudioPlayer`-backed implementation of `AudioDataPlaying` for macOS 15+ and iOS 18+.
@MainActor
public final class AVAudioDataPlayer: NSObject, AudioDataPlaying, AVAudioPlayerDelegate {
    private var player: AVAudioPlayer?
    private var activePlayerID: ObjectIdentifier?
    private var continuation: CheckedContinuation<Void, any Error>?

    public override init() {
        super.init()
    }

    public func play(data: Data) async throws {
        stop()

        #if os(iOS)
        configureAudioSessionForPlayback()
        #endif

        let newPlayer = try AVAudioPlayer(data: data)
        newPlayer.delegate = self
        guard newPlayer.prepareToPlay(), newPlayer.play() else {
            throw AudioPlaybackError.failedToStart
        }

        let playerID = ObjectIdentifier(newPlayer)
        self.player = newPlayer
        self.activePlayerID = playerID

        try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
        }
    }

    public func stop() {
        activePlayerID = nil
        if let existing = player {
            existing.delegate = nil
            existing.stop()
            player = nil
        }
        resumePending(with: .success(()))
    }

    private func handleDidFinish(playerID: ObjectIdentifier) {
        guard activePlayerID == playerID else { return }
        activePlayerID = nil
        player = nil
        resumePending(with: .success(()))
    }

    private func handleDecodeError(playerID: ObjectIdentifier, error: (any Error)?) {
        guard activePlayerID == playerID else { return }
        activePlayerID = nil
        player = nil
        resumePending(with: .failure(error ?? AudioPlaybackError.decodeFailed))
    }

    private func resumePending(with result: Result<Void, any Error>) {
        guard let pending = continuation else { return }
        continuation = nil
        switch result {
        case .success:
            pending.resume()
        case .failure(let error):
            pending.resume(throwing: error)
        }
    }

    nonisolated public func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        let playerID = ObjectIdentifier(player)
        Task { @MainActor [weak self] in
            if flag {
                self?.handleDidFinish(playerID: playerID)
            } else {
                self?.handleDecodeError(playerID: playerID, error: AudioPlaybackError.decodeFailed)
            }
        }
    }

    nonisolated public func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: (any Error)?) {
        let playerID = ObjectIdentifier(player)
        let message = error?.localizedDescription
        Task { @MainActor [weak self] in
            _ = message
            self?.handleDecodeError(playerID: playerID, error: AudioPlaybackError.decodeFailed)
        }
    }

    #if os(iOS)
    private func configureAudioSessionForPlayback() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try? session.setActive(true)
    }
    #endif
}

/// Default `AVSpeechSynthesizer`-backed implementation of `SpeechSynthesizing` for macOS 15+ and iOS 18+.
@MainActor
public final class AVSpeechSynthesizerAdapter: NSObject, SpeechSynthesizing, AVSpeechSynthesizerDelegate {
    private let synthesizer: AVSpeechSynthesizer
    private var activeUtteranceID: ObjectIdentifier?
    private var continuation: CheckedContinuation<Void, Never>?

    public override init() {
        self.synthesizer = AVSpeechSynthesizer()
        super.init()
        self.synthesizer.delegate = self
    }

    public func speak(_ text: String, language: String) async {
        stop()

        #if os(iOS)
        configureAudioSessionForPlayback()
        #endif

        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: language)
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate

        let utteranceID = ObjectIdentifier(utterance)
        activeUtteranceID = utteranceID

        await withCheckedContinuation { continuation in
            self.continuation = continuation
            self.synthesizer.speak(utterance)
        }
    }

    public func stop() {
        activeUtteranceID = nil
        if synthesizer.isSpeaking || synthesizer.isPaused {
            synthesizer.stopSpeaking(at: .immediate)
        }
        resumePending()
    }

    private func handleUtteranceEnded(utteranceID: ObjectIdentifier) {
        guard activeUtteranceID == utteranceID else { return }
        activeUtteranceID = nil
        resumePending()
    }

    private func resumePending() {
        guard let pending = continuation else { return }
        continuation = nil
        pending.resume()
    }

    nonisolated public func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        let utteranceID = ObjectIdentifier(utterance)
        Task { @MainActor [weak self] in
            self?.handleUtteranceEnded(utteranceID: utteranceID)
        }
    }

    nonisolated public func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        let utteranceID = ObjectIdentifier(utterance)
        Task { @MainActor [weak self] in
            self?.handleUtteranceEnded(utteranceID: utteranceID)
        }
    }

    #if os(iOS)
    private func configureAudioSessionForPlayback() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try? session.setActive(true)
    }
    #endif
}
