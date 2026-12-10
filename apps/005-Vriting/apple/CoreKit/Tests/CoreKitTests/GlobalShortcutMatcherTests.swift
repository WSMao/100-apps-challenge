import Foundation
import Testing
@testable import CoreKit

@Suite("Slice 2 — GlobalShortcutMatcher (Fn, Custom Combo, Esc Cancel)")
struct GlobalShortcutMatcherTests {
    @Test("standalone Fn press and release toggles Dictation Session")
    func standaloneFnTogglesDictation() {
        var matcher = GlobalShortcutMatcher(shortcut: .fnKey)

        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), isRecording: false) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), isRecording: false) == .toggleDictation)
    }

    @Test("Fn held with another key does NOT trigger dictation toggle")
    func fnChordWithKeyDoesNotToggle() {
        var matcher = GlobalShortcutMatcher(shortcut: .fnKey)

        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), isRecording: false) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: 96, modifiers: [.fn], isRepeat: false), isRecording: false) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), isRecording: false) == .ignore)
    }

    @Test("Fn combined with another modifier does NOT trigger dictation toggle")
    func fnChordWithOtherModifierDoesNotToggle() {
        var matcher = GlobalShortcutMatcher(shortcut: .fnKey)

        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), isRecording: false) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: [.fn, .command]), isRecording: false) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), isRecording: false) == .ignore)
    }

    @Test("custom key combo toggles Dictation Session and ignores key auto-repeat")
    func customKeyComboTogglesAndIgnoresRepeat() {
        let shortcut = GlobalShortcut.keyCombo(keyCode: 49, modifiers: [.option], keyLabel: "Space")
        var matcher = GlobalShortcutMatcher(shortcut: shortcut)

        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [.option], isRepeat: false), isRecording: false) == .toggleDictation)
        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [.option], isRepeat: true), isRecording: true) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: 49, modifiers: [.command], isRepeat: false), isRecording: true) == .ignore)
    }

    @Test("Esc cancels only while recording and passes through when idle")
    func escapeCancelsOnlyWhenRecording() {
        var matcher = GlobalShortcutMatcher(shortcut: .fnKey)

        #expect(matcher.handle(.keyDown(keyCode: GlobalShortcutMatcher.escapeKeyCode, modifiers: [], isRepeat: false), isRecording: false) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: GlobalShortcutMatcher.escapeKeyCode, modifiers: [], isRepeat: false), isRecording: true) == .cancelDictation)
    }

    @Test("suspends hotkey matching while user is recording a new shortcut in Settings")
    func suspendsWhileCapturingShortcut() {
        var matcher = GlobalShortcutMatcher(shortcut: .fnKey)
        matcher.isSuspended = true

        #expect(matcher.handle(.flagsChanged(modifiers: [.fn]), isRecording: false) == .ignore)
        #expect(matcher.handle(.flagsChanged(modifiers: []), isRecording: false) == .ignore)
        #expect(matcher.handle(.keyDown(keyCode: GlobalShortcutMatcher.escapeKeyCode, modifiers: [], isRepeat: false), isRecording: true) == .ignore)
    }

    @Test("matches standalone F5 keyCombo across both MacBook (.fn flag present) and external keyboards")
    func matchesFunctionKeyAcrossKeyboardHardware() {
        let f5Shortcut = GlobalShortcut.keyCombo(keyCode: 96, modifiers: [], keyLabel: "F5")
        var matcher = GlobalShortcutMatcher(shortcut: f5Shortcut)

        #expect(matcher.handle(.keyDown(keyCode: 96, modifiers: [], isRepeat: false), isRecording: false) == .toggleDictation)
        #expect(matcher.handle(.keyDown(keyCode: 96, modifiers: [.fn], isRepeat: false), isRecording: true) == .toggleDictation)
        #expect(matcher.handle(.keyDown(keyCode: 96, modifiers: [.command, .fn], isRepeat: false), isRecording: false) == .ignore)
    }
}
