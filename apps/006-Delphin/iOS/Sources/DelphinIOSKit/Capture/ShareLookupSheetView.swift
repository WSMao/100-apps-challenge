import SwiftUI
import DelphinCore

/// Compact lookup and one-tap flashcard save sheet used by the iOS Share Sheet Extension,
/// Live Text OCR word tap, and built-in PDF / Web Article Readers.
public struct ShareLookupSheetView: View {
    @Bindable private var viewModel: IOSLookupViewModel
    private let request: DelphinCaptureRequest
    private let onFlashcardSaved: (() -> Void)?
    private let onOpenInApp: ((DelphinCaptureRequest) -> Void)?
    private let onDismiss: (() -> Void)?

    public init(
        viewModel: IOSLookupViewModel,
        request: DelphinCaptureRequest,
        onFlashcardSaved: (() -> Void)? = nil,
        onOpenInApp: ((DelphinCaptureRequest) -> Void)? = nil,
        onDismiss: (() -> Void)? = nil
    ) {
        self.viewModel = viewModel
        self.request = request
        self.onFlashcardSaved = onFlashcardSaved
        self.onOpenInApp = onOpenInApp
        self.onDismiss = onDismiss
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let context = request.contextSentence, !context.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 4) {
                                Label("語境", systemImage: "text.quote")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.secondary)
                                if let source = request.sourceApp, !source.isEmpty {
                                    Text("・\(source)")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                            }
                            Text(context)
                                .font(.footnote)
                                .foregroundStyle(.primary)
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(.blue.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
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

                    if viewModel.isSearching {
                        ProgressView("查詢「\(request.text)」…")
                            .frame(maxWidth: .infinity, alignment: .center)
                            .padding(.vertical, 24)
                    } else if let entry = viewModel.currentEntry {
                        compactEntryCard(entry)
                    } else if case .notFound(let missed, let suggestions) = viewModel.result {
                        notFoundCard(query: missed, suggestions: suggestions)
                    }
                }
                .padding()
            }
            .navigationTitle("Delphin 查詞")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                if let onOpenInApp {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("在 Delphin 開啟") {
                            onOpenInApp(request)
                        }
                    }
                }
                if let onDismiss {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("完成") {
                            onDismiss()
                        }
                    }
                }
            }
        }
        .task(id: request) {
            await viewModel.lookup(
                request.text,
                contextSentence: request.contextSentence,
                sourceApp: request.sourceApp,
                sourceURL: request.sourceURL
            )
        }
    }

    private func compactEntryCard(_ entry: DictionaryEntry) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Text(entry.word)
                            .font(.title2.bold())
                        if viewModel.isCurrentEntryCustom {
                            Text("自建詞庫")
                                .font(.caption2.weight(.semibold))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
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
                        .padding(8)
                        .background(.tint.opacity(0.12), in: Circle())
                }
                .accessibilityLabel("播放單字發音")
            }

            if !entry.definitions.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(entry.definitions.enumerated()), id: \.offset) { _, def in
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            if !def.partOfSpeech.isEmpty {
                                Text(def.partOfSpeech)
                                    .font(.caption.weight(.semibold))
                                    .padding(.horizontal, 5)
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
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(Array(entry.examples.prefix(3).enumerated()), id: \.offset) { index, example in
                        HStack(alignment: .top, spacing: 8) {
                            VStack(alignment: .leading, spacing: 2) {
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
                                    .font(.footnote)
                                    .padding(4)
                            }
                            .accessibilityLabel("播放例句發音")
                        }
                    }
                }
            }

            Button {
                if viewModel.saveCurrentEntryToFlashcards() != nil {
                    onFlashcardSaved?()
                }
            } label: {
                Label("一鍵加入生字卡", systemImage: "plus.rectangle.on.folder.fill")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
            }
            .buttonStyle(.borderedProminent)
        }
        .padding(14)
        .background(.background, in: RoundedRectangle(cornerRadius: 14))
        .overlay(
            RoundedRectangle(cornerRadius: 14)
                .stroke(.quaternary, lineWidth: 1)
        )
    }

    private func notFoundCard(query: String, suggestions: [String]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("查無此單字：「\(query)」", systemImage: "questionmark.circle")
                .font(.headline)
            if !suggestions.isEmpty {
                Text("Did you mean…")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 90), spacing: 8)], alignment: .leading, spacing: 8) {
                    ForEach(suggestions, id: \.self) { suggestion in
                        Button(suggestion) {
                            Task { await viewModel.selectSuggestion(suggestion) }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                    }
                }
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.quaternary.opacity(0.3), in: RoundedRectangle(cornerRadius: 12))
    }
}
