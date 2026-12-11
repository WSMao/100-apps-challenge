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
protocol AudioCaptureEngineHandle: AnyObject {
    func stopAndRemoveTap()
}

typealias AudioCaptureEngineStarter = @MainActor (
    _ targetSampleRate: Double,
    _ onLevelUpdate: @escaping @Sendable (Float) -> Void,
    _ onConvertedSamples: @escaping @Sendable (UnsafeBufferPointer<Float>) -> Void
) throws -> AudioCaptureEngineHandle

@MainActor
private final class LiveAVAudioEngineHandle: AudioCaptureEngineHandle {
    private let engine: AVAudioEngine

    init(engine: AVAudioEngine) {
        self.engine = engine
    }

    func stopAndRemoveTap() {
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
    }
}

private final class InterruptionObserverToken: @unchecked Sendable {
    private let notificationCenter: NotificationCenter
    private let token: NSObjectProtocol

    init(notificationCenter: NotificationCenter, token: NSObjectProtocol) {
        self.notificationCenter = notificationCenter
        self.token = token
    }

    deinit {
        notificationCenter.removeObserver(token)
    }
}

@MainActor
public final class AVAudioEngineCaptureService: AudioCapturing {
    private let targetSampleRate: Double = 16_000
    private let audioSession: AudioSessionConfiguring
    private let notificationCenter: NotificationCenter
    private let interruptionNotificationName: Notification.Name?
    private let isInterruptionBegan: @Sendable (Notification) -> Bool
    private let engineStarter: AudioCaptureEngineStarter

    private var activeEngine: AudioCaptureEngineHandle?
    private var interruptionObserver: InterruptionObserverToken?
    private var captureGeneration: UInt64 = 0
    private let accumulator = SampleBufferAccumulator()
    private var startedAt: Date?
    private var wasInterrupted = false

    public var onInterruption: (@MainActor () -> Void)?

    public init(
        audioSession: AudioSessionConfiguring? = nil,
        notificationCenter: NotificationCenter = .default
    ) {
        self.audioSession = audioSession ?? PlatformAudioSessionConfigurator.makeDefault()
        self.notificationCenter = notificationCenter
        self.interruptionNotificationName = Self.defaultInterruptionNotificationName
        self.isInterruptionBegan = Self.defaultIsInterruptionBegan
        self.engineStarter = Self.defaultEngineStarter
    }

    init(
        audioSession: AudioSessionConfiguring,
        notificationCenter: NotificationCenter = .default,
        interruptionNotificationName: Notification.Name? = AVAudioEngineCaptureService.defaultInterruptionNotificationName,
        isInterruptionBegan: @escaping @Sendable (Notification) -> Bool = AVAudioEngineCaptureService.defaultIsInterruptionBegan,
        engineStarter: @escaping AudioCaptureEngineStarter
    ) {
        self.audioSession = audioSession
        self.notificationCenter = notificationCenter
        self.interruptionNotificationName = interruptionNotificationName
        self.isInterruptionBegan = isInterruptionBegan
        self.engineStarter = engineStarter
    }

    public func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws {
        guard activeEngine == nil else {
            throw AudioCaptureError.alreadyRecording
        }

        wasInterrupted = false
        try audioSession.activateForRecording()
        accumulator.reset()

        let accumulator = self.accumulator
        let startedEngine: AudioCaptureEngineHandle
        do {
            startedEngine = try engineStarter(targetSampleRate, onLevelUpdate) { samples in
                accumulator.append(samples)
            }
        } catch {
            audioSession.deactivateAfterRecording()
            throw error
        }

        self.activeEngine = startedEngine
        self.startedAt = Date()
        captureGeneration &+= 1
        registerInterruptionObserverIfNeeded(forGeneration: captureGeneration)
    }

    public func stopCapture() async throws -> CapturedAudio {
        guard let audioEngine = activeEngine else {
            if wasInterrupted {
                wasInterrupted = false
                throw AudioCaptureError.interrupted
            }
            throw AudioCaptureError.notRecording
        }

        captureGeneration &+= 1
        interruptionObserver = nil
        audioEngine.stopAndRemoveTap()
        activeEngine = nil
        audioSession.deactivateAfterRecording()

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
        captureGeneration &+= 1
        interruptionObserver = nil
        wasInterrupted = false
        if let audioEngine = activeEngine {
            audioEngine.stopAndRemoveTap()
            activeEngine = nil
            audioSession.deactivateAfterRecording()
        }
        startedAt = nil
        accumulator.reset()
    }

    // MARK: - Interruption Handling

    private func registerInterruptionObserverIfNeeded(forGeneration generation: UInt64) {
        guard let name = interruptionNotificationName else { return }
        let checkBegan = isInterruptionBegan
        let token = notificationCenter.addObserver(forName: name, object: nil, queue: nil) { [weak self] notification in
            guard checkBegan(notification) else { return }
            if Thread.isMainThread {
                MainActor.assumeIsolated {
                    self?.handleInterruptionBegan(expectedGeneration: generation)
                }
            } else {
                Task { @MainActor [weak self] in
                    self?.handleInterruptionBegan(expectedGeneration: generation)
                }
            }
        }
        interruptionObserver = InterruptionObserverToken(notificationCenter: notificationCenter, token: token)
    }

    private func handleInterruptionBegan(expectedGeneration: UInt64) {
        guard captureGeneration == expectedGeneration, let audioEngine = activeEngine else { return }
        captureGeneration &+= 1
        interruptionObserver = nil
        audioEngine.stopAndRemoveTap()
        activeEngine = nil
        startedAt = nil
        accumulator.reset()
        wasInterrupted = true
        audioSession.deactivateAfterRecording()
        onInterruption?()
    }

    // MARK: - Platform Defaults

    #if os(iOS)
    nonisolated static let defaultInterruptionNotificationName: Notification.Name? = AVAudioSession.interruptionNotification

    nonisolated static let defaultIsInterruptionBegan: @Sendable (Notification) -> Bool = { notification in
        let rawValue = notification.userInfo?[AVAudioSessionInterruptionTypeKey]
        guard let rawType = (rawValue as? UInt) ?? (rawValue as? NSNumber)?.uintValue,
              let type = AVAudioSession.InterruptionType(rawValue: rawType) else {
            return false
        }
        return type == .began
    }
    #else
    nonisolated static let defaultInterruptionNotificationName: Notification.Name? = nil

    nonisolated static let defaultIsInterruptionBegan: @Sendable (Notification) -> Bool = { _ in
        false
    }
    #endif

    private static func defaultEngineStarter(
        targetSampleRate: Double,
        onLevelUpdate: @escaping @Sendable (Float) -> Void,
        onConvertedSamples: @escaping @Sendable (UnsafeBufferPointer<Float>) -> Void
    ) throws -> AudioCaptureEngineHandle {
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
                onConvertedSamples(slice)
            }
        }

        do {
            audioEngine.prepare()
            try audioEngine.start()
        } catch {
            inputNode.removeTap(onBus: 0)
            throw AudioCaptureError.engineFailure(error.localizedDescription)
        }

        return LiveAVAudioEngineHandle(engine: audioEngine)
    }
}
