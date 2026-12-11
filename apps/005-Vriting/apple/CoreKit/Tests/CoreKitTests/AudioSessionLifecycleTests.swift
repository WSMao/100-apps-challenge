import AVFoundation
import Foundation
import Testing
@testable import CoreKit

@MainActor
private final class StubCaptureEngineHandle: AudioCaptureEngineHandle {
    private(set) var stopCount = 0

    func stopAndRemoveTap() {
        stopCount += 1
    }
}

@MainActor
private final class MockAudioSessionConfigurator: AudioSessionConfiguring {
    enum Event: Equatable {
        case activateForRecording
        case deactivateAfterRecording
        case activateForPlayback
        case deactivateAfterPlayback
    }

    var events: [Event] = []
    var recordingActivationError: Error?
    var playbackActivationError: Error?

    func activateForRecording() throws {
        events.append(.activateForRecording)
        if let recordingActivationError {
            throw recordingActivationError
        }
    }

    func deactivateAfterRecording() {
        events.append(.deactivateAfterRecording)
    }

    func activateForPlayback() throws {
        events.append(.activateForPlayback)
        if let playbackActivationError {
            throw playbackActivationError
        }
    }

    func deactivateAfterPlayback() {
        events.append(.deactivateAfterPlayback)
    }
}

@Suite("Ticket #225 — Audio Session Lifecycle")
@MainActor
struct AudioSessionLifecycleTests {
    private static func postSynchronouslyFromBackground(
        center: NotificationCenter,
        name: Notification.Name,
        userInfo: [String: String]
    ) {
        let posted = DispatchSemaphore(value: 0)
        DispatchQueue.global(qos: .userInitiated).async {
            center.post(name: name, object: nil, userInfo: userInfo)
            posted.signal()
        }
        posted.wait()
    }
    @Test("AVAudioEngineCaptureService activates audio session before starting and fails cleanly if activation throws")
    func captureFailsCleanlyWhenSessionActivationThrows() throws {
        let session = MockAudioSessionConfigurator()
        session.recordingActivationError = AudioCaptureError.engineFailure("Audio session rejected")
        let capture = AVAudioEngineCaptureService(audioSession: session)

        #expect(throws: AudioCaptureError.engineFailure("Audio session rejected")) {
            try capture.startCapture { _ in }
        }
        #expect(session.events == [.activateForRecording])
    }

    @Test("AVAudioEngineCaptureService cancelCapture is safe when idle and does not spuriously deactivate session")
    func cancelCaptureWhenIdleDoesNotDeactivate() async {
        let session = MockAudioSessionConfigurator()
        let capture = AVAudioEngineCaptureService(audioSession: session)

        await capture.cancelCapture()
        #expect(session.events.isEmpty)
    }

    @Test("AVAudioPlayerService activates and deactivates playback session around valid audio playback")
    func playerManagesPlaybackAudioSessionLifecycle() throws {
        let session = MockAudioSessionConfigurator()
        let player = AVAudioPlayerService(audioSession: session)

        let wavData = WAVEncoder.encodePCM16Mono(samples: Array(repeating: 0.1, count: 1_600), sampleRate: 16_000)
        let tempURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("vriting-playback-\(UUID().uuidString).wav")
        try wavData.write(to: tempURL)
        defer { try? FileManager.default.removeItem(at: tempURL) }

        try player.play(url: tempURL) {}
        #expect(player.playingURL == tempURL)
        #expect(session.events == [.activateForPlayback])

        player.stop()
        #expect(player.playingURL == nil)
        #expect(session.events == [.activateForPlayback, .deactivateAfterPlayback])

        // Calling stop again when idle must not double-deactivate
        player.stop()
        #expect(session.events == [.activateForPlayback, .deactivateAfterPlayback])
    }

    @Test("AVAudioPlayerService deactivates playback session if audio file fails to load")
    func playerDeactivatesSessionWhenFileLoadFails() {
        let session = MockAudioSessionConfigurator()
        let player = AVAudioPlayerService(audioSession: session)
        let missingURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("does-not-exist-\(UUID().uuidString).wav")

        #expect(throws: (any Error).self) {
            try player.play(url: missingURL) {}
        }
        #expect(player.playingURL == nil)
        #expect(session.events == [.activateForPlayback, .deactivateAfterPlayback])
    }

    @Test("AVAudioEngineCaptureService stops engine and deactivates session cleanly on interruption began")
    func captureStopsAndCleansUpOnInterruptionBegan() async throws {
        let session = MockAudioSessionConfigurator()
        let center = NotificationCenter()
        let notificationName = Notification.Name("TestAudioSessionInterruption")
        var createdHandles: [StubCaptureEngineHandle] = []

        let capture = AVAudioEngineCaptureService(
            audioSession: session,
            notificationCenter: center,
            interruptionNotificationName: notificationName,
            isInterruptionBegan: { ($0.userInfo?["type"] as? String) == "began" },
            engineStarter: { _, _, _ in
                let handle = StubCaptureEngineHandle()
                createdHandles.append(handle)
                return handle
            }
        )

        var interruptionCallbackCount = 0
        capture.onInterruption = {
            interruptionCallbackCount += 1
        }

        try capture.startCapture { _ in }
        #expect(createdHandles.count == 1)
        #expect(session.events == [.activateForRecording])

        // Post interruption began
        center.post(name: notificationName, object: nil, userInfo: ["type": "began"])

        #expect(createdHandles[0].stopCount == 1)
        #expect(session.events == [.activateForRecording, .deactivateAfterRecording])
        #expect(interruptionCallbackCount == 1)

        // Duplicate began notification must not double-stop or double-deactivate
        center.post(name: notificationName, object: nil, userInfo: ["type": "began"])
        #expect(createdHandles[0].stopCount == 1)
        #expect(session.events == [.activateForRecording, .deactivateAfterRecording])
        #expect(interruptionCallbackCount == 1)

        // Subsequent stopCapture throws .interrupted immediately instead of hanging
        await #expect(throws: AudioCaptureError.interrupted) {
            _ = try await capture.stopCapture()
        }

        // Subsequent cancelCapture is idempotent and does not double-deactivate
        await capture.cancelCapture()
        #expect(session.events == [.activateForRecording, .deactivateAfterRecording])

        // A fresh capture session can start cleanly after interruption
        try capture.startCapture { _ in }
        #expect(createdHandles.count == 2)
        #expect(session.events == [.activateForRecording, .deactivateAfterRecording, .activateForRecording])

        await capture.cancelCapture()
        #expect(createdHandles[1].stopCount == 1)
        #expect(session.events == [
            .activateForRecording,
            .deactivateAfterRecording,
            .activateForRecording,
            .deactivateAfterRecording
        ])
    }

    @Test("AVAudioEngineCaptureService ignores non-began interruptions and idle interruptions")
    func captureIgnoresNonBeganAndIdleInterruptions() async throws {
        let session = MockAudioSessionConfigurator()
        let center = NotificationCenter()
        let notificationName = Notification.Name("TestAudioSessionInterruption")
        let handle = StubCaptureEngineHandle()

        let capture = AVAudioEngineCaptureService(
            audioSession: session,
            notificationCenter: center,
            interruptionNotificationName: notificationName,
            isInterruptionBegan: { ($0.userInfo?["type"] as? String) == "began" },
            engineStarter: { _, _, _ in handle }
        )

        var interruptionCallbackCount = 0
        capture.onInterruption = {
            interruptionCallbackCount += 1
        }

        // Posting while idle must do nothing
        center.post(name: notificationName, object: nil, userInfo: ["type": "began"])
        #expect(session.events.isEmpty)
        #expect(interruptionCallbackCount == 0)

        try capture.startCapture { _ in }

        // Posting .ended or malformed payload during active recording must not stop capture
        center.post(name: notificationName, object: nil, userInfo: ["type": "ended"])
        center.post(name: notificationName, object: nil, userInfo: nil)
        #expect(handle.stopCount == 0)
        #expect(session.events == [.activateForRecording])
        #expect(interruptionCallbackCount == 0)

        // Clean stop removes observer; subsequent began notification does not fire callback
        await capture.cancelCapture()
        #expect(handle.stopCount == 1)
        #expect(session.events == [.activateForRecording, .deactivateAfterRecording])

        center.post(name: notificationName, object: nil, userInfo: ["type": "began"])
        #expect(handle.stopCount == 1)
        #expect(session.events == [.activateForRecording, .deactivateAfterRecording])
        #expect(interruptionCallbackCount == 0)
    }

    @Test("AVAudioEngineCaptureService handles interruption posted from a background thread")
    func captureHandlesBackgroundThreadInterruption() async throws {
        let session = MockAudioSessionConfigurator()
        let center = NotificationCenter()
        let notificationName = Notification.Name("TestAudioSessionBackgroundInterruption")
        let handle = StubCaptureEngineHandle()

        let capture = AVAudioEngineCaptureService(
            audioSession: session,
            notificationCenter: center,
            interruptionNotificationName: notificationName,
            isInterruptionBegan: { ($0.userInfo?["type"] as? String) == "began" },
            engineStarter: { _, _, _ in handle }
        )

        var interrupted = false
        capture.onInterruption = {
            interrupted = true
        }

        try capture.startCapture { _ in }

        await withCheckedContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                center.post(name: notificationName, object: nil, userInfo: ["type": "began"])
                continuation.resume()
            }
        }

        // Allow hopped @MainActor task to execute
        for _ in 0..<20 where !interrupted {
            try await Task.sleep(nanoseconds: 10_000_000)
        }

        #expect(interrupted)
        #expect(handle.stopCount == 1)
        #expect(session.events == [.activateForRecording, .deactivateAfterRecording])
    }

    @Test("AVAudioEngineCaptureService ignores stale background interruption after a new capture session starts")
    func captureIgnoresStaleBackgroundInterruptionForNewSession() async throws {
        let session = MockAudioSessionConfigurator()
        let center = NotificationCenter()
        let notificationName = Notification.Name("TestAudioSessionStaleBackgroundInterruption")
        var handles: [StubCaptureEngineHandle] = []

        let capture = AVAudioEngineCaptureService(
            audioSession: session,
            notificationCenter: center,
            interruptionNotificationName: notificationName,
            isInterruptionBegan: { ($0.userInfo?["type"] as? String) == "began" },
            engineStarter: { _, _, _ in
                let handle = StubCaptureEngineHandle()
                handles.append(handle)
                return handle
            }
        )

        var interruptionCount = 0
        capture.onInterruption = {
            interruptionCount += 1
        }

        // Start session 1
        try capture.startCapture { _ in }
        #expect(handles.count == 1)

        // Dispatch interruption from a background thread while keeping MainActor busy
        // long enough to cancel session 1 and start session 2 before the hopped Task executes.
        Self.postSynchronouslyFromBackground(
            center: center,
            name: notificationName,
            userInfo: ["type": "began"]
        )

        // Immediately tear down session 1 and start session 2 before yielding MainActor
        await capture.cancelCapture()
        try capture.startCapture { _ in }
        #expect(handles.count == 2)

        // Now yield MainActor so any queued background interruption Task from session 1 executes
        try await Task.sleep(nanoseconds: 50_000_000)

        // Session 2 MUST still be active and unaffected by session 1's delayed interruption
        #expect(interruptionCount == 0)
        #expect(handles[0].stopCount == 1)
        #expect(handles[1].stopCount == 0)
        #expect(session.events == [
            .activateForRecording,
            .deactivateAfterRecording,
            .activateForRecording
        ])

        await capture.cancelCapture()
        #expect(handles[1].stopCount == 1)
    }

    @Test("AVAudioEngineCaptureService deallocates cleanly without retain cycles while observing interruptions")
    func captureDeallocatesCleanlyWhileObserving() throws {
        let session = MockAudioSessionConfigurator()
        let center = NotificationCenter()
        let notificationName = Notification.Name("TestAudioSessionDealloc")
        weak var weakCapture: AVAudioEngineCaptureService?

        do {
            let capture = AVAudioEngineCaptureService(
                audioSession: session,
                notificationCenter: center,
                interruptionNotificationName: notificationName,
                isInterruptionBegan: { ($0.userInfo?["type"] as? String) == "began" },
                engineStarter: { _, _, _ in StubCaptureEngineHandle() }
            )
            weakCapture = capture
            try capture.startCapture { _ in }
        }

        #expect(weakCapture == nil)

        // Posting after deallocation must be a safe no-op
        center.post(name: notificationName, object: nil, userInfo: ["type": "began"])
        #expect(session.events == [.activateForRecording])
    }

    @Test("AVAudioEngineCaptureService deactivates session and does not register observer if engine startup fails")
    func captureDeactivatesSessionWhenEngineStartFails() {
        let session = MockAudioSessionConfigurator()
        let center = NotificationCenter()
        let notificationName = Notification.Name("TestAudioSessionStartFailure")

        let capture = AVAudioEngineCaptureService(
            audioSession: session,
            notificationCenter: center,
            interruptionNotificationName: notificationName,
            isInterruptionBegan: { ($0.userInfo?["type"] as? String) == "began" },
            engineStarter: { _, _, _ in
                throw AudioCaptureError.engineFailure("No audio input device available.")
            }
        )

        var interruptionCount = 0
        capture.onInterruption = { interruptionCount += 1 }

        #expect(throws: AudioCaptureError.engineFailure("No audio input device available.")) {
            try capture.startCapture { _ in }
        }
        #expect(session.events == [.activateForRecording, .deactivateAfterRecording])

        // Interruption posted after failed start must not fire or double-deactivate
        center.post(name: notificationName, object: nil, userInfo: ["type": "began"])
        #expect(session.events == [.activateForRecording, .deactivateAfterRecording])
        #expect(interruptionCount == 0)
    }

    #if os(iOS)
    @Test("AVAudioEngineCaptureService observes real iOS AVAudioSession.interruptionNotification")
    func captureObservesRealIOSInterruptionNotification() async throws {
        let session = MockAudioSessionConfigurator()
        let center = NotificationCenter()
        let handle = StubCaptureEngineHandle()

        let capture = AVAudioEngineCaptureService(
            audioSession: session,
            notificationCenter: center,
            engineStarter: { _, _, _ in handle }
        )

        var interruptionCount = 0
        capture.onInterruption = {
            interruptionCount += 1
        }

        try capture.startCapture { _ in }

        // .ended must be ignored
        center.post(
            name: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance(),
            userInfo: [
                AVAudioSessionInterruptionTypeKey: AVAudioSession.InterruptionType.ended.rawValue
            ]
        )
        #expect(handle.stopCount == 0)
        #expect(interruptionCount == 0)

        // .began with NSNumber (ObjC AVAudioSession userInfo format) must stop engine and deactivate audio session
        center.post(
            name: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance(),
            userInfo: [
                AVAudioSessionInterruptionTypeKey: NSNumber(value: AVAudioSession.InterruptionType.began.rawValue)
            ]
        )
        #expect(handle.stopCount == 1)
        #expect(session.events == [.activateForRecording, .deactivateAfterRecording])
        #expect(interruptionCount == 1)
    }
    #endif

    @Test("AVAudioEngineCaptureService background standby keeps engine/session alive across captures and tears down on interruption")
    func backgroundStandbyLifecycleAndInterruption() async throws {
        let session = MockAudioSessionConfigurator()
        let center = NotificationCenter()
        let notificationName = Notification.Name("TestStandbyInterruption")
        var handles: [StubCaptureEngineHandle] = []

        let capture = AVAudioEngineCaptureService(
            audioSession: session,
            notificationCenter: center,
            interruptionNotificationName: notificationName,
            isInterruptionBegan: { ($0.userInfo?["type"] as? String) == "began" },
            engineStarter: { _, _, _ in
                let handle = StubCaptureEngineHandle()
                handles.append(handle)
                return handle
            }
        )

        var standbyStates: [Bool] = []
        capture.onBackgroundStandbyChanged = { active in
            standbyStates.append(active)
        }

        try capture.enableBackgroundStandby()
        #expect(capture.isBackgroundStandbyActive == true)
        #expect(standbyStates == [true])
        #expect(handles.count == 1)
        #expect(session.events == [.activateForRecording])

        // Start + cancel in standby must keep underlying engine & audio session alive
        try capture.startCapture { _ in }
        await capture.cancelCapture()
        #expect(handles.count == 1)
        #expect(handles[0].stopCount == 0)
        #expect(session.events == [.activateForRecording])
        #expect(capture.isBackgroundStandbyActive == true)

        // Start + stop empty capture throws noSpeechDetected/emptyAudio while keeping standby active
        try capture.startCapture { _ in }
        await #expect(throws: AudioCaptureError.emptyAudio) {
            _ = try await capture.stopCapture()
        }
        #expect(handles[0].stopCount == 0)
        #expect(capture.isBackgroundStandbyActive == true)

        // Interruption tears down standby engine & deactivates audio session cleanly
        center.post(name: notificationName, object: nil, userInfo: ["type": "began"])
        #expect(handles[0].stopCount == 1)
        #expect(capture.isBackgroundStandbyActive == false)
        #expect(standbyStates == [true, false])
        #expect(session.events == [.activateForRecording, .deactivateAfterRecording])
    }

    @Test("AVAudioEngineCaptureService rebuilds engine cleanly on configuration change without dropping active capture or standby")
    func configurationChangeRebuildsStandbyAndRecordingEngine() async throws {
        let session = MockAudioSessionConfigurator()
        let center = NotificationCenter()
        let interruptionName = Notification.Name("TestConfigInterruption")
        let configChangeName = Notification.Name("TestEngineConfigChange")
        var handles: [StubCaptureEngineHandle] = []

        let capture = AVAudioEngineCaptureService(
            audioSession: session,
            notificationCenter: center,
            interruptionNotificationName: interruptionName,
            configChangeNotificationName: configChangeName,
            isInterruptionBegan: { ($0.userInfo?["type"] as? String) == "began" },
            engineStarter: { _, _, _ in
                let handle = StubCaptureEngineHandle()
                handles.append(handle)
                return handle
            }
        )

        try capture.enableBackgroundStandby()
        try capture.startCapture { _ in }
        #expect(handles.count == 1)
        #expect(capture.isBackgroundStandbyActive == true)

        center.post(name: configChangeName, object: nil)
        for _ in 0..<50 where handles.count < 2 {
            try await Task.sleep(nanoseconds: 10_000_000)
        }

        #expect(handles.count == 2)
        #expect(handles[0].stopCount == 1)
        #expect(handles[1].stopCount == 0)
        #expect(capture.isBackgroundStandbyActive == true)

        await capture.cancelCapture()
        capture.disableBackgroundStandby()
        #expect(handles[1].stopCount == 1)
    }
}
