import AVFoundation
import Foundation

@MainActor
public final class AVAudioPlayerService: NSObject, AudioPlaying, AVAudioPlayerDelegate {
    public private(set) var playingURL: URL?
    private var player: AVAudioPlayer?
    private var onFinishHandler: (@MainActor () -> Void)?

    public override init() {
        super.init()
    }

    public func play(url: URL, onFinish: @escaping @MainActor () -> Void) throws {
        stop()
        let audioPlayer = try AVAudioPlayer(contentsOf: url)
        audioPlayer.delegate = self
        audioPlayer.prepareToPlay()
        audioPlayer.play()
        self.player = audioPlayer
        self.playingURL = url
        self.onFinishHandler = onFinish
    }

    public func stop() {
        player?.stop()
        player = nil
        playingURL = nil
        onFinishHandler = nil
    }

    public nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor [weak self] in
            guard let self else { return }
            let callback = self.onFinishHandler
            self.player = nil
            self.playingURL = nil
            self.onFinishHandler = nil
            callback?()
        }
    }
}
