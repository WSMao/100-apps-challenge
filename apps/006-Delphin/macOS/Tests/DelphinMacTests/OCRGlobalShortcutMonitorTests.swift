import Carbon
import Foundation
import Testing
@testable import DelphinMacKit

@MainActor
private final class SpyHotKeyRegistrar: OCRHotKeyRegistering {
    private(set) var registeredHotKeys: [OCRHotKeyDescriptor] = []
    private(set) var unregisterCount: Int = 0
    private var activeHandler: (@MainActor () -> Void)?

    func register(
        hotKey: OCRHotKeyDescriptor,
        onTrigger: @escaping @MainActor () -> Void
    ) -> Bool {
        registeredHotKeys.append(hotKey)
        activeHandler = onTrigger
        return true
    }

    func unregister() {
        unregisterCount += 1
        activeHandler = nil
    }

    func simulatePress() {
        activeHandler?()
    }
}

@Suite("OCRGlobalShortcutMonitor")
@MainActor
struct OCRGlobalShortcutMonitorTests {

    private func makeIsolatedDefaults() -> (UserDefaults, String) {
        let suiteName = "com.wsmao.delphin.ocr.shortcut.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        return (defaults, suiteName)
    }

    @Test("Resolves custom OCR shortcuts via GlobalShortcutParser and falls back to ⌥⇧O on invalid input")
    func resolvesCustomShortcutAndFallsBackToDefault() {
        let customCmdShiftK = OCRGlobalShortcutMonitor.resolveHotKey(from: "⌘⇧K")
        #expect(customCmdShiftK == OCRHotKeyDescriptor(
            keyCode: UInt32(kVK_ANSI_K),
            modifiers: UInt32(cmdKey | shiftKey)
        ))

        let customCtrlOptS = OCRGlobalShortcutMonitor.resolveHotKey(from: "Ctrl+Opt+S")
        #expect(customCtrlOptS == OCRHotKeyDescriptor(
            keyCode: UInt32(kVK_ANSI_S),
            modifiers: UInt32(controlKey | optionKey)
        ))

        let fallbackEmpty = OCRGlobalShortcutMonitor.resolveHotKey(from: "")
        let fallbackInvalid = OCRGlobalShortcutMonitor.resolveHotKey(from: "⌥ + Hover")
        #expect(fallbackEmpty == OCRGlobalShortcutMonitor.defaultHotKey)
        #expect(fallbackInvalid == OCRGlobalShortcutMonitor.defaultHotKey)
        #expect(OCRGlobalShortcutMonitor.defaultHotKey == OCRHotKeyDescriptor(
            keyCode: UInt32(kVK_ANSI_O),
            modifiers: UInt32(optionKey | shiftKey)
        ))
    }

    @Test("Registers custom settingsStore.ocrShortcut and re-registers when shortcut changes")
    func registersCustomShortcutAndReregistersOnChange() {
        let (defaults, suiteName) = makeIsolatedDefaults()
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let settingsStore = DelphinSettingsStore(userDefaults: defaults)
        settingsStore.ocrShortcut = "⌘⇧K"

        let spyRegistrar = SpyHotKeyRegistrar()
        var triggerCount = 0
        let monitor = OCRGlobalShortcutMonitor(
            settingsStore: settingsStore,
            registrar: spyRegistrar,
            onTrigger: {
                triggerCount += 1
            }
        )

        monitor.start()
        #expect(spyRegistrar.registeredHotKeys.count == 1)
        #expect(spyRegistrar.registeredHotKeys.last == OCRHotKeyDescriptor(
            keyCode: UInt32(kVK_ANSI_K),
            modifiers: UInt32(cmdKey | shiftKey)
        ))

        spyRegistrar.simulatePress()
        #expect(triggerCount == 1)

        // Mutating settingsStore.ocrShortcut should automatically unregister & re-register
        settingsStore.ocrShortcut = "⌃⌥S"
        #expect(spyRegistrar.unregisterCount == 1)
        #expect(spyRegistrar.registeredHotKeys.count == 2)
        #expect(spyRegistrar.registeredHotKeys.last == OCRHotKeyDescriptor(
            keyCode: UInt32(kVK_ANSI_S),
            modifiers: UInt32(controlKey | optionKey)
        ))

        // Invalid shortcut falls back to default ⌥⇧O
        settingsStore.ocrShortcut = "invalid"
        #expect(spyRegistrar.unregisterCount == 2)
        #expect(spyRegistrar.registeredHotKeys.last == OCRGlobalShortcutMonitor.defaultHotKey)

        monitor.stop()
        #expect(spyRegistrar.unregisterCount == 3)
    }
}
