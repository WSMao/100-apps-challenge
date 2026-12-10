import Foundation

/// Writes a result field to the clipboard and words the 「已複製」 feedback; shared by the menu panel
/// and pinned windows. The writer is injected so tests (and UI-test failure mode) can replace it.
struct FieldClipboard {
    let write: (String) -> Bool

    /// The feedback message when the text was written, nil when the clipboard refused it.
    func copy(_ field: PanelResultField) -> String? {
        write(field.text) ? "已複製 \(field.name)" : nil
    }
}
