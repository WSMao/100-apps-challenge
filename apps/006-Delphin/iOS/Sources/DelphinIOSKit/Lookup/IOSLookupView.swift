import SwiftUI
import DelphinCore

/// Instant dictionary lookup tab for iOS 18+.
/// Displays 3-tier lookup results, custom-dictionary badge, word & sentence pronunciation,
/// one-tap "Add to Flashcards", and clickable "Did you mean..." suggestions.
/// Phase 1 intentionally hides the AI follow-up input (US-1.6).
public struct IOSLookupView: View {
    @Bindable private var viewModel: IOSLookupViewModel
    private let onFlashcardSaved: (() -> Void)?

    public init(
        viewModel: IOSLookupViewModel,
        onFlashcardSaved: (() -> Void)? = nil
    ) {
        self.viewModel = viewModel
        self.onFlashcardSaved = onFlashcardSaved
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    searchBar

                    if !viewModel.contextSentence.isEmpty {
                        capturedContextBanner
                    }

                    if let banner = viewModel.saveBannerMessage {
                        Label(banner, systemImage: "checkmark.circle.fill")
                            .font(.subheadline)
                            .foregroundStyle(.green)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(.green.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
                    }

                    if let error = viewModel.errorMessage {
                        Label(error, systemImage: "exclamationmark.triangle.fill")
                            .font(.subheadline)
                            .foregroundStyle(.red)
                    }

                    if viewModel.isSearching {
                        ProgressView("查詢中…")
                            .frame(maxWidth: .infinity, alignment: .center)
                            .padding(.vertical, 32)
                    } else if let entry = viewModel.currentEntry {
                        entryCard(entry)
                    } else if case .notFound(let missedQuery, let suggestions) = viewModel.result {
                        notFoundCard(query: missedQuery, suggestions: suggestions)
                    } else {
                        emptyStateView
                    }
                }
                .padding()
            }
            .navigationTitle("查詞")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.large)
            #endif
        }
    }

    private var searchBar: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass")
                .foregroundStyle(.secondary)

            TextField("輸入英文單字或片語…", text: $viewModel.query)
                #if os(iOS)
                .textInputAutocapitalization(.never)
                #endif
                .autocorrectionDisabled(true)
                .submitLabel(.search)
                .onSubmit {
                    Task { await viewModel.lookup() }
                }

            if !viewModel.query.isEmpty {
                Button {
                    viewModel.clear()
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("清除查詢")
            }

            Button("查詢") {
                Task { await viewModel.lookup() }
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.small)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 12))
    }

    private var capturedContextBanner: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Label("擷取語境", systemImage: "text.quote")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                if let sourceApp = viewModel.sourceApp, !sourceApp.isEmpty {
                    Text("・\(sourceApp)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            Text(viewModel.contextSentence)
                .font(.footnote)
                .foregroundStyle(.primary)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.blue.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
    }

    private func entryCard(_ entry: DictionaryEntry) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text(entry.word)
                            .font(.title.bold())
                        if viewModel.isCurrentEntryCustom {
                            Text("自建詞庫")
                                .font(.caption.weight(.semibold))
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(.orange.opacity(0.18), in: Capsule())
                                .foregroundStyle(.orange)
                        }
                    }
                    if let phonetic = entry.kkPhonetic, !phonetic.isEmpty {
                        Text(phonetic)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }

                Spacer()

                Button {
                    Task { await viewModel.playCurrentWord() }
                } label: {
                    Image(systemName: viewModel.isPlayingWord ? "speaker.wave.3.fill" : "speaker.wave.2")
                        .font(.title3)
                        .padding(10)
                        .background(.tint.opacity(0.12), in: Circle())
                }
                .accessibilityLabel("播放單字發音")
            }

            if !entry.definitions.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(Array(entry.definitions.enumerated()), id: \.offset) { _, def in
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            if !def.partOfSpeech.isEmpty {
                                Text(def.partOfSpeech)
                                    .font(.caption.weight(.semibold))
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(.secondary.opacity(0.15), in: RoundedRectangle(cornerRadius: 4))
                            }
                            Text(def.meaning)
                                .font(.body)
                        }
                    }
                }
            }

            if !entry.examples.isEmpty {
                Divider()
                VStack(alignment: .leading, spacing: 10) {
                    Text("例句")
                        .font(.headline)

                    ForEach(Array(entry.examples.enumerated()), id: \.offset) { index, example in
                        HStack(alignment: .top, spacing: 10) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(example.english)
                                    .font(.subheadline)
                                if !example.traditionalChinese.isEmpty {
                                    Text(example.traditionalChinese)
                                        .font(.footnote)
                                        .foregroundStyle(.secondary)
                                }
                            }
                            Spacer()
                            Button {
                                Task { await viewModel.playExample(example, index: index) }
                            } label: {
                                Image(systemName: viewModel.isPlayingExample(at: index) ? "speaker.wave.3.fill" : "speaker.wave.2")
                                    .font(.subheadline)
                                    .padding(6)
                            }
                            .accessibilityLabel("播放例句發音")
                        }
                        .padding(10)
                        .background(.quaternary.opacity(0.35), in: RoundedRectangle(cornerRadius: 8))
                    }
                }
            }

            Button {
                if viewModel.saveCurrentEntryToFlashcards() != nil {
                    onFlashcardSaved?()
                }
            } label: {
                Label("加入生字卡", systemImage: "plus.rectangle.on.folder.fill")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 10)
            }
            .buttonStyle(.borderedProminent)
        }
        .padding(16)
        .background(.background, in: RoundedRectangle(cornerRadius: 16))
        .overlay(
            RoundedRectangle(cornerRadius: 16)
                .stroke(.quaternary, lineWidth: 1)
        )
    }

    private func notFoundCard(query: String, suggestions: [String]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Label("查無此單字：「\(query)」", systemImage: "questionmark.circle")
                .font(.headline)

            if !suggestions.isEmpty {
                Text("Did you mean…")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)

                FlowSuggestionsView(suggestions: suggestions) { suggestion in
                    Task { await viewModel.selectSuggestion(suggestion) }
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.quaternary.opacity(0.3), in: RoundedRectangle(cornerRadius: 14))
    }

    private var emptyStateView: some View {
        VStack(spacing: 10) {
            Image(systemName: "character.book.closed")
                .font(.system(size: 40))
                .foregroundStyle(.secondary)
            Text("即刻輸入英文單字或片語查詢")
                .font(.headline)
            Text("支援離線詞庫、自建專屬詞庫優先比對與一鍵加入生字卡。")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 48)
    }
}

private struct FlowSuggestionsView: View {
    let suggestions: [String]
    let onSelect: (String) -> Void

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 100), spacing: 8)], alignment: .leading, spacing: 8) {
            ForEach(suggestions, id: \.self) { suggestion in
                Button(suggestion) {
                    onSelect(suggestion)
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
        }
    }
}
