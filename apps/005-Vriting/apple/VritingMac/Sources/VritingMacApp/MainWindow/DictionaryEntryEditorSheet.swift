import CoreKit
import SwiftUI

public struct DictionaryEntryEditorSheet: View {
    let existingEntry: DictionaryEntry?
    let onSave: (String, String?) throws -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var term: String
    @State private var note: String
    @State private var validationError: String?

    public init(
        existingEntry: DictionaryEntry?,
        onSave: @escaping (String, String?) throws -> Void
    ) {
        self.existingEntry = existingEntry
        self.onSave = onSave
        _term = State(initialValue: existingEntry?.term ?? "")
        _note = State(initialValue: existingEntry?.note ?? "")
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(existingEntry == nil ? "New Dictionary Entry" : "Edit Dictionary Entry")
                .font(.headline)

            VStack(alignment: .leading, spacing: 6) {
                Text("Term")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
                TextField("e.g., Antigravity, Vriting, SwiftData", text: $term)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("dictionary-editor-term")
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("Note / Preferred Translation (Optional)")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
                TextField("e.g., Keep in English, pronunciation hint, or preferred translation", text: $note)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("dictionary-editor-note")
            }

            if let validationError {
                Text(validationError)
                    .font(.caption)
                    .foregroundStyle(.red)
            }

            HStack {
                Spacer()
                Button("Cancel") {
                    dismiss()
                }
                .keyboardShortcut(.cancelAction)

                Button("Save") {
                    do {
                        let trimmedNote = note.trimmingCharacters(in: .whitespacesAndNewlines)
                        try onSave(term, trimmedNote.isEmpty ? nil : trimmedNote)
                        dismiss()
                    } catch {
                        validationError = error.localizedDescription
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(term.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .accessibilityIdentifier("dictionary-editor-save")
            }
        }
        .padding(20)
        .frame(width: 440)
    }
}
