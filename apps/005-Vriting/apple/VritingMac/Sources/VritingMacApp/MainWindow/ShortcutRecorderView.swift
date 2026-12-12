import AppKit
import CoreKit
import SwiftUI

public struct ShortcutRecorderView: View {
    @ObservedObject var appModel: VritingAppModel
    public let mode: SessionMode

    @State private var localMonitor: Any?
    @State private var peakModifiers: ShortcutModifiers = []
    @State private var sawKeyDownInGesture = false

    public init(appModel: VritingAppModel, mode: SessionMode = .dictate) {
        self.appModel = appModel
        self.mode = mode
    }

    private var isCapturingThisMode: Bool {
        appModel.recordingShortcutMode == mode
    }

    private var currentShortcut: GlobalShortcut {
        appModel.preferences.shortcut(for: mode)
    }

    private var defaultShortcut: GlobalShortcut {
        GlobalShortcut.defaultShortcut(for: mode)
    }

    public var body: some View {
        HStack(spacing: 8) {
            Button {
                if isCapturingThisMode {
                    stopCapturing()
                } else {
                    startCapturing()
                }
            } label: {
                HStack(spacing: 6) {
                    if isCapturingThisMode {
                        Circle()
                            .fill(.red)
                            .frame(width: 7, height: 7)
                        Text("Press shortcut…")
                            .font(.system(size: 11.5, weight: .medium))
                    } else {
                        Text(currentShortcut.displayLabel)
                            .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 4)
                .background(
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(isCapturingThisMode ? Color.accentColor.opacity(0.16) : Color(nsColor: .controlBackgroundColor))
                        .overlay(
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .strokeBorder(isCapturingThisMode ? Color.accentColor : Color.secondary.opacity(0.35), lineWidth: 1)
                        )
                )
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("settings-shortcut-recorder-\(mode.rawValue)")

            if isCapturingThisMode {
                Button("Cancel") {
                    stopCapturing()
                }
                .controlSize(.small)
            } else if currentShortcut != defaultShortcut {
                Button("Reset") {
                    appModel.resetShortcutToDefault(for: mode)
                }
                .controlSize(.small)
                .accessibilityIdentifier("settings-shortcut-reset-\(mode.rawValue)")
            }
        }
        .onChange(of: appModel.recordingShortcutMode) { _, activeMode in
            if activeMode != mode && localMonitor != nil {
                removeMonitorOnly()
            }
        }
        .onDisappear {
            stopCapturing()
        }
    }

    private func startCapturing() {
        removeMonitorOnly()
        peakModifiers = []
        sawKeyDownInGesture = false
        appModel.recordingShortcutMode = mode

        localMonitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .flagsChanged]) { event in
            handleCaptureEvent(event)
            return nil
        }
    }

    private func stopCapturing() {
        removeMonitorOnly()
        if appModel.recordingShortcutMode == mode {
            appModel.recordingShortcutMode = nil
        }
    }

    private func removeMonitorOnly() {
        if let monitor = localMonitor {
            NSEvent.removeMonitor(monitor)
            localMonitor = nil
        }
        peakModifiers = []
        sawKeyDownInGesture = false
    }

    private func handleCaptureEvent(_ event: NSEvent) {
        let modifiers = KeyCodeDisplayMapper.modifiers(from: event.modifierFlags)

        switch event.type {
        case .flagsChanged:
            if !modifiers.isEmpty {
                peakModifiers.formUnion(modifiers)
            } else {
                let completedPeak = peakModifiers
                let sawKeyDown = sawKeyDownInGesture
                peakModifiers = []
                sawKeyDownInGesture = false

                guard !sawKeyDown, !completedPeak.isEmpty else {
                    return
                }
                if completedPeak == [.fn] {
                    appModel.updateShortcut(.fnKey, for: mode)
                    stopCapturing()
                } else if completedPeak.contains(.fn) && !completedPeak.subtracting(.fn).isEmpty {
                    // Support Fn + Shift (and other Fn + modifier chords)
                    appModel.updateShortcut(.modifierChord(modifiers: completedPeak), for: mode)
                    stopCapturing()
                }
            }

        case .keyDown:
            sawKeyDownInGesture = true
            let keyCode = event.keyCode
            if keyCode == GlobalShortcutMatcher.escapeKeyCode && modifiers.isEmpty {
                stopCapturing()
                return
            }

            let isFunctionKey = KeyCodeDisplayMapper.isFunctionKey(keyCode)
            let hasFn = modifiers.contains(.fn)
            let nonFnModifiers = modifiers.subtracting(.fn)

            // Allow Fn + key (e.g. Fn + Space), modifier + key (e.g. Opt + Space), or standalone F1–F12
            guard hasFn || !nonFnModifiers.isEmpty || isFunctionKey else {
                return
            }

            let storedModifiers: ShortcutModifiers = isFunctionKey && nonFnModifiers.isEmpty
                ? []
                : (hasFn ? modifiers : nonFnModifiers)
            let keyLabel = KeyCodeDisplayMapper.label(for: keyCode, fallbackCharacters: event.charactersIgnoringModifiers)
            appModel.updateShortcut(.keyCombo(keyCode: keyCode, modifiers: storedModifiers, keyLabel: keyLabel), for: mode)
            stopCapturing()

        default:
            break
        }
    }
}
