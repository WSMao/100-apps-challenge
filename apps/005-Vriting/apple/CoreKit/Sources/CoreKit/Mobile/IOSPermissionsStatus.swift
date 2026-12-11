import Foundation

public enum MicrophoneAuthorizationState: String, Equatable, Sendable {
    case notDetermined
    case granted
    case denied
}

public struct IOSPermissionsSnapshot: Equatable, Sendable {
    public var microphone: MicrophoneAuthorizationState
    public var isKeyboardEnabled: Bool
    public var isAppGroupAccessible: Bool

    public init(
        microphone: MicrophoneAuthorizationState = .notDetermined,
        isKeyboardEnabled: Bool = false,
        isAppGroupAccessible: Bool = false
    ) {
        self.microphone = microphone
        self.isKeyboardEnabled = isKeyboardEnabled
        self.isAppGroupAccessible = isAppGroupAccessible
    }

    public var isOnboardingComplete: Bool {
        microphone == .granted && isKeyboardEnabled && isAppGroupAccessible
    }

    public var needsAttention: Bool {
        !isOnboardingComplete
    }
}

@MainActor
public protocol IOSPermissionsChecking: AnyObject {
    func currentStatus() -> IOSPermissionsSnapshot
    func requestMicrophoneAccess() async -> MicrophoneAuthorizationState
    func openSystemSettings()
}
