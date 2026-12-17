import SwiftUI
import DelphinCore

/// Main Window tab for browsing saved flashcards, inspecting accumulated contexts & encounter counts, and deleting cards.
public struct FlashcardsBrowserView: View {
    @Environment(\.delphinPalette) private var palette
    @Bindable private var viewModel: FlashcardReviewViewModel
    @State private var selectedCardID: UUID?

    public init(viewModel: FlashcardReviewViewModel) {
        self.viewModel = viewModel
    }

    private var selectedCard: Flashcard? {
        guard let selectedCardID else {
            return viewModel.filteredFlashcards.first
        }
        return viewModel.filteredFlashcards.first { $0.id == selectedCardID }
            ?? viewModel.filteredFlashcards.first
    }

    public var body: some View {
        HStack(spacing: 0) {
            // Left: Flashcard list
            VStack(spacing: 12) {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.caption)
                        .foregroundStyle(palette.subtleText)
                    TextField("搜尋生字卡、釋義或例句…", text: $viewModel.searchQuery)
                        .textFieldStyle(.plain)
                        .font(.callout)
                        .foregroundStyle(palette.primaryText)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(palette.elevatedBackground, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .strokeBorder(palette.border, lineWidth: 1)
                )
                .padding(.horizontal, 14)
                .padding(.top, 14)

                if viewModel.filteredFlashcards.isEmpty {
                    Spacer()
                    VStack(spacing: 8) {
                        Image(systemName: "rectangle.stack")
                            .font(.title2)
                            .foregroundStyle(palette.subtleText)
                        Text("尚無生字卡")
                            .font(.headline)
                            .foregroundStyle(palette.primaryText)
                        Text("查詞後點擊「加入生字卡」即可自動收錄與累積上下文。")
                            .font(.caption)
                            .foregroundStyle(palette.subtleText)
                            .multilineTextAlignment(.center)
                    }
                    .padding(16)
                    Spacer()
                } else {
                    ScrollView {
                        LazyVStack(spacing: 8) {
                            ForEach(viewModel.filteredFlashcards, id: \.id) { card in
                                flashcardRow(card)
                            }
                        }
                        .padding(.horizontal, 14)
                        .padding(.bottom, 14)
                    }
                }
            }
            .frame(width: 280)
            .background(palette.sidebarBackground)

            Rectangle()
                .fill(palette.border)
                .frame(width: 1)

            // Right: Selected card detail & accumulated ContextEntry list
            Group {
                if let card = selectedCard {
                    cardDetailView(card)
                } else {
                    VStack(spacing: 8) {
                        Image(systemName: "doc.text.magnifyingglass")
                            .font(.largeTitle)
                            .foregroundStyle(palette.subtleText)
                        Text("選擇一張生字卡")
                            .font(.headline)
                            .foregroundStyle(palette.primaryText)
                        Text("點選左側生字卡檢視釋義、FSRS 狀態與累積上下文。")
                            .font(.caption)
                            .foregroundStyle(palette.subtleText)
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(palette.cardBackground)
        }
        .onAppear {
            viewModel.refresh()
        }
    }

    private func flashcardRow(_ card: Flashcard) -> some View {
        let isSelected = selectedCard?.id == card.id
        return Button {
            selectedCardID = card.id
        } label: {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(card.word)
                        .font(.subheadline.bold())
                        .foregroundStyle(palette.primaryText)
                    if let firstDef = card.definitions.first {
                        Text(firstDef.meaning)
                            .font(.caption)
                            .foregroundStyle(palette.subtleText)
                            .lineLimit(1)
                    }
                }
                Spacer()
                Text("×\(card.encounterCount)")
                    .font(.caption2.monospacedDigit().weight(.semibold))
                    .foregroundStyle(palette.badgeForeground)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(palette.badgeBackground, in: Capsule())
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                isSelected ? palette.accentSoft : palette.cardBackground,
                in: RoundedRectangle(cornerRadius: 10, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .strokeBorder(isSelected ? palette.accent : palette.border, lineWidth: isSelected ? 1.5 : 1)
            )
        }
        .buttonStyle(.plain)
    }

    private func cardDetailView(_ card: Flashcard) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 8) {
                            Text(card.word)
                                .font(.largeTitle.bold())
                                .foregroundStyle(palette.primaryText)
                            Text("詞元：\(card.lemma)")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(palette.badgeForeground)
                                .padding(.horizontal, 9)
                                .padding(.vertical, 3)
                                .background(palette.badgeBackground, in: Capsule())
                        }
                        if let phonetic = card.kkPhonetic, !phonetic.isEmpty {
                            Text("KK \(phonetic)")
                                .font(.callout.monospaced())
                                .foregroundStyle(palette.subtleText)
                        }
                    }

                    Spacer()

                    HStack(spacing: 8) {
                        Button {
                            Task { await viewModel.playWord(for: card) }
                        } label: {
                            Label("發音", systemImage: "speaker.wave.2.fill")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(palette.accent)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(palette.accentSoft, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                        }
                        .buttonStyle(.plain)

                        Button {
                            viewModel.deleteFlashcard(card)
                            if selectedCardID == card.id {
                                selectedCardID = nil
                            }
                        } label: {
                            Label("刪除", systemImage: "trash")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(palette.ratingAgainForeground)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(palette.ratingAgainBackground, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }
                }

                // Encounter & FSRS metadata
                HStack(spacing: 16) {
                    Label("收錄 \(card.encounterCount) 次", systemImage: "number")
                    Label("狀態：\(card.state.rawValue)", systemImage: "brain.head.profile")
                    Label("下次複習：\(card.dueAt.formatted(date: .abbreviated, time: .shortened))", systemImage: "calendar")
                }
                .font(.caption)
                .foregroundStyle(palette.subtleText)

                Rectangle()
                    .fill(palette.border)
                    .frame(height: 1)

                // Definitions
                VStack(alignment: .leading, spacing: 8) {
                    Text("釋義")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(palette.subtleText)
                    ForEach(Array(card.definitions.enumerated()), id: \.offset) { _, def in
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            if !def.partOfSpeech.isEmpty {
                                Text(def.partOfSpeech)
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(palette.accent)
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 2)
                                    .background(palette.accentSoft, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                            }
                            Text(def.meaning)
                                .font(.body)
                                .foregroundStyle(palette.primaryText)
                        }
                    }
                }

                // Accumulated Context Entries
                let contexts = (card.contexts ?? []).sorted { $0.capturedAt > $1.capturedAt }
                if !contexts.isEmpty {
                    Rectangle()
                        .fill(palette.border)
                        .frame(height: 1)

                    VStack(alignment: .leading, spacing: 8) {
                        Text("累積語境紀錄 (\(contexts.count))")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.subtleText)
                        ForEach(contexts, id: \.id) { context in
                            VStack(alignment: .leading, spacing: 4) {
                                Text("「\(context.sentence)」")
                                    .font(.callout)
                                    .foregroundStyle(palette.primaryText)
                                HStack(spacing: 10) {
                                    if let app = context.sourceApp, !app.isEmpty {
                                        Label(app, systemImage: "app")
                                            .foregroundStyle(palette.accent)
                                    }
                                    Text(context.capturedAt.formatted(date: .abbreviated, time: .shortened))
                                        .foregroundStyle(palette.subtleText)
                                }
                                .font(.caption2)
                            }
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(palette.elevatedBackground, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .strokeBorder(palette.border, lineWidth: 1)
                            )
                        }
                    }
                }

                // Dictionary Examples
                if !card.examples.isEmpty {
                    Rectangle()
                        .fill(palette.border)
                        .frame(height: 1)

                    VStack(alignment: .leading, spacing: 8) {
                        Text("字典例句")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.subtleText)
                        ForEach(Array(card.examples.enumerated()), id: \.offset) { _, example in
                            VStack(alignment: .leading, spacing: 3) {
                                Text(example.english)
                                    .font(.callout)
                                    .foregroundStyle(palette.primaryText)
                                if !example.traditionalChinese.isEmpty {
                                    Text(example.traditionalChinese)
                                        .font(.caption)
                                        .foregroundStyle(palette.subtleText)
                                }
                            }
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(palette.elevatedBackground, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .strokeBorder(palette.border, lineWidth: 1)
                            )
                        }
                    }
                }
            }
            .padding(24)
        }
    }
}
