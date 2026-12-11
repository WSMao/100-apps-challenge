import CoreKit
import SwiftUI

public struct PromptPresetEditorSheet: View {
    let existingPreset: PromptPreset?
    let onSave: (String, String) throws -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var instructions: String
    @State private var validationError: String?

    public init(existingPreset: PromptPreset?, onSave: @escaping (String, String) throws -> Void) {
        self.existingPreset = existingPreset
        self.onSave = onSave
        _name = State(initialValue: existingPreset?.name ?? "")
        _instructions = State(initialValue: existingPreset?.instructions ?? "")
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(existingPreset == nil ? "New Prompt Preset" : "Edit Prompt Preset")
                .font(.headline)

            VStack(alignment: .leading, spacing: 6) {
                Text("Preset Name")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
                TextField("e.g., AI Coding Prompt, Email Reply, Meeting Notes", text: $name)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("preset-editor-name")
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("Structuring Instructions")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
                TextEditor(text: $instructions)
                    .font(.body)
                    .frame(minHeight: 150)
                    .padding(4)
                    .background(
                        RoundedRectangle(cornerRadius: 6, style: .continuous)
                            .strokeBorder(Color.secondary.opacity(0.3), lineWidth: 1)
                    )
                    .accessibilityIdentifier("preset-editor-instructions")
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

                Button("Save Preset") {
                    do {
                        try onSave(name, instructions)
                        dismiss()
                    } catch {
                        validationError = error.localizedDescription
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .accessibilityIdentifier("preset-editor-save")
            }
        }
        .padding(20)
        .frame(width: 460)
    }
}
