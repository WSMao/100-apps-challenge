import AppKit
import CoreKit
import SwiftUI

public struct ShortcutRecorderView: View {
    @ObservedObject var appModel: VritingAppModel
    @State private var localMonitor: Any?
    @State private var sawFnDownAlone = false

    public var body: some View {
        HStack(spacing: 10) {
            Button {
                if appModel.isRecordingShortcut {
                    stopCapturing()
                } else {
                    startCapturing()
                }
            } label: {
                HStack(spacing: 6) {
                    if appModel.isRecordingShortcut {
                        Circle()
                            .fill(.red)
                            .frame(width: 7, height: 7)
                        Text("Press Fn or any shortcut…")
                    } else {
                        Text(appModel.preferences.globalShortcut.displayLabel)
                            .font(.system(.body, design: .monospaced).weight(.semibold))
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 5)
                .background(
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(appModel.isRecordingShortcut ? Color.accentColor.opacity(0.16) : Color(nsColor: .controlBackgroundColor))
                        .overlay(
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .strokeBorder(appModel.isRecordingShortcut ? Color.accentColor : Color.secondary.opacity(0.35), lineWidth: 1)
                        )
                )
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("settings-shortcut-recorder")

            if appModel.isRecordingShortcut {
                Button("Cancel") {
                    stopCapturing()
                }
                .controlSize(.small)
            } else if appModel.preferences.globalShortcut != .fnKey {
                Button("Reset to Fn") {
                    appModel.resetGlobalShortcutToDefault()
                }
                .controlSize(.small)
                .accessibilityIdentifier("settings-shortcut-reset")
            }
        }
        .onDisappear {
            stopCapturing()
        }
    }

    private func startCapturing() {
        stopCapturing()
        sawFnDownAlone = false
        appModel.isRecordingShortcut = true

        localMonitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .flagsChanged]) { event in
            handleCaptureEvent(event)
            return nil
        }
    }

    private func stopCapturing() {
        if let monitor = localMonitor {
            NSEvent.removeMonitor(monitor)
            localMonitor = nil
        }
        sawFnDownAlone = false
        if appModel.isRecordingShortcut {
            appModel.isRecordingShortcut = false
        }
    }

    private func handleCaptureEvent(_ event: NSEvent) {
        let modifiers = KeyCodeDisplayMapper.modifiers(from: event.modifierFlags)

        switch event.type {
        case .flagsChanged:
            if modifiers == [.fn] {
                sawFnDownAlone = true
            } else if modifiers.isEmpty && sawFnDownAlone {
                appModel.updateGlobalShortcut(.fnKey)
                stopCapturing()
            } else {
                sawFnDownAlone = false
            }

        case .keyDown:
            sawFnDownAlone = false
            let keyCode = event.keyCode
            if keyCode == GlobalShortcutMatcher.escapeKeyCode && modifiers.isEmpty {
                stopCapturing()
                return
            }
            // Require at least one non-Fn modifier unless it is a standalone F1-F12 key
            let usableModifiers = modifiers.subtracting(.fn)
            guard !usableModifiers.isEmpty || KeyCodeDisplayMapper.isFunctionKey(keyCode) else {
                return
            }
            let keyLabel = KeyCodeDisplayMapper.label(for: keyCode, fallbackCharacters: event.charactersIgnoringModifiers)
            appModel.updateGlobalShortcut(.keyCombo(keyCode: keyCode, modifiers: usableModifiers, keyLabel: keyLabel))
            stopCapturing()

        default:
            break
        }
    }
}
