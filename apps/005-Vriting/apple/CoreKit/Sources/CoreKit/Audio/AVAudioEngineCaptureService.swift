import AVFoundation
import Foundation

private final class SampleBufferAccumulator: @unchecked Sendable {
    private let lock = NSLock()
    private var samples: [Float] = []

    func append(_ newSamples: UnsafeBufferPointer<Float>) {
        lock.lock()
        samples.append(contentsOf: newSamples)
        lock.unlock()
    }

    func drain() -> [Float] {
        lock.lock()
        let result = samples
        samples.removeAll(keepingCapacity: false)
        lock.unlock()
        return result
    }

    func reset() {
        lock.lock()
        samples.removeAll(keepingCapacity: false)
        lock.unlock()
    }
}

@MainActor
public final class AVAudioEngineCaptureService: AudioCapturing {
    private let targetSampleRate: Double = 16_000
    private var engine: AVAudioEngine?
    private let accumulator = SampleBufferAccumulator()
    private var startedAt: Date?

    public init() {}

    public func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws {
        guard engine == nil else {
            throw AudioCaptureError.alreadyRecording
        }

        let audioEngine = AVAudioEngine()
        let inputNode = audioEngine.inputNode
        let inputFormat = inputNode.outputFormat(forBus: 0)

        guard inputFormat.sampleRate > 0, inputFormat.channelCount > 0 else {
            throw AudioCaptureError.engineFailure("No audio input device available.")
        }

        guard let targetFormat = AVAudioFormat(
            commonFormat: .pcmFormatFloat32,
            sampleRate: targetSampleRate,
            channels: 1,
            interleaved: false
        ), let converter = AVAudioConverter(from: inputFormat, to: targetFormat) else {
            throw AudioCaptureError.engineFailure("Unable to configure 16kHz mono audio converter.")
        }

        accumulator.reset()
        let accumulator = self.accumulator
        let sampleRateRatio = targetSampleRate / inputFormat.sampleRate

        inputNode.installTap(onBus: 0, bufferSize: 1024, format: inputFormat) { buffer, _ in
            // Compute sub-window dBFS levels for responsive live waveform display
            if let channelData = buffer.floatChannelData?[0], buffer.frameLength > 0 {
                let sampleBuffer = UnsafeBufferPointer(start: channelData, count: Int(buffer.frameLength))
                let levels = AudioMetering.subWindowNormalizedLevels(
                    samples: sampleBuffer,
                    sampleRate: inputFormat.sampleRate
                )
                for level in levels {
                    onLevelUpdate(level)
                }
            }

            let outputCapacity = AVAudioFrameCount(max(1, Int(ceil(Double(buffer.frameLength) * sampleRateRatio)) + 16))
            guard let convertedBuffer = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: outputCapacity) else {
                return
            }

            var consumed = false
            var conversionError: NSError?
            let status = converter.convert(to: convertedBuffer, error: &conversionError) { _, outStatus in
                if consumed {
                    outStatus.pointee = .noDataNow
                    return nil
                }
                consumed = true
                outStatus.pointee = .haveData
                return buffer
            }

            if (status == .haveData || status == .inputRanDry),
               let channelPtr = convertedBuffer.floatChannelData?[0],
               convertedBuffer.frameLength > 0 {
                let slice = UnsafeBufferPointer(start: channelPtr, count: Int(convertedBuffer.frameLength))
                accumulator.append(slice)
            }
        }

        do {
            audioEngine.prepare()
            try audioEngine.start()
        } catch {
            inputNode.removeTap(onBus: 0)
            throw AudioCaptureError.engineFailure(error.localizedDescription)
        }

        self.engine = audioEngine
        self.startedAt = Date()
    }

    public func stopCapture() async throws -> CapturedAudio {
        guard let audioEngine = engine else {
            throw AudioCaptureError.notRecording
        }

        audioEngine.inputNode.removeTap(onBus: 0)
        audioEngine.stop()
        engine = nil

        let duration = startedAt.map { Date().timeIntervalSince($0) } ?? 0
        startedAt = nil

        let samples = accumulator.drain()
        guard !samples.isEmpty else {
            throw AudioCaptureError.emptyAudio
        }
        guard AudioMetering.hasSpeechActivity(samples: samples, sampleRate: targetSampleRate) else {
            throw AudioCaptureError.noSpeechDetected
        }

        let wavData = WAVEncoder.encodePCM16Mono(samples: samples, sampleRate: UInt32(targetSampleRate))
        return CapturedAudio(data: wavData, mimeType: "audio/wav", duration: max(duration, Double(samples.count) / targetSampleRate))
    }

    public func cancelCapture() async {
        if let audioEngine = engine {
            audioEngine.inputNode.removeTap(onBus: 0)
            audioEngine.stop()
            engine = nil
        }
        startedAt = nil
        accumulator.reset()
    }
}
