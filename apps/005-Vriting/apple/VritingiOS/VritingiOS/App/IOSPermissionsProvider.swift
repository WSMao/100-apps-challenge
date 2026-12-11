import AVFoundation
import CoreKit
import Foundation
import UIKit

@MainActor
final class IOSPermissionsProvider: IOSPermissionsChecking {
    private let appGroupIdentifier: String
    private let keyboardBundlePrefix: String

    init(
        appGroupIdentifier: String = VritingAppGroup.defaultIdentifier,
        keyboardBundlePrefix: String = "com.wsmao.vriting.ios.keyboard"
    ) {
        self.appGroupIdentifier = appGroupIdentifier
        self.keyboardBundlePrefix = keyboardBundlePrefix
    }

    func currentStatus() -> IOSPermissionsSnapshot {
        IOSPermissionsSnapshot(
            microphone: currentMicrophoneState(),
            isKeyboardEnabled: isVritingKeyboardEnabled(),
            isAppGroupAccessible: isAppGroupContainerAvailable()
        )
    }

    func requestMicrophoneAccess() async -> MicrophoneAuthorizationState {
        let granted = await AVAudioApplication.requestRecordPermission()
        return granted ? .granted : .denied
    }

    func openSystemSettings() {
        guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
        UIApplication.shared.open(url)
    }

    private func currentMicrophoneState() -> MicrophoneAuthorizationState {
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            return .granted
        case .denied:
            return .denied
        case .undetermined:
            return .notDetermined
        @unknown default:
            return .notDetermined
        }
    }

    private func isVritingKeyboardEnabled() -> Bool {
        let keyboards = UserDefaults.standard.object(forKey: "AppleKeyboards") as? [String] ?? []
        if keyboards.contains(where: { $0.hasPrefix(keyboardBundlePrefix) }) {
            return true
        }
        return UITextInputMode.activeInputModes.contains { mode in
            (mode.value(forKey: "identifier") as? String)?.hasPrefix(keyboardBundlePrefix) == true
        }
    }

    private func isAppGroupContainerAvailable() -> Bool {
        guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroupIdentifier) != nil else {
            return false
        }
        return AppGroupHandoffStoreFactory.makeDefault(appGroupIdentifier: appGroupIdentifier).hasConfirmedKeyboardFullAccess
    }
}
