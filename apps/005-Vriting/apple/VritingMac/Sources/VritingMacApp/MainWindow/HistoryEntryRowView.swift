import CoreKit
import SwiftUI

public enum HistoryEntryAccentTone: Equatable, Sendable {
    case dictateBlue
    case translateIndigo
    case askAIEmerald
    case failedAmber

    public var color: Color {
        switch self {
        case .dictateBlue:
            return Color(red: 59 / 255, green: 130 / 255, blue: 246 / 255)
        case .translateIndigo:
            return Color(red: 129 / 255, green: 140 / 255, blue: 248 / 255)
        case .askAIEmerald:
            return Color(red: 52 / 255, green: 211 / 255, blue: 153 / 255)
        case .failedAmber:
            return Color(red: 245 / 255, green: 158 / 255, blue: 11 / 255)
        }
    }
}

public struct HistoryEntryPresentation: Equatable, Sendable {
    public let accentTone: HistoryEntryAccentTone
    public let modeLabel: String
    public let contextLabel: String
    public let metadataPrefix: String
    public let askAIQuestionText: String?
    public let usesTwoBlockQALayout: Bool
    public let copyHelpText: String

    public init(entry: HistoryEntry) {
        if entry.isFailed {
            self.accentTone = .failedAmber
        } else {
            switch entry.sessionMode {
            case .dictate:
                self.accentTone = .dictateBlue
            case .translate:
                self.accentTone = .translateIndigo
            case .askAI:
                self.accentTone = .askAIEmerald
            }
        }

        let mode = entry.sessionMode.displayName
        self.modeLabel = mode

        let context: String
        switch entry.sessionMode {
        case .dictate:
            let trimmedPreset = entry.promptPresetName.trimmingCharacters(in: .whitespacesAndNewlines)
            context = trimmedPreset.isEmpty ? PromptPreset.builtInDefault.name : trimmedPreset
        case .translate:
            context = entry.translationTargetLanguage?.displayName ?? entry.targetLanguage.displayName
        case .askAI:
            context = "Web Search"
        }
        self.contextLabel = context
        self.metadataPrefix = "\(mode) • \(context)"

        if !entry.isFailed && entry.sessionMode == .askAI,
           let rawQuestion = entry.askAIQuestion?.trimmingCharacters(in: .whitespacesAndNewlines),
           !rawQuestion.isEmpty {
            self.askAIQuestionText = rawQuestion
            self.usesTwoBlockQALayout = true
        } else {
            self.askAIQuestionText = nil
            self.usesTwoBlockQALayout = false
        }

        self.copyHelpText = entry.sessionMode == .askAI ? "Copy Answer" : "Copy Structured Output"
    }
}

public struct HistoryEntryRowView: View {
    public static let accentBarWidth: CGFloat = 3.5

    let entry: HistoryEntry
    @ObservedObject var appModel: VritingAppModel

    @State private var isHovered = false
    @State private var isEditing = false
    @State private var draftOutput = ""

    private var presentation: HistoryEntryPresentation {
        HistoryEntryPresentation(entry: entry)
    }

    private var isPlaying: Bool {
        appModel.playingEntryID == entry.id
    }

    private var isRetrying: Bool {
        appModel.retryingEntryIDs.contains(entry.id)
    }

    private var isJustCopied: Bool {
        appModel.copiedEntryID == entry.id
    }

    public init(entry: HistoryEntry, appModel: VritingAppModel) {
        self.entry = entry
        self.appModel = appModel
    }

    public var body: some View {
        let currentPresentation = presentation

        HStack(spacing: 0) {
            Rectangle()
                .fill(currentPresentation.accentTone.color)
                .frame(width: Self.accentBarWidth)
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .center, spacing: 8) {
                    metadataHeader(currentPresentation)

                    Spacer(minLength: 8)

                    hoverActionButtons(currentPresentation)
                        .opacity(shouldShowActions ? 1 : 0)
                        .allowsHitTesting(shouldShowActions)
                        .animation(.easeInOut(duration: 0.14), value: shouldShowActions)
                }

                if entry.isFailed {
                    failedBody
                } else if isEditing {
                    editingBody
                } else if currentPresentation.usesTwoBlockQALayout,
                          let question = currentPresentation.askAIQuestionText {
                    askAIQuestionAnswerBody(question: question, answer: entry.structuredOutput ?? "")
                } else {
                    Text(entry.structuredOutput ?? "")
                        .font(.body)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
        }
        .background(Color(nsColor: .controlBackgroundColor))
        .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 11, style: .continuous)
                .strokeBorder(cardBorderColor(for: currentPresentation), lineWidth: 1)
        )
        .contentShape(Rectangle())
        .onHover { hovering in
            isHovered = hovering
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("history-entry-\(entry.id.uuidString)")
    }

    private func metadataHeader(_ presentation: HistoryEntryPresentation) -> some View {
        HStack(spacing: 4) {
            Text(presentation.metadataPrefix)
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)

            Text("•")
                .font(.caption)
                .foregroundStyle(.tertiary)

            Text(entry.createdAt, format: .dateTime.month().day().hour().minute())
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
        .accessibilityIdentifier("history-entry-metadata")
    }

    private func cardBorderColor(for presentation: HistoryEntryPresentation) -> Color {
        if entry.isFailed {
            return presentation.accentTone.color.opacity(0.45)
        }
        if isHovered {
            return presentation.accentTone.color.opacity(0.35)
        }
        return Color.secondary.opacity(0.16)
    }

    private var shouldShowActions: Bool {
        isHovered || isEditing || isPlaying || isRetrying || isJustCopied
    }

    @ViewBuilder
    private func hoverActionButtons(_ presentation: HistoryEntryPresentation) -> some View {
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
                .help("Retry in \(entry.sessionMode.displayName) Mode")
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
                .help(presentation.copyHelpText)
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
                .help(entry.sessionMode == .askAI ? "Edit Answer" : "Edit Structured Output")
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

    private func askAIQuestionAnswerBody(question: String, answer: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Q: \(question)")
                .font(.subheadline.weight(.medium))
                .foregroundStyle(.secondary)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(Color.primary.opacity(0.05))
                )
                .accessibilityIdentifier("history-entry-qa-question")

            Text("A: \(answer)")
                .font(.body)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("history-entry-qa-answer")
        }
    }

    private var failedBody: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let message = entry.errorMessage, !message.isEmpty {
                Text("\(message) — Raw audio saved locally; hover to Play or Retry.")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Color(red: 245 / 255, green: 158 / 255, blue: 11 / 255))
            } else {
                Text("Request failed — Raw audio saved locally; hover to Play or Retry.")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Color(red: 245 / 255, green: 158 / 255, blue: 11 / 255))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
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
