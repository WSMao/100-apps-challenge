import CoreKit
import SwiftUI

struct PromptPresetsView: View {
    @ObservedObject var model: VritingiOSAppModel
    @State private var isPresentingEditor = false
    @State private var editingPresetID: UUID?
    @State private var draftName: String = ""
    @State private var draftInstructions: String = ""
    @State private var editorError: String?

    var body: some View {
        NavigationStack {
            List {
                Section("Active Prompt & Presets") {
                    ForEach(model.promptPresets) { preset in
                        presetRow(preset)
                            .swipeActions(edge: .trailing) {
                                if !preset.isBuiltIn {
                                    Button(role: .destructive) {
                                        model.deletePromptPreset(id: preset.id)
                                    } label: {
                                        Label("Delete", systemImage: "trash")
                                    }
                                }
                                Button {
                                    beginEditing(preset)
                                } label: {
                                    Label("Edit", systemImage: "pencil")
                                }
                                .tint(.blue)
                            }
                    }
                }
            }
            .navigationTitle("Prompt Presets")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        beginCreating()
                    } label: {
                        Label("New Preset", systemImage: "plus")
                    }
                }
            }
            .sheet(isPresented: $isPresentingEditor) {
                NavigationStack {
                    Form {
                        Section("Preset Details") {
                            TextField("Preset Name", text: $draftName)
                            TextEditor(text: $draftInstructions)
                                .frame(minHeight: 160)
                        }

                        if let editorError {
                            Section {
                                Text(editorError)
                                    .foregroundStyle(.red)
                                    .font(.footnote)
                            }
                        }
                    }
                    .navigationTitle(editingPresetID == nil ? "New Prompt Preset" : "Edit Prompt Preset")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Cancel") { isPresentingEditor = false }
                        }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Save") { saveDraft() }
                        }
                    }
                }
            }
        }
    }

    private func presetRow(_ preset: PromptPreset) -> some View {
        Button {
            model.selectActivePrompt(id: preset.id)
        } label: {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: preset.id == model.activePrompt.id ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(preset.id == model.activePrompt.id ? Color.accentColor : .secondary)
                    .font(.title3)

                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Text(preset.name)
                            .font(.headline)
                            .foregroundStyle(.primary)
                        if preset.isBuiltIn {
                            Text("Built-in")
                                .font(.caption2.weight(.semibold))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Color.secondary.opacity(0.16), in: Capsule())
                        }
                    }
                    Text(preset.instructions)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(3)
                }
            }
            .padding(.vertical, 4)
        }
    }

    private func beginCreating() {
        editingPresetID = nil
        draftName = ""
        draftInstructions = ""
        editorError = nil
        isPresentingEditor = true
    }

    private func beginEditing(_ preset: PromptPreset) {
        editingPresetID = preset.id
        draftName = preset.name
        draftInstructions = preset.instructions
        editorError = nil
        isPresentingEditor = true
    }

    private func saveDraft() {
        do {
            _ = try model.savePromptPreset(
                id: editingPresetID,
                name: draftName,
                instructions: draftInstructions
            )
            isPresentingEditor = false
        } catch {
            editorError = error.localizedDescription
        }
    }
}
