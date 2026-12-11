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

private final class CaptureGate: @unchecked Sendable {
    private let lock = NSLock()
    private var isCapturing = false
    private var levelHandler: (@Sendable (Float) -> Void)?

    var active: Bool {
        lock.lock()
        let value = isCapturing
        lock.unlock()
        return value
    }

    func beginCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) {
        lock.lock()
        isCapturing = true
        levelHandler = onLevelUpdate
        lock.unlock()
    }

    func endCapture() {
        lock.lock()
        isCapturing = false
        levelHandler = nil
        lock.unlock()
    }

    func currentLevelHandlerIfCapturing() -> (@Sendable (Float) -> Void)? {
        lock.lock()
        let handler = isCapturing ? levelHandler : nil
        lock.unlock()
        return handler
    }
}

@MainActor
protocol AudioCaptureEngineHandle: AnyObject {
    var notificationObject: AnyObject? { get }
    func stopAndRemoveTap()
}

extension AudioCaptureEngineHandle {
    var notificationObject: AnyObject? { nil }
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

    var notificationObject: AnyObject? { engine }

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
public final class AVAudioEngineCaptureService: AudioCapturing, BackgroundAudioStandbyControlling {
    private let targetSampleRate: Double = 16_000
    private let audioSession: AudioSessionConfiguring
    private let notificationCenter: NotificationCenter
    private let interruptionNotificationName: Notification.Name?
    private let configChangeNotificationName: Notification.Name?
    private let isInterruptionBegan: @Sendable (Notification) -> Bool
    private let engineStarter: AudioCaptureEngineStarter

    private var activeEngine: AudioCaptureEngineHandle?
    private var interruptionObserver: InterruptionObserverToken?
    private var configChangeObserver: InterruptionObserverToken?
    private var captureGeneration: UInt64 = 0
    private let accumulator = SampleBufferAccumulator()
    private let captureGate = CaptureGate()
    private var startedAt: Date?
    private var wasInterrupted = false

    public private(set) var isBackgroundStandbyActive = false
    public var onBackgroundStandbyChanged: (@MainActor (Bool) -> Void)?
    public var onInterruption: (@MainActor () -> Void)?

    public init(
        audioSession: AudioSessionConfiguring? = nil,
        notificationCenter: NotificationCenter = .default
    ) {
        self.audioSession = audioSession ?? PlatformAudioSessionConfigurator.makeDefault()
        self.notificationCenter = notificationCenter
        self.interruptionNotificationName = Self.defaultInterruptionNotificationName
        self.configChangeNotificationName = Self.defaultConfigChangeNotificationName
        self.isInterruptionBegan = Self.defaultIsInterruptionBegan
        self.engineStarter = Self.defaultEngineStarter
    }

    init(
        audioSession: AudioSessionConfiguring,
        notificationCenter: NotificationCenter = .default,
        interruptionNotificationName: Notification.Name? = AVAudioEngineCaptureService.defaultInterruptionNotificationName,
        configChangeNotificationName: Notification.Name? = nil,
        isInterruptionBegan: @escaping @Sendable (Notification) -> Bool = AVAudioEngineCaptureService.defaultIsInterruptionBegan,
        engineStarter: @escaping AudioCaptureEngineStarter
    ) {
        self.audioSession = audioSession
        self.notificationCenter = notificationCenter
        self.interruptionNotificationName = interruptionNotificationName
        self.configChangeNotificationName = configChangeNotificationName
        self.isInterruptionBegan = isInterruptionBegan
        self.engineStarter = engineStarter
    }

    public func enableBackgroundStandby() throws {
        if isBackgroundStandbyActive, activeEngine != nil {
            return
        }
        if activeEngine == nil {
            try startUnderlyingEngine()
        }
        isBackgroundStandbyActive = true
        onBackgroundStandbyChanged?(true)
    }

    public func disableBackgroundStandby() {
        let wasCapturing = captureGate.active
        let hadStandby = isBackgroundStandbyActive
        captureGate.endCapture()
        startedAt = nil
        accumulator.reset()
        isBackgroundStandbyActive = false
        if !wasCapturing {
            wasInterrupted = false
        }
        tearDownUnderlyingEngineIfNeeded()
        if hadStandby {
            onBackgroundStandbyChanged?(false)
        }
    }

    public func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws {
        guard !captureGate.active else {
            throw AudioCaptureError.alreadyRecording
        }

        if isBackgroundStandbyActive, activeEngine != nil {
            wasInterrupted = false
            accumulator.reset()
            startedAt = Date()
            captureGate.beginCapture(onLevelUpdate: onLevelUpdate)
            return
        }

        guard activeEngine == nil else {
            throw AudioCaptureError.alreadyRecording
        }

        wasInterrupted = false
        accumulator.reset()
        startedAt = Date()
        captureGate.beginCapture(onLevelUpdate: onLevelUpdate)
        do {
            try startUnderlyingEngine()
        } catch {
            captureGate.endCapture()
            startedAt = nil
            throw error
        }
    }

    public func stopCapture() async throws -> CapturedAudio {
        guard captureGate.active, activeEngine != nil else {
            if wasInterrupted {
                wasInterrupted = false
                throw AudioCaptureError.interrupted
            }
            throw AudioCaptureError.notRecording
        }

        captureGate.endCapture()
        if !isBackgroundStandbyActive {
            tearDownUnderlyingEngineIfNeeded()
        }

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
        captureGate.endCapture()
        wasInterrupted = false
        startedAt = nil
        accumulator.reset()
        if !isBackgroundStandbyActive {
            tearDownUnderlyingEngineIfNeeded()
        }
    }

    private func startUnderlyingEngine() throws {
        try audioSession.activateForRecording()
        let gate = self.captureGate
        let accumulator = self.accumulator
        let startedEngine: AudioCaptureEngineHandle
        do {
            startedEngine = try engineStarter(
                targetSampleRate,
                { level in
                    gate.currentLevelHandlerIfCapturing()?(level)
                },
                { samples in
                    guard gate.active else { return }
                    accumulator.append(samples)
                }
            )
        } catch {
            audioSession.deactivateAfterRecording()
            throw error
        }

        self.activeEngine = startedEngine
        captureGeneration &+= 1
        let gen = captureGeneration
        registerInterruptionObserverIfNeeded(forGeneration: gen)
        registerConfigChangeObserverIfNeeded(forGeneration: gen, observedObject: startedEngine.notificationObject)
    }

    private func tearDownUnderlyingEngineIfNeeded() {
        captureGeneration &+= 1
        interruptionObserver = nil
        configChangeObserver = nil
        if let audioEngine = activeEngine {
            audioEngine.stopAndRemoveTap()
            activeEngine = nil
            audioSession.deactivateAfterRecording()
        }
    }

    // MARK: - Interruption & Route Change Handling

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

    private func registerConfigChangeObserverIfNeeded(forGeneration generation: UInt64, observedObject: AnyObject?) {
        guard let name = configChangeNotificationName else { return }
        let token = notificationCenter.addObserver(forName: name, object: observedObject, queue: nil) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.handleConfigurationChange(expectedGeneration: generation)
            }
        }
        configChangeObserver = InterruptionObserverToken(notificationCenter: notificationCenter, token: token)
    }

    private func handleConfigurationChange(expectedGeneration: UInt64) {
        guard captureGeneration == expectedGeneration, let oldEngine = activeEngine else { return }
        let shouldPreserveStandby = isBackgroundStandbyActive || captureGate.active
        guard shouldPreserveStandby else { return }

        captureGeneration &+= 1
        interruptionObserver = nil
        configChangeObserver = nil
        oldEngine.stopAndRemoveTap()
        activeEngine = nil
        audioSession.deactivateAfterRecording()

        do {
            try startUnderlyingEngine()
        } catch {
            let wasCapturing = captureGate.active
            captureGate.endCapture()
            startedAt = nil
            accumulator.reset()
            let hadStandby = isBackgroundStandbyActive
            isBackgroundStandbyActive = false
            wasInterrupted = wasCapturing
            if hadStandby {
                onBackgroundStandbyChanged?(false)
            }
            if wasCapturing {
                onInterruption?()
            }
        }
    }

    private func handleInterruptionBegan(expectedGeneration: UInt64) {
        guard captureGeneration == expectedGeneration, let audioEngine = activeEngine else { return }
        let wasCapturing = captureGate.active
        let hadStandby = isBackgroundStandbyActive

        captureGeneration &+= 1
        interruptionObserver = nil
        configChangeObserver = nil
        captureGate.endCapture()
        audioEngine.stopAndRemoveTap()
        activeEngine = nil
        startedAt = nil
        accumulator.reset()
        isBackgroundStandbyActive = false
        wasInterrupted = wasCapturing
        audioSession.deactivateAfterRecording()

        if hadStandby {
            onBackgroundStandbyChanged?(false)
        }
        if wasCapturing {
            onInterruption?()
        }
    }

    // MARK: - Platform Defaults

    #if os(iOS)
    nonisolated static let defaultInterruptionNotificationName: Notification.Name? = AVAudioSession.interruptionNotification
    nonisolated static let defaultConfigChangeNotificationName: Notification.Name? = .AVAudioEngineConfigurationChange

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
    nonisolated static let defaultConfigChangeNotificationName: Notification.Name? = nil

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

        #if os(iOS)
        // Attach a silent zero-output source node so CoreAudio keeps the background
        // hardware context alive while remaining completely muted and mixable.
        let outputFormat = audioEngine.outputNode.outputFormat(forBus: 0)
        if let silentFormat = (outputFormat.sampleRate > 0 && outputFormat.channelCount > 0)
            ? outputFormat
            : AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1) {
            let silentSource = AVAudioSourceNode(format: silentFormat) { _, _, _, audioBufferList in
                let ablPointer = UnsafeMutableAudioBufferListPointer(audioBufferList)
                for buffer in ablPointer {
                    if let mData = buffer.mData {
                        memset(mData, 0, Int(buffer.mDataByteSize))
                    }
                }
                return noErr
            }
            audioEngine.attach(silentSource)
            audioEngine.connect(silentSource, to: audioEngine.mainMixerNode, format: silentFormat)
            audioEngine.mainMixerNode.outputVolume = 0
        }
        #endif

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
