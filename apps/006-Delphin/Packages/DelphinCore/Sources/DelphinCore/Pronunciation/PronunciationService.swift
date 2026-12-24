import Foundation
import Observation

/// Unified pronunciation playback service for single words and full sentences.
@MainActor
@Observable
public final class PronunciationService {
    public private(set) var activeTarget: PlaybackTarget?

    private let audioPlayer: any AudioDataPlaying
    private let speechSynthesizer: any SpeechSynthesizing
    private let httpTransport: any HTTPTransporting
    private let audioCache: AudioCache
    private let speechLanguage: String
    private let audioDownloadTimeout: TimeInterval
    private var playbackGeneration: UInt64 = 0

    public init(
        audioPlayer: (any AudioDataPlaying)? = nil,
        speechSynthesizer: (any SpeechSynthesizing)? = nil,
        httpTransport: any HTTPTransporting = URLSessionHTTPTransport(),
        audioCache: AudioCache = AudioCache.defaultDiskCache(),
        speechLanguage: String = "en-US",
        audioDownloadTimeout: TimeInterval = 5.0
    ) {
        self.audioPlayer = audioPlayer ?? AVAudioDataPlayer()
        self.speechSynthesizer = speechSynthesizer ?? AVSpeechSynthesizerAdapter()
        self.httpTransport = httpTransport
        self.audioCache = audioCache
        self.speechLanguage = speechLanguage
        self.audioDownloadTimeout = audioDownloadTimeout
    }

    public func playWord(_ word: String, audioURL: URL?) async {
        stop()

        let trimmed = word.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return
        }

        let generation = playbackGeneration
        activeTarget = .word(trimmed)

        if let audioURL, let audioData = await loadAudioData(from: audioURL) {
            guard playbackGeneration == generation else { return }
            do {
                try await audioPlayer.play(data: audioData)
                if playbackGeneration == generation {
                    activeTarget = nil
                }
                return
            } catch {
                // Only evict cache and fall back if we weren't interrupted by a newer request or stop().
                guard playbackGeneration == generation else { return }
                await audioCache.remove(for: audioURL)
            }
        }

        guard playbackGeneration == generation else { return }
        await speechSynthesizer.speak(trimmed, language: speechLanguage)

        if playbackGeneration == generation {
            activeTarget = nil
        }
    }

    public func playSentence(_ text: String, id: String) async {
        stop()

        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return
        }

        let generation = playbackGeneration
        activeTarget = .sentence(id: id, text: trimmed)

        await speechSynthesizer.speak(trimmed, language: speechLanguage)

        if playbackGeneration == generation {
            activeTarget = nil
        }
    }

    public func stop() {
        playbackGeneration &+= 1
        activeTarget = nil
        audioPlayer.stop()
        speechSynthesizer.stop()
    }

    private func loadAudioData(from url: URL) async -> Data? {
        if let cached = await audioCache.data(for: url) {
            return cached
        }

        var request = URLRequest(url: url, timeoutInterval: audioDownloadTimeout)
        request.httpMethod = "GET"

        do {
            let (data, response) = try await httpTransport.data(for: request)
            guard let httpResponse = response as? HTTPURLResponse,
                  (200...299).contains(httpResponse.statusCode),
                  !data.isEmpty else {
                return nil
            }
            await audioCache.store(data, for: url)
            return data
        } catch {
            return nil
        }
    }
}
