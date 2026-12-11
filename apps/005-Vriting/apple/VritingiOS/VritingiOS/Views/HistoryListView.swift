import CoreKit
import SwiftUI

struct HistoryListView: View {
    @ObservedObject var model: VritingiOSAppModel
    @State private var editingEntry: HistoryEntry?
    @State private var draftOutput: String = ""

    var body: some View {
        NavigationStack {
            Group {
                if model.filteredHistoryEntries.isEmpty {
                    ContentUnavailableView(
                        model.searchQuery.isEmpty ? "No History Entries Yet" : "No Matching Entries",
                        systemImage: "clock.arrow.circlepath",
                        description: Text(
                            model.searchQuery.isEmpty
                                ? "Completed and failed Dictation Sessions will appear here."
                                : "Try a different search keyword."
                        )
                    )
                } else {
                    List {
                        ForEach(model.filteredHistoryEntries) { entry in
                            historyRow(entry)
                                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                    Button(role: .destructive) {
                                        model.deleteHistoryEntry(id: entry.id)
                                    } label: {
                                        Label("Delete", systemImage: "trash")
                                    }
                                }
                        }
                    }
                    .listStyle(.insetGrouped)
                }
            }
            .navigationTitle("History Entries")
            .searchable(text: $model.searchQuery, prompt: "Search Structured Output or Prompt")
            .sheet(item: $editingEntry) { entry in
                NavigationStack {
                    Form {
                        Section("Edit Structured Output") {
                            TextEditor(text: $draftOutput)
                                .frame(minHeight: 220)
                        }
                    }
                    .navigationTitle("Edit Entry")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Cancel") { editingEntry = nil }
                        }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Save") {
                                model.updateHistoryEntryOutput(id: entry.id, newOutput: draftOutput)
                                editingEntry = nil
                            }
                            .disabled(draftOutput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        }
                    }
                }
            }
        }
    }

    private func historyRow(_ entry: HistoryEntry) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(entry.promptPresetName)
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Color.accentColor.opacity(0.14), in: Capsule())

                Text(entry.createdAt, style: .relative)
                    .font(.caption2)
                    .foregroundStyle(.secondary)

                Spacer()

                if entry.isFailed {
                    Label("Failed", systemImage: "exclamationmark.triangle.fill")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.red)
                }
            }

            if let output = entry.structuredOutput {
                Text(output)
                    .font(.body)
                    .textSelection(.enabled)

                HStack(spacing: 10) {
                    Button {
                        model.copyHistoryEntry(entry)
                    } label: {
                        Label(
                            model.copiedEntryID == entry.id ? "Copied" : "Copy",
                            systemImage: model.copiedEntryID == entry.id ? "checkmark" : "doc.on.doc"
                        )
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)

                    Button {
                        draftOutput = output
                        editingEntry = entry
                    } label: {
                        Label("Edit", systemImage: "pencil")
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
            } else {
                Text(entry.errorMessage ?? "Gemini API request failed.")
                    .font(.subheadline)
                    .foregroundStyle(.red)

                HStack(spacing: 10) {
                    if entry.failedAudioFileURL != nil {
                        Button {
                            model.togglePlayback(for: entry)
                        } label: {
                            Label(
                                model.playingEntryID == entry.id ? "Stop" : "Play Audio",
                                systemImage: model.playingEntryID == entry.id ? "stop.fill" : "play.fill"
                            )
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                    }

                    Button {
                        Task { await model.retryHistoryEntry(entry.id) }
                    } label: {
                        if model.retryingEntryIDs.contains(entry.id) {
                            ProgressView()
                                .controlSize(.small)
                        } else {
                            Label("Retry", systemImage: "arrow.clockwise")
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                    .disabled(model.retryingEntryIDs.contains(entry.id))
                }
            }
        }
        .padding(.vertical, 4)
    }
}
