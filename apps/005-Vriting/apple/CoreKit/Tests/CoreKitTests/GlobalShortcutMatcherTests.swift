import Foundation
import Testing
@testable import CoreKit

@Suite("Slice 2 — GlobalShortcutMatcher (Multi-Mode Fn, Fn+Shift, Fn+Space, Custom Combo, Esc Cancel)")
struct GlobalShortcutMatcherTests {
    @Test("standalone Fn press and release toggles Dictate when idle")
    func standaloneFnTogglesDictate() {
        var matcher = GlobalShortcutMatcher()

        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: nil) == .toggle(.dictate))
    }

    @Test("Fn + Shift triggers Translate in either press order without cross-firing Dictate")
    func fnShiftTriggersTranslateWithoutCrossFiring() {
        var matcher = GlobalShortcutMatcher()

        // Fn then Shift, release Shift then Fn
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn, .shift]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: nil) == .toggle(.translate))

        // Shift then Fn, release Fn then Shift
        #expect(matcher.handle(.flagsChanged(modifiers: [.shift]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn, .shift]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: [.shift]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: nil) == .toggle(.translate))
    }

    @Test("Fn + Space triggers Ask AI without cross-firing Dictate and ignores plain Space")
    func fnSpaceTriggersAskAIWithoutCrossFiring() {
        var matcher = GlobalShortcutMatcher()

        // Plain Space must NOT trigger Ask AI
        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [], isRepeat: false), activeRecordingMode: nil) == .ignore)

        // Fn held + Space keyDown triggers Ask AI immediately; releasing Fn afterwards must NOT trigger Dictate
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [.fn], isRepeat: false), activeRecordingMode: nil) == .toggle(.askAI))
        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [.fn], isRepeat: true), activeRecordingMode: .askAI) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: .askAI) == .ignore)
    }

    @Test("Fn held with another key or extra modifier does NOT trigger any mode")
    func fnChordWithUnboundKeyOrModifierDoesNotTrigger() {
        var matcher = GlobalShortcutMatcher()

        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: 96, modifiers: [.fn], isRepeat: false), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: nil) == .ignore)

        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn, .command]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: nil) == .ignore)

        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn, .shift]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn, .shift, .command]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: nil) == .ignore)
    }

    @Test("while recording in any mode, active mode shortcut or standalone Fn stops session and other modes are ignored")
    func activeSessionStopsViaSameShortcutOrStandaloneFn() {
        var matcher = GlobalShortcutMatcher()

        // Recording Translate -> Fn+Shift stops active session
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: .translate) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn, .shift]), activeRecordingMode: .translate) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: .translate) == .stopActive)

        // Recording Translate -> standalone Fn also stops active session
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: .translate) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: .translate) == .stopActive)

        // Recording Ask AI -> standalone Fn stops active session
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: .askAI) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: .askAI) == .stopActive)

        // Recording Ask AI -> Fn+Space stops active session
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: .askAI) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [.fn], isRepeat: false), activeRecordingMode: .askAI) == .stopActive)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: nil) == .ignore)

        // Recording Translate -> Fn+Space (different mode) is ignored
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: .translate) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [.fn], isRepeat: false), activeRecordingMode: .translate) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: .translate) == .ignore)
    }

    @Test("custom key combos work per mode and ignore auto-repeat")
    func customKeyCombosPerMode() {
        var matcher = GlobalShortcutMatcher(
            shortcuts: ModeShortcuts(
                dictate: .keyCombo(keyCode: 49, modifiers: [.option], keyLabel: "Space"),
                translate: .keyCombo(keyCode: 17, modifiers: [.command, .shift], keyLabel: "T"),
                askAI: .keyCombo(keyCode: 0, modifiers: [.option, .shift], keyLabel: "A")
            )
        )

        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [.option], isRepeat: false), activeRecordingMode: nil) == .toggle(.dictate))
        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [.option], isRepeat: true), activeRecordingMode: .dictate) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: 17, modifiers: [.command, .shift], isRepeat: false), activeRecordingMode: nil) == .toggle(.translate))
        #expect(matcher.handle(.keyDown(keyCode: 0, modifiers: [.option, .shift], isRepeat: false), activeRecordingMode: nil) == .toggle(.askAI))
        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [.command], isRepeat: false), activeRecordingMode: nil) == .ignore)
    }

    @Test("Esc cancels only while recording in any mode and passes through when idle")
    func escapeCancelsOnlyWhenRecording() {
        var matcher = GlobalShortcutMatcher()

        #expect(matcher.handle(.keyDown(keyCode: GlobalShortcutMatcher.escapeKeyCode, modifiers: [], isRepeat: false), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: GlobalShortcutMatcher.escapeKeyCode, modifiers: [], isRepeat: false), activeRecordingMode: .dictate) == .cancel)
        #expect(matcher.handle(.keyDown(keyCode: GlobalShortcutMatcher.escapeKeyCode, modifiers: [], isRepeat: false), activeRecordingMode: .translate) == .cancel)
        #expect(matcher.handle(.keyDown(keyCode: GlobalShortcutMatcher.escapeKeyCode, modifiers: [], isRepeat: false), activeRecordingMode: .askAI) == .cancel)
    }

    @Test("suspends hotkey matching while user is recording a new shortcut in Settings")
    func suspendsWhileCapturingShortcut() {
        var matcher = GlobalShortcutMatcher()
        matcher.isSuspended = true

        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [.fn], isRepeat: false), activeRecordingMode: nil) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: GlobalShortcutMatcher.escapeKeyCode, modifiers: [], isRepeat: false), activeRecordingMode: .dictate) == .ignore)
    }

    @Test("matches standalone F5 keyCombo across both MacBook (.fn flag present) and external keyboards")
    func matchesFunctionKeyAcrossKeyboardHardware() {
        let f5Shortcut = GlobalShortcut.keyCombo(keyCode: 96, modifiers: [], keyLabel: "F5")
        var matcher = GlobalShortcutMatcher(
            shortcuts: ModeShortcuts(dictate: f5Shortcut, translate: .fnShift, askAI: .fnSpace)
        )

        #expect(matcher.handle(.keyDown(keyCode: 96, modifiers: [], isRepeat: false), activeRecordingMode: nil) == .toggle(.dictate))
        #expect(matcher.handle(.keyDown(keyCode: 96, modifiers: [.fn], isRepeat: false), activeRecordingMode: .dictate) == .stopActive)
        #expect(matcher.handle(.keyDown(keyCode: 96, modifiers: [.command, .fn], isRepeat: false), activeRecordingMode: nil) == .ignore)
    }
}
