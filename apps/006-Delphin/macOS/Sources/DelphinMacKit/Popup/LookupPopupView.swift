import SwiftUI
import DelphinCore

/// Minimalist floating dictionary card presented near the cursor without stealing focus.
/// Intentionally hides the bottom AI follow-up input box in Phase 1 (US-1.6).
public struct LookupPopupView: View {
    @Bindable private var viewModel: LookupPopupViewModel
    private let onDismiss: () -> Void
    private let onFlashcardSaved: (() -> Void)?
    private let onContentSizeMayHaveChanged: (() -> Void)?

    public init(
        viewModel: LookupPopupViewModel,
        onDismiss: @escaping () -> Void,
        onFlashcardSaved: (() -> Void)? = nil,
        onContentSizeMayHaveChanged: (() -> Void)? = nil
    ) {
        self.viewModel = viewModel
        self.onDismiss = onDismiss
        self.onFlashcardSaved = onFlashcardSaved
        self.onContentSizeMayHaveChanged = onContentSizeMayHaveChanged
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            switch viewModel.state {
            case .idle:
                idleView
            case .loading(let query):
                loadingView(query: query)
            case .found(let entry):
                foundView(entry: entry)
            case .notFound(let query, let message, let suggestions):
                notFoundView(query: query, message: message, suggestions: suggestions)
            }

            // Phase 1 explicitly keeps the popup minimal: bottom AI follow-up input is hidden.
            if viewModel.isAIFollowUpInputEnabled {
                EmptyView()
            }
        }
        .padding(14)
        .frame(width: 360)
        .background(
            Color(nsColor: .windowBackgroundColor),
            in: RoundedRectangle(cornerRadius: 14, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(Color(nsColor: .separatorColor), lineWidth: 1)
        )
        .shadow(color: .black.opacity(0.24), radius: 14, x: 0, y: 8)
        .onChange(of: viewModel.state) { _, _ in
            onContentSizeMayHaveChanged?()
        }
    }

    private var idleView: some View {
        HStack {
            Text("Delphin 查詞")
                .font(.headline)
            Spacer()
            dismissButton
        }
    }

    private func loadingView(query: String) -> some View {
        HStack(spacing: 10) {
            ProgressView()
                .controlSize(.small)
            Text("查詢「\(query)」中…")
                .font(.subheadline)
                .foregroundStyle(Color(nsColor: .labelColor))
            Spacer()
            dismissButton
        }
        .padding(.vertical, 8)
    }

    private func foundView(entry: DictionaryEntry) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            // Header: Word, Custom badge, KK phonetic, pronunciation & dismiss
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Text(entry.word)
                            .font(.title3.bold())
                            .textSelection(.enabled)

                        if viewModel.isCustomEntry {
                            Text("自建詞庫")
                                .font(.caption2.weight(.semibold))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Color.accentColor.opacity(0.16), in: Capsule())
                                .foregroundStyle(Color.accentColor)
                        }
                    }

                    if let phonetic = entry.kkPhonetic, !phonetic.isEmpty {
                        Text("KK \(phonetic)")
                            .font(.callout.monospaced())
                            .foregroundStyle(Color(nsColor: .secondaryLabelColor))
                    }
                }

                Spacer()

                Button {
                    Task { await viewModel.playWord() }
                } label: {
                    Image(systemName: isPlayingWord(entry.word) ? "speaker.wave.3.fill" : "speaker.wave.2")
                        .font(.body)
                        .foregroundStyle(Color(nsColor: .labelColor))
                }
                .buttonStyle(.borderless)
                .help("播放單字發音")

                dismissButton
            }

            Divider()

            ViewThatFits(in: .vertical) {
                definitionsAndExamplesContent(entry: entry)
                ScrollView {
                    definitionsAndExamplesContent(entry: entry)
                }
                .frame(height: 240)
            }

            Divider()

            // Footer: One-click Add to Flashcards
            HStack {
                if let errorMessage = viewModel.saveErrorMessage {
                    Text(errorMessage)
                        .font(.caption)
                        .foregroundStyle(.red)
                        .lineLimit(1)
                } else if viewModel.savedEncounterCount > 0 {
                    Text("已收錄 \(viewModel.savedEncounterCount) 次")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                Spacer()

                Button {
                    if (try? viewModel.saveToFlashcards()) != nil {
                        onFlashcardSaved?()
                    }
                } label: {
                    Label(
                        viewModel.isSavedToFlashcards ? "已加入生字卡" : "加入生字卡",
                        systemImage: viewModel.isSavedToFlashcards ? "checkmark.circle.fill" : "plus.circle.fill"
                    )
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }
        }
    }

    private func definitionsAndExamplesContent(entry: DictionaryEntry) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            // Definitions (POS + Traditional Chinese / English)
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(entry.definitions.enumerated()), id: \.offset) { _, def in
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        if !def.partOfSpeech.isEmpty {
                            Text(def.partOfSpeech)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Color(nsColor: .labelColor))
                                .padding(.horizontal, 5)
                                .padding(.vertical, 1)
                                .background(
                                    Color(nsColor: .quaternaryLabelColor).opacity(0.45),
                                    in: RoundedRectangle(cornerRadius: 4)
                                )
                        }
                        Text(def.meaning)
                            .font(.body)
                            .foregroundStyle(Color(nsColor: .labelColor))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }

            // Bilingual Example Sentences (>= 3 when available)
            if !entry.examples.isEmpty {
                Divider()

                VStack(alignment: .leading, spacing: 8) {
                    Text("例句")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color(nsColor: .secondaryLabelColor))

                    ForEach(Array(entry.examples.enumerated()), id: \.offset) { index, example in
                        HStack(alignment: .top, spacing: 6) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(example.english)
                                    .font(.callout)
                                    .foregroundStyle(Color(nsColor: .labelColor))
                                    .fixedSize(horizontal: false, vertical: true)
                                if !example.traditionalChinese.isEmpty {
                                    Text(example.traditionalChinese)
                                        .font(.caption)
                                        .foregroundStyle(Color(nsColor: .secondaryLabelColor))
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                            }
                            Spacer(minLength: 4)
                            Button {
                                Task { await viewModel.playExample(at: index) }
                            } label: {
                                Image(systemName: isPlayingSentence(lemma: entry.lemma, index: index) ? "speaker.wave.2.fill" : "speaker.wave.1")
                                    .font(.caption)
                                    .foregroundStyle(Color(nsColor: .labelColor))
                            }
                            .buttonStyle(.borderless)
                            .help("播放例句發音")
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func notFoundView(query: String, message: String, suggestions: [String]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label(message, systemImage: "questionmark.circle")
                    .font(.headline)
                    .foregroundStyle(Color(nsColor: .labelColor))
                Spacer()
                dismissButton
            }

            if !query.isEmpty {
                Text("找不到「\(query)」的字典釋義。")
                    .font(.callout)
                    .foregroundStyle(Color(nsColor: .labelColor).opacity(0.85))
            }

            if !suggestions.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Did you mean...")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color(nsColor: .secondaryLabelColor))

                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 90), spacing: 6)], alignment: .leading, spacing: 6) {
                        ForEach(suggestions, id: \.self) { suggestion in
                            Button(suggestion) {
                                Task { await viewModel.retryWithSuggestion(suggestion) }
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        }
                    }
                }
            }
        }
    }

    private var dismissButton: some View {
        Button(action: onDismiss) {
            Image(systemName: "xmark.circle.fill")
                .foregroundStyle(Color(nsColor: .secondaryLabelColor))
        }
        .buttonStyle(.borderless)
        .help("關閉彈卡")
    }

    private func isPlayingWord(_ word: String) -> Bool {
        if case .word(let active) = viewModel.activePlaybackTarget {
            return active == word
        }
        return false
    }

    private func isPlayingSentence(lemma: String, index: Int) -> Bool {
        if case .sentence(let id, _) = viewModel.activePlaybackTarget {
            return id == "\(lemma)-ex-\(index)"
        }
        return false
    }
}
