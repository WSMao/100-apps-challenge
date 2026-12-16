import SwiftUI
import DelphinCore

/// Main Window tab for browsing saved flashcards, inspecting accumulated contexts & encounter counts, and deleting cards.
public struct FlashcardsBrowserView: View {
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
        HSplitView {
            // Left: Flashcard list
            VStack(spacing: 0) {
                HStack {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(.secondary)
                    TextField("搜尋生字卡、釋義或例句…", text: $viewModel.searchQuery)
                        .textFieldStyle(.plain)
                }
                .padding(8)
                .background(Color.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 8))
                .padding(10)

                Divider()

                if viewModel.filteredFlashcards.isEmpty {
                    ContentUnavailableView(
                        "尚無生字卡",
                        systemImage: "rectangle.stack",
                        description: Text("查詞後點擊「加入生字卡」即可自動收錄與累積上下文。")
                    )
                } else {
                    List(viewModel.filteredFlashcards, id: \.id, selection: $selectedCardID) { card in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(card.word)
                                    .font(.headline)
                                if let firstDef = card.definitions.first {
                                    Text(firstDef.meaning)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                        .lineLimit(1)
                                }
                            }
                            Spacer()
                            Text("×\(card.encounterCount)")
                                .font(.caption.monospacedDigit().weight(.semibold))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Color.accentColor.opacity(0.14), in: Capsule())
                        }
                        .padding(.vertical, 2)
                        .tag(card.id)
                    }
                }
            }
            .frame(minWidth: 240, maxWidth: 320)

            // Right: Selected card detail & accumulated ContextEntry list
            Group {
                if let card = selectedCard {
                    cardDetailView(card)
                } else {
                    ContentUnavailableView(
                        "選擇一張生字卡",
                        systemImage: "doc.text.magnifyingglass",
                        description: Text("點選左側生字卡檢視釋義、FSRS 狀態與累積上下文。")
                    )
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .onAppear {
            viewModel.refresh()
        }
    }

    private func cardDetailView(_ card: Flashcard) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 8) {
                            Text(card.word)
                                .font(.largeTitle.bold())
                            Text("詞元：\(card.lemma)")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(Color.secondary.opacity(0.12), in: Capsule())
                        }
                        if let phonetic = card.kkPhonetic, !phonetic.isEmpty {
                            Text("KK \(phonetic)")
                                .font(.title3.monospaced())
                                .foregroundStyle(.secondary)
                        }
                    }

                    Spacer()

                    Button {
                        Task { await viewModel.playWord(for: card) }
                    } label: {
                        Label("發音", systemImage: "speaker.wave.2")
                    }

                    Button(role: .destructive) {
                        viewModel.deleteFlashcard(card)
                        if selectedCardID == card.id {
                            selectedCardID = nil
                        }
                    } label: {
                        Label("刪除", systemImage: "trash")
                    }
                }

                // Encounter & FSRS metadata
                HStack(spacing: 16) {
                    Label("收錄 \(card.encounterCount) 次", systemImage: "number")
                    Label("狀態：\(card.state.rawValue)", systemImage: "brain.head.profile")
                    Label("下次複習：\(card.dueAt.formatted(date: .abbreviated, time: .shortened))", systemImage: "calendar")
                }
                .font(.caption)
                .foregroundStyle(.secondary)

                Divider()

                // Definitions
                VStack(alignment: .leading, spacing: 6) {
                    Text("釋義")
                        .font(.headline)
                    ForEach(Array(card.definitions.enumerated()), id: \.offset) { _, def in
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            if !def.partOfSpeech.isEmpty {
                                Text(def.partOfSpeech)
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.secondary)
                            }
                            Text(def.meaning)
                        }
                    }
                }

                // Accumulated Context Entries
                let contexts = (card.contexts ?? []).sorted { $0.capturedAt > $1.capturedAt }
                if !contexts.isEmpty {
                    Divider()
                    VStack(alignment: .leading, spacing: 8) {
                        Text("累積語境紀錄 (\(contexts.count))")
                            .font(.headline)
                        ForEach(contexts, id: \.id) { context in
                            VStack(alignment: .leading, spacing: 4) {
                                Text("「\(context.sentence)」")
                                    .font(.body)
                                HStack(spacing: 10) {
                                    if let app = context.sourceApp, !app.isEmpty {
                                        Label(app, systemImage: "app")
                                    }
                                    Text(context.capturedAt.formatted(date: .abbreviated, time: .shortened))
                                }
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            }
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 8))
                        }
                    }
                }

                // Dictionary Examples
                if !card.examples.isEmpty {
                    Divider()
                    VStack(alignment: .leading, spacing: 8) {
                        Text("字典例句")
                            .font(.headline)
                        ForEach(Array(card.examples.enumerated()), id: \.offset) { _, example in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(example.english)
                                if !example.traditionalChinese.isEmpty {
                                    Text(example.traditionalChinese)
                                        .font(.callout)
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
            }
            .padding(20)
        }
    }
}
