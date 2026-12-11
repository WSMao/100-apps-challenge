import CoreKit
import SwiftUI

struct PermissionsOnboardingView: View {
    @ObservedObject var model: VritingiOSAppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Label("iOS Setup & Permissions", systemImage: "checklist")
                    .font(.headline)
                Spacer()
                if model.permissions.isOnboardingComplete {
                    Label("Ready", systemImage: "checkmark.seal.fill")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.green)
                }
            }

            permissionRow(
                title: "Microphone Access",
                subtitle: microphoneSubtitle,
                isGranted: model.permissions.microphone == .granted,
                actionTitle: model.permissions.microphone == .notDetermined ? "Allow" : "Settings"
            ) {
                if model.permissions.microphone == .notDetermined {
                    Task { await model.requestMicrophonePermission() }
                } else {
                    model.openSystemSettings()
                }
            }

            permissionRow(
                title: "Enable Vriting Keyboard",
                subtitle: "Settings -> General -> Keyboard -> Keyboards -> Add New Keyboard -> Vriting",
                isGranted: model.permissions.isKeyboardEnabled,
                actionTitle: "Settings"
            ) {
                model.openSystemSettings()
            }

            permissionRow(
                title: "Allow Full Access",
                subtitle: "Required so Vriting Keyboard can hand off Dictation Sessions and insert Structured Output via App Group. Verified automatically once Vriting Keyboard is opened with Full Access enabled.",
                isGranted: model.permissions.isAppGroupAccessible,
                actionTitle: "Settings"
            ) {
                model.openSystemSettings()
            }

            Button {
                model.openSystemSettings()
            } label: {
                Label("Open iOS Settings", systemImage: "gear")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
        }
        .padding(16)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
        .onAppear {
            model.refreshPermissions()
        }
    }

    private var microphoneSubtitle: String {
        switch model.permissions.microphone {
        case .granted:
            return "Microphone access granted for Dictation Sessions."
        case .notDetermined:
            return "Required to capture spoken thoughts inside the Host App."
        case .denied:
            return "Denied. Enable Microphone in iOS Settings -> Vriting."
        }
    }

    private func permissionRow(
        title: String,
        subtitle: String,
        isGranted: Bool,
        actionTitle: String,
        action: @escaping () -> Void
    ) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: isGranted ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                .foregroundStyle(isGranted ? .green : .orange)
                .font(.title3)

            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                Text(subtitle)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Spacer(minLength: 8)

            if !isGranted {
                Button(actionTitle, action: action)
                    .buttonStyle(.bordered)
                    .controlSize(.small)
            }
        }
    }
}
