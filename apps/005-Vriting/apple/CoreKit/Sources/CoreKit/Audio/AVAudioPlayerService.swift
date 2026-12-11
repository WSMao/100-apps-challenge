import AVFoundation
import Foundation

@MainActor
public final class AVAudioPlayerService: NSObject, AudioPlaying, AVAudioPlayerDelegate {
    public private(set) var playingURL: URL?
    private let audioSession: AudioSessionConfiguring
    private var player: AVAudioPlayer?
    private var onFinishHandler: (@MainActor () -> Void)?
    private var isPlaybackSessionActive = false

    public init(audioSession: AudioSessionConfiguring? = nil) {
        self.audioSession = audioSession ?? PlatformAudioSessionConfigurator.makeDefault()
        super.init()
    }

    public func play(url: URL, onFinish: @escaping @MainActor () -> Void) throws {
        stop()
        try audioSession.activateForPlayback()
        isPlaybackSessionActive = true

        do {
            let audioPlayer = try AVAudioPlayer(contentsOf: url)
            audioPlayer.delegate = self
            audioPlayer.prepareToPlay()
            audioPlayer.play()
            self.player = audioPlayer
            self.playingURL = url
            self.onFinishHandler = onFinish
        } catch {
            deactivatePlaybackSessionIfNeeded()
            throw error
        }
    }

    public func stop() {
        player?.stop()
        player = nil
        playingURL = nil
        onFinishHandler = nil
        deactivatePlaybackSessionIfNeeded()
    }

    public nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor [weak self] in
            guard let self, self.player === player else { return }
            let callback = self.onFinishHandler
            self.player = nil
            self.playingURL = nil
            self.onFinishHandler = nil
            self.deactivatePlaybackSessionIfNeeded()
            callback?()
        }
    }

    public nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: (any Error)?) {
        Task { @MainActor [weak self] in
            guard let self, self.player === player else { return }
            let callback = self.onFinishHandler
            self.player = nil
            self.playingURL = nil
            self.onFinishHandler = nil
            self.deactivatePlaybackSessionIfNeeded()
            callback?()
        }
    }

    private func deactivatePlaybackSessionIfNeeded() {
        guard isPlaybackSessionActive else { return }
        isPlaybackSessionActive = false
        audioSession.deactivateAfterPlayback()
    }
}
