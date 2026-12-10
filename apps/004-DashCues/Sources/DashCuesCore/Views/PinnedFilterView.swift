import AppKit
import SwiftUI

/// Content of a pinned filter window: read-only, live results of the remembered filter.
struct PinnedFilterView: View {
    @ObservedObject var store: ShortcutStore
    @ObservedObject var model: PinnedFilterModel
    @State private var toast: String?

    var body: some View {
        PanelSearchResultsList(results: model.results, cursor: model.cursor, listFocused: true)
            .frame(minWidth: 320, minHeight: 240)
            .accessibilityIdentifier("pinned.filter-window")
            .onChange(of: model.copyFeedback) { message in
                if let message {
                    toast = message
                    model.clearCopyFeedback()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { toast = nil }
                }
            }
            .overlay(alignment: .bottom) {
                if let toast {
                    Text(toast)
                        .accessibilityIdentifier("key-value.copy-feedback")
                        .padding(10)
                        .background(.regularMaterial, in: Capsule())
                        .padding()
                }
            }
    }
}

/// Titled floating panel; keys and ⌘C go to the model (⌘C arrives via `performKeyEquivalent`).
final class PinnedFilterPanel: NSPanel {
    var model: PinnedFilterModel?

    override var canBecomeKey: Bool { true }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown,
           event.modifierFlags.intersection([.command, .control, .option]).isEmpty,
           MainActor.assumeIsolated({ model?.handle(keyCode: event.keyCode) }) == true {
            return
        }
        super.sendEvent(event)
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.type == .keyDown,
           event.modifierFlags.intersection([.command, .control, .option, .shift]) == .command,
           event.charactersIgnoringModifiers == "c",
           MainActor.assumeIsolated({ model?.copyFocusedField() }) == true {
            return true
        }
        return super.performKeyEquivalent(with: event)
    }
}
