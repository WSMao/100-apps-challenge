import AppKit
import CoreKit
import SwiftUI

@MainActor
public final class VritingAppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private var appModel: VritingAppModel?
    private var menuBarController: MenuBarController?
    private var pillOverlayController: PillOverlayController?
    private var answerPanelController: AnswerPanelController?
    private var hotkeyMonitor: CGEventTapHotkeyMonitor?
    private var mainWindow: NSWindow?
    private var accessibilityWatchTask: Task<Void, Never>?

    public override init() {
        super.init()
    }

    public func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)

        do {
            let runtimeConfig = RuntimeConfiguration.resolve()
            let audioDir = try AudioFileStore.defaultApplicationSupportDirectory()
            let audioStore = try AudioFileStore(baseDirectory: audioDir)
            let repository = try SwiftDataStorageRepository.onDisk(audioFileStore: audioStore)

            let clipboard = MacClipboardAdapter()
            let focusDetector = MacAccessibilityFocusDetector()
            let pasteSimulator = MacPasteEventSimulator()
            let targetInserter = TargetInsertionService(
                focusDetector: focusDetector,
                clipboard: clipboard,
                pasteSimulator: pasteSimulator
            )

            let audioCapture = AVAudioEngineCaptureService()
            let audioPlayer = AVAudioPlayerService()
            let geminiClient = GeminiClient(configuration: runtimeConfig.gemini)

            let coordinator = try DictationSessionCoordinator(
                audioCapture: audioCapture,
                generator: geminiClient,
                targetInserter: targetInserter,
                repository: repository,
                audioFileStore: audioStore
            )

            let model = try VritingAppModel(
                coordinator: coordinator,
                repository: repository,
                clipboard: clipboard,
                audioPlayer: audioPlayer,
                isAPIKeyConfigured: runtimeConfig.gemini.isConfigured
            )
            model.isAccessibilityTrusted = MacPermissionsChecker.isAccessibilityTrusted()
            model.isMicrophoneAuthorized = MacPermissionsChecker.isMicrophoneAuthorized()

            let pillController = PillOverlayController(appModel: model)
            let answerPanelController = AnswerPanelController(appModel: model)
            let menuBar = MenuBarController(
                appModel: model,
                onOpenMainWindow: { [weak self] in
                    self?.openMainWindow()
                },
                onQuit: {
                    NSApp.terminate(nil)
                }
            )

            let monitor = CGEventTapHotkeyMonitor(
                shortcuts: ModeShortcuts(from: model.preferences),
                activeRecordingModeProvider: { [weak model] in
                    model?.sessionState.activeRecordingMode
                },
                onToggleMode: { [weak model] mode in
                    guard let model else { return }
                    Task { @MainActor in
                        await model.toggleDictationSession(mode: mode)
                    }
                },
                onStopActive: { [weak model] in
                    guard let model else { return }
                    Task { @MainActor in
                        await model.stopActiveSession()
                    }
                },
                onCancel: { [weak model] in
                    guard let model else { return }
                    Task { @MainActor in
                        await model.cancelDictationSession()
                    }
                }
            )
            _ = monitor.start()
            if !monitor.isRunning {
                startAccessibilityWatch(for: monitor, model: model)
            }

            model.onSessionStateChange = { [weak menuBar, weak pillController] newState in
                menuBar?.updatePresentation(for: newState)
                pillController?.syncVisibility(for: newState)
            }
            model.onModeShortcutsChange = { [weak monitor, weak menuBar] shortcuts in
                monitor?.updateShortcuts(shortcuts)
                menuBar?.rebuildMenu()
            }
            model.onShortcutCaptureStateChange = { [weak monitor] isCapturing in
                monitor?.setSuspended(isCapturing)
            }
            model.onMenuNeedsUpdate = { [weak menuBar] in
                menuBar?.rebuildMenu()
            }
            model.onPermissionsRefreshed = { [weak self] in
                self?.ensureHotkeyMonitorRunning()
            }
            model.onShowAnswerPanel = { [weak answerPanelController] result in
                answerPanelController?.show(result: result)
            }
            model.onDismissAnswerPanel = { [weak answerPanelController] in
                answerPanelController?.dismiss()
            }

            self.appModel = model
            self.menuBarController = menuBar
            self.pillOverlayController = pillController
            self.answerPanelController = answerPanelController
            self.hotkeyMonitor = monitor

            requestMissingPermissionsOnLaunch(model: model, monitor: monitor)
        } catch {
            let alert = NSAlert()
            alert.alertStyle = .critical
            alert.messageText = "Vriting Failed to Start"
            alert.informativeText = error.localizedDescription
            alert.runModal()
            NSApp.terminate(nil)
        }
    }

    public func applicationDidBecomeActive(_ notification: Notification) {
        appModel?.isAccessibilityTrusted = MacPermissionsChecker.isAccessibilityTrusted()
        appModel?.isMicrophoneAuthorized = MacPermissionsChecker.isMicrophoneAuthorized()
        ensureHotkeyMonitorRunning()
    }

    private func ensureHotkeyMonitorRunning() {
        guard let hotkeyMonitor, !hotkeyMonitor.isRunning else {
            accessibilityWatchTask?.cancel()
            accessibilityWatchTask = nil
            return
        }
        if MacPermissionsChecker.isAccessibilityTrusted() {
            if hotkeyMonitor.start() {
                accessibilityWatchTask?.cancel()
                accessibilityWatchTask = nil
            }
        }
    }

    private func startAccessibilityWatch(for monitor: CGEventTapHotkeyMonitor, model: VritingAppModel) {
        accessibilityWatchTask?.cancel()
        accessibilityWatchTask = Task { @MainActor [weak self, weak monitor, weak model] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                guard !Task.isCancelled, let self, let monitor, let model else { return }
                if MacPermissionsChecker.isAccessibilityTrusted() {
                    model.isAccessibilityTrusted = true
                    if monitor.start() || monitor.isRunning {
                        self.accessibilityWatchTask = nil
                        return
                    }
                }
            }
        }
    }

    private func requestMissingPermissionsOnLaunch(model: VritingAppModel, monitor: CGEventTapHotkeyMonitor) {
        Task { @MainActor [weak self, weak model, weak monitor] in
            guard let self, let model else { return }

            if MacPermissionsChecker.isMicrophoneNotDetermined() {
                let granted = await MacPermissionsChecker.requestMicrophoneAccess()
                model.isMicrophoneAuthorized = granted
            }

            if !MacPermissionsChecker.isAccessibilityTrusted() {
                MacPermissionsChecker.promptAccessibilityPermission()
                if let monitor, !monitor.isRunning {
                    self.startAccessibilityWatch(for: monitor, model: model)
                }
            }
        }
    }

    public func applicationWillTerminate(_ notification: Notification) {
        accessibilityWatchTask?.cancel()
        accessibilityWatchTask = nil
        hotkeyMonitor?.stop()
    }

    public func openMainWindow() {
        guard let appModel else { return }

        if let existing = mainWindow {
            existing.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            return
        }

        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 700, height: 580),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Vriting"
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()
        window.contentView = NSHostingView(rootView: MainWindowView(appModel: appModel))
        window.makeKeyAndOrderFront(nil)

        NSApp.activate(ignoringOtherApps: true)
        self.mainWindow = window
    }
}
