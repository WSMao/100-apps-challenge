import Foundation

public enum AudioMetering: Sendable {
    public static let minDecibels: Float = -52.0
    public static let maxDecibels: Float = -12.0
    public static let speechActivityRMSThreshold: Float = 0.008
    public static let minimumSpeechDurationSeconds: TimeInterval = 0.2

    /// Maps linear PCM Float32 RMS into [0, 1] using a logarithmic dBFS speech scale.
    public static func normalizedLevel(fromRMS rms: Float) -> Float {
        guard rms > 1e-6 else {
            return 0
        }
        let db = 20.0 * log10f(rms)
        let normalized = (db - minDecibels) / (maxDecibels - minDecibels)
        return min(1.0, max(0.0, normalized))
    }

    /// Splits a CoreAudio buffer into short sub-windows (~25ms) so transient syllables are not smoothed away.
    public static func subWindowNormalizedLevels(
        samples: UnsafeBufferPointer<Float>,
        sampleRate: Double,
        windowDuration: TimeInterval = 0.025
    ) -> [Float] {
        guard !samples.isEmpty else {
            return []
        }

        let effectiveRate = max(sampleRate, 1)
        let windowFrames = max(1, Int((effectiveRate * windowDuration).rounded()))
        var levels: [Float] = []
        levels.reserveCapacity(max(1, (samples.count + windowFrames - 1) / windowFrames))

        var start = 0
        while start < samples.count {
            let end = min(samples.count, start + windowFrames)
            let rms = windowRMS(samples: samples, start: start, end: end)
            levels.append(normalizedLevel(fromRMS: rms))
            start = end
        }
        return levels
    }

    /// Returns true if the captured PCM clip is long enough and contains at least one ~25ms speech-energy window.
    public static func hasSpeechActivity(samples: [Float], sampleRate: Double) -> Bool {
        let effectiveRate = max(sampleRate, 1)
        let duration = Double(samples.count) / effectiveRate
        guard !samples.isEmpty, duration >= minimumSpeechDurationSeconds else {
            return false
        }

        let windowFrames = max(1, Int((effectiveRate * 0.025).rounded()))
        return samples.withUnsafeBufferPointer { buffer in
            var start = 0
            while start < buffer.count {
                let end = min(buffer.count, start + windowFrames)
                if windowRMS(samples: buffer, start: start, end: end) >= speechActivityRMSThreshold {
                    return true
                }
                start = end
            }
            return false
        }
    }

    private static func windowRMS(samples: UnsafeBufferPointer<Float>, start: Int, end: Int) -> Float {
        let count = end - start
        guard count > 0 else { return 0 }
        var sumOfSquares: Float = 0
        for index in start..<end {
            let sample = samples[index]
            sumOfSquares += sample * sample
        }
        return sqrtf(sumOfSquares / Float(count))
    }
}
