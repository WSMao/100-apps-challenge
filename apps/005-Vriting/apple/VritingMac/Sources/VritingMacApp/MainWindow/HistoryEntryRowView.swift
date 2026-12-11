import CoreKit
import SwiftUI

public struct HistoryEntryRowView: View {
    let entry: HistoryEntry
    @ObservedObject var appModel: VritingAppModel

    @State private var isHovered = false
    @State private var isEditing = false
    @State private var draftOutput = ""

    private var isPlaying: Bool {
        appModel.playingEntryID == entry.id
    }

    private var isRetrying: Bool {
        appModel.retryingEntryIDs.contains(entry.id)
    }

    private var isJustCopied: Bool {
        appModel.copiedEntryID == entry.id
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .center, spacing: 8) {
                Text(entry.createdAt, format: .dateTime.month().day().hour().minute())
                    .font(.caption)
                    .foregroundStyle(.secondary)

                Text(entry.promptPresetName)
                    .font(.caption2.weight(.medium))
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(Capsule().fill(Color.accentColor.opacity(0.14)))
                    .foregroundStyle(Color.accentColor)

                if let mode = entry.deliveryMode {
                    Text(mode == .pasted ? "Pasted" : "Copied")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }

                if entry.isFailed {
                    Label("Failed", systemImage: "exclamationmark.triangle.fill")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.orange)
                }

                Spacer()

                hoverActionButtons
                    .opacity(shouldShowActions ? 1 : 0)
                    .allowsHitTesting(shouldShowActions)
                    .animation(.easeInOut(duration: 0.12), value: shouldShowActions)
            }

            if entry.isFailed {
                failedBody
            } else if isEditing {
                editingBody
            } else {
                Text(entry.structuredOutput ?? "")
                    .font(.body)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(Color(nsColor: .controlBackgroundColor))
                .overlay(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .strokeBorder(
                            entry.isFailed ? Color.orange.opacity(0.45) : (isHovered ? Color.accentColor.opacity(0.35) : Color.secondary.opacity(0.15)),
                            lineWidth: 1
                        )
                )
        )
        .onHover { hovering in
            isHovered = hovering
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("history-entry-\(entry.id.uuidString)")
    }

    private var shouldShowActions: Bool {
        isHovered || isEditing || isPlaying || isRetrying || isJustCopied
    }

    @ViewBuilder
    private var hoverActionButtons: some View {
        HStack(spacing: 6) {
            if entry.isFailed {
                Button {
                    appModel.togglePlayback(for: entry)
                } label: {
                    Image(systemName: isPlaying ? "stop.fill" : "play.fill")
                        .frame(width: 24, height: 24)
                }
                .buttonStyle(.borderless)
                .help(isPlaying ? "Stop Raw Audio" : "Play Raw Audio")
                .accessibilityLabel(isPlaying ? "Stop Raw Audio" : "Play Raw Audio")
                .accessibilityIdentifier("history-entry-play")

                Button {
                    Task { await appModel.retryHistoryEntry(entry.id) }
                } label: {
                    if isRetrying {
                        ProgressView()
                            .controlSize(.small)
                            .frame(width: 24, height: 24)
                    } else {
                        Image(systemName: "arrow.clockwise")
                            .frame(width: 24, height: 24)
                    }
                }
                .buttonStyle(.borderless)
                .disabled(isRetrying)
                .help("Retry Structuring with Gemini")
                .accessibilityLabel("Retry")
                .accessibilityIdentifier("history-entry-retry")
            } else {
                Button {
                    appModel.copyHistoryEntry(entry)
                } label: {
                    Image(systemName: isJustCopied ? "checkmark" : "doc.on.doc")
                        .foregroundStyle(isJustCopied ? .green : .primary)
                        .frame(width: 24, height: 24)
                }
                .buttonStyle(.borderless)
                .help("Copy Structured Output")
                .accessibilityLabel("Copy")
                .accessibilityIdentifier("history-entry-copy")

                Button {
                    draftOutput = entry.structuredOutput ?? ""
                    isEditing = true
                } label: {
                    Image(systemName: "pencil")
                        .frame(width: 24, height: 24)
                }
                .buttonStyle(.borderless)
                .help("Edit Structured Output")
                .accessibilityLabel("Edit")
                .accessibilityIdentifier("history-entry-edit")
            }

            Button(role: .destructive) {
                appModel.deleteHistoryEntry(id: entry.id)
            } label: {
                Image(systemName: "trash")
                    .foregroundStyle(.red)
                    .frame(width: 24, height: 24)
            }
            .buttonStyle(.borderless)
            .help("Delete History Entry")
            .accessibilityLabel("Delete")
            .accessibilityIdentifier("history-entry-delete")
        }
    }

    private var failedBody: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Raw audio saved locally — hover to Play or Retry.")
                .font(.subheadline.weight(.medium))
            if let message = entry.errorMessage, !message.isEmpty {
                Text(message)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
    }

    private var editingBody: some View {
        VStack(alignment: .trailing, spacing: 8) {
            TextEditor(text: $draftOutput)
                .font(.body)
                .frame(minHeight: 72, maxHeight: 180)
                .padding(4)
                .background(
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .strokeBorder(Color.accentColor.opacity(0.5), lineWidth: 1)
                )

            HStack(spacing: 8) {
                Button("Cancel") {
                    isEditing = false
                }
                .keyboardShortcut(.cancelAction)

                Button("Save") {
                    appModel.updateHistoryEntryOutput(id: entry.id, newOutput: draftOutput)
                    isEditing = false
                }
                .buttonStyle(.borderedProminent)
            }
        }
    }
}
