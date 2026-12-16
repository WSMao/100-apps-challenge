import Foundation
import Testing
@testable import DelphinMacKit

@Suite("GlobalShortcutParser")
struct GlobalShortcutParserTests {

    @Test("Parses default combined settings label '⌥ + Hover / ⌥⌘D' into Option+Command+D")
    func parsesDefaultCombinedLabel() {
        let shortcut = GlobalShortcutParser.parse("⌥ + Hover / ⌥⌘D")

        #expect(shortcut == GlobalShortcut(key: "d", modifiers: [.option, .command]))
    }

    @Test("Parses symbol-based and word-based custom shortcuts")
    func parsesCustomSymbolAndWordShortcuts() {
        #expect(
            GlobalShortcutParser.parse("⌘⇧L")
                == GlobalShortcut(key: "l", modifiers: [.command, .shift])
        )
        #expect(
            GlobalShortcutParser.parse("Ctrl+Opt+K")
                == GlobalShortcut(key: "k", modifiers: [.control, .option])
        )
    }

    @Test("Rejects shortcuts without modifiers or key character")
    func rejectsInvalidShortcuts() {
        #expect(GlobalShortcutParser.parse("") == nil)
        #expect(GlobalShortcutParser.parse("D") == nil)
        #expect(GlobalShortcutParser.parse("⌥⌘") == nil)
    }
}
