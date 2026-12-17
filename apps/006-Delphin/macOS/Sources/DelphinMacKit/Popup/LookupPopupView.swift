import SwiftUI
import DelphinCore

/// Minimalist floating dictionary card presented near the cursor without stealing focus.
/// Structured as a 3-zone vertical layout (Pinned Header / Bounded Scrollable Middle / Pinned Footer)
/// so the word title, speaker, close `✕` button, and "加入生字卡" CTA are never clipped.
public struct LookupPopupView: View {
    @Environment(\.colorScheme) private var systemColorScheme
    @Bindable private var viewModel: LookupPopupViewModel
    private let settingsStore: DelphinSettingsStore?
    private let onDismiss: () -> Void
    private let onFlashcardSaved: (() -> Void)?
    private let onContentSizeMayHaveChanged: (() -> Void)?

    @State private var isShowingCustomAddForm: Bool = false
    @State private var customPhonetic: String = ""
    @State private var customDefinition: String = ""
    @State private var customExamples: String = ""
    @State private var customAddError: String?

    public init(
        viewModel: LookupPopupViewModel,
        settingsStore: DelphinSettingsStore? = nil,
        onDismiss: @escaping () -> Void,
        onFlashcardSaved: (() -> Void)? = nil,
        onContentSizeMayHaveChanged: (() -> Void)? = nil
    ) {
        self.viewModel = viewModel
        self.settingsStore = settingsStore
        self.onDismiss = onDismiss
        self.onFlashcardSaved = onFlashcardSaved
        self.onContentSizeMayHaveChanged = onContentSizeMayHaveChanged
    }

    private var themePreference: DelphinThemePreference {
        settingsStore?.themePreference ?? .system
    }

    private var palette: DelphinThemePalette {
        themePreference.resolvedPalette(for: systemColorScheme)
    }

    public var body: some View {
        let p = palette
        VStack(alignment: .leading, spacing: 0) {
            switch viewModel.state {
            case .idle:
                idleView(palette: p)
            case .loading(let query):
                loadingView(query: query, palette: p)
            case .found(let entry):
                foundView(entry: entry, palette: p)
            case .notFound(let query, let message, let suggestions):
                notFoundView(query: query, message: message, suggestions: suggestions, palette: p)
            }

            // Phase 1 explicitly keeps the popup minimal: bottom AI follow-up input is hidden.
            if viewModel.isAIFollowUpInputEnabled {
                EmptyView()
            }
        }
        .frame(width: FloatingLookupPanelController.defaultPanelSize.width)
        .background(
            p.cardBackground,
            in: RoundedRectangle(cornerRadius: p.cornerRadius, style: .continuous)
        )
        .clipShape(RoundedRectangle(cornerRadius: p.cornerRadius, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: p.cornerRadius, style: .continuous)
                .strokeBorder(p.border, lineWidth: 1)
        )
        .shadow(color: p.cardShadowColor, radius: 18, x: 0, y: 10)
        .preferredColorScheme(themePreference.preferredColorScheme)
        .onChange(of: viewModel.state) { _, _ in
            isShowingCustomAddForm = false
            customAddError = nil
            onContentSizeMayHaveChanged?()
        }
        .onChange(of: isShowingCustomAddForm) { _, _ in
            onContentSizeMayHaveChanged?()
        }
        .onExitCommand {
            onDismiss()
        }
    }

    private func idleView(palette p: DelphinThemePalette) -> some View {
        HStack(spacing: 10) {
            Text("🐬")
                .font(.title3)
            Text("Delphin 查詞")
                .font(.headline)
                .foregroundStyle(p.primaryText)
            Spacer()
            dismissButton(palette: p)
        }
        .padding(16)
    }

    private func loadingView(query: String, palette p: DelphinThemePalette) -> some View {
        HStack(spacing: 10) {
            ProgressView()
                .controlSize(.small)
                .tint(p.accent)
            Text("查詢「\(query)」中…")
                .font(.subheadline.weight(.medium))
                .foregroundStyle(p.primaryText)
                .lineLimit(1)
            Spacer()
            dismissButton(palette: p)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 18)
    }

    private func foundView(entry: DictionaryEntry, palette p: DelphinThemePalette) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            // 1. Pinned Header (Never Clipped)
            HStack(alignment: .top, spacing: 10) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .center, spacing: 8) {
                        Text(entry.word)
                            .font(.title2.bold())
                            .foregroundStyle(p.primaryText)
                            .textSelection(.enabled)
                            .lineLimit(2)

                        if viewModel.isCustomEntry {
                            Text("★ 自建詞庫")
                                .font(.caption2.weight(.semibold))
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(p.badgeBackground, in: Capsule())
                                .foregroundStyle(p.badgeForeground)
                        }
                    }

                    if let phonetic = entry.kkPhonetic, !phonetic.isEmpty {
                        Text("KK \(phonetic)")
                            .font(.caption.monospaced())
                            .foregroundStyle(p.subtleText)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                HStack(spacing: 6) {
                    Button {
                        Task { await viewModel.playWord() }
                    } label: {
                        Image(systemName: isPlayingWord(entry.word) ? "speaker.wave.3.fill" : "speaker.wave.2.fill")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(p.accent)
                            .frame(width: 30, height: 30)
                            .background(p.accentSoft, in: Circle())
                    }
                    .buttonStyle(.plain)
                    .help("播放單字發音")

                    dismissButton(palette: p)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 16)
            .padding(.bottom, 12)
            .fixedSize(horizontal: false, vertical: true)

            Rectangle()
                .fill(p.border)
                .frame(height: 1)

            // 2. Bounded Scrollable Middle Definitions & Bilingual Example Cards
            ViewThatFits(in: .vertical) {
                definitionsAndExamplesContent(entry: entry, palette: p)
                ScrollView(.vertical, showsIndicators: true) {
                    definitionsAndExamplesContent(entry: entry, palette: p)
                }
                .frame(height: 240)
            }
            .frame(minHeight: 44, maxHeight: 240)

            Rectangle()
                .fill(p.border)
                .frame(height: 1)

            // 3. Pinned Footer (Never Clipped)
            HStack(spacing: 12) {
                if let errorMessage = viewModel.saveErrorMessage {
                    Text(errorMessage)
                        .font(.caption)
                        .foregroundStyle(p.ratingAgainForeground)
                        .lineLimit(1)
                } else if viewModel.savedEncounterCount > 0 {
                    Text("已累積收錄 \(viewModel.savedEncounterCount) 次語境")
                        .font(.caption)
                        .foregroundStyle(p.subtleText)
                } else {
                    HStack(spacing: 6) {
                        DelphinAppIconMark(size: 16, isDark: p.isDark)
                        Text("Delphin")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(p.subtleText)
                    }
                }

                Spacer()

                Button {
                    if (try? viewModel.saveToFlashcards()) != nil {
                        onFlashcardSaved?()
                    }
                } label: {
                    Text(viewModel.isSavedToFlashcards ? "✓ 再次收錄語境" : "＋ 加入生字卡")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(p.accentForeground)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 7)
                        .background(p.accent, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(p.elevatedBackground)
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func definitionsAndExamplesContent(entry: DictionaryEntry, palette p: DelphinThemePalette) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            // Definitions (POS pill + meaning)
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(entry.definitions.enumerated()), id: \.offset) { _, def in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        if !def.partOfSpeech.isEmpty {
                            Text(def.partOfSpeech)
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(p.accent)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(p.accentSoft, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                        }
                        Text(def.meaning)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(p.primaryText)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }

            // Bilingual Example Cards
            if !entry.examples.isEmpty {
                Rectangle()
                    .fill(p.border)
                    .frame(height: 1)

                VStack(alignment: .leading, spacing: 8) {
                    Text("精選雙語例句")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(p.subtleText)

                    ForEach(Array(entry.examples.enumerated()), id: \.offset) { index, example in
                        HStack(alignment: .top, spacing: 10) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(example.english)
                                    .font(.caption)
                                    .foregroundStyle(p.primaryText)
                                    .fixedSize(horizontal: false, vertical: true)
                                if !example.traditionalChinese.isEmpty {
                                    Text(example.traditionalChinese)
                                        .font(.caption)
                                        .foregroundStyle(p.subtleText)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)

                            Button {
                                Task { await viewModel.playExample(at: index) }
                            } label: {
                                Image(systemName: isPlayingSentence(lemma: entry.lemma, index: index) ? "speaker.wave.2.fill" : "speaker.wave.1.fill")
                                    .font(.system(size: 10, weight: .semibold))
                                    .foregroundStyle(p.accent)
                                    .frame(width: 24, height: 24)
                                    .background(p.accentSoft, in: Circle())
                            }
                            .buttonStyle(.plain)
                            .help("播放例句發音")
                        }
                        .padding(10)
                        .background(p.elevatedBackground, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(p.border, lineWidth: 1)
                        )
                    }
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func notFoundView(
        query: String,
        message: String,
        suggestions: [String],
        palette p: DelphinThemePalette
    ) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                Text("?")
                    .font(.subheadline.bold())
                    .foregroundStyle(p.accent)
                    .frame(width: 28, height: 28)
                    .background(p.accentSoft, in: RoundedRectangle(cornerRadius: 8, style: .continuous))

                Text(message)
                    .font(.headline.bold())
                    .foregroundStyle(p.primaryText)

                Spacer()

                dismissButton(palette: p)
            }

            if !query.isEmpty {
                Text(suggestions.isEmpty ? "找不到「\(query)」的字典釋義。" : "找不到「\(query)」的字典釋義，你是不是要找：")
                    .font(.caption)
                    .foregroundStyle(p.secondaryText)
            }

            if !suggestions.isEmpty {
                LazyVGrid(
                    columns: [GridItem(.adaptive(minimum: 90), spacing: 8)],
                    alignment: .leading,
                    spacing: 8
                ) {
                    ForEach(suggestions, id: \.self) { suggestion in
                        Button {
                            Task { await viewModel.retryWithSuggestion(suggestion) }
                        } label: {
                            Text(suggestion)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(p.accent)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(p.accentSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            if !query.isEmpty && viewModel.canAddToCustomDictionary {
                Rectangle()
                    .fill(p.border)
                    .frame(height: 1)

                if isShowingCustomAddForm {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("將「\(query)」加入自建詞庫")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(p.primaryText)

                        TextField("音標（選填，例：[kənˋfɪg]）", text: $customPhonetic)
                            .textFieldStyle(.plain)
                            .font(.caption.monospaced())
                            .padding(.horizontal, 9)
                            .padding(.vertical, 6)
                            .background(p.elevatedBackground, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(p.border, lineWidth: 1))

                        TextField("解釋 *（例：組態；配置）", text: $customDefinition)
                            .textFieldStyle(.plain)
                            .font(.caption)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 6)
                            .background(p.elevatedBackground, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(p.border, lineWidth: 1))

                        TextField("例句（選填）", text: $customExamples)
                            .textFieldStyle(.plain)
                            .font(.caption)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 6)
                            .background(p.elevatedBackground, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(p.border, lineWidth: 1))

                        if let customAddError {
                            Text(customAddError)
                                .font(.caption2)
                                .foregroundStyle(p.ratingAgainForeground)
                        }

                        HStack(spacing: 8) {
                            Spacer()
                            Button("取消") {
                                isShowingCustomAddForm = false
                                customAddError = nil
                            }
                            .buttonStyle(.plain)
                            .font(.caption)
                            .foregroundStyle(p.secondaryText)

                            Button {
                                Task {
                                    do {
                                        _ = try await viewModel.addWordToCustomDictionary(
                                            term: query,
                                            phonetic: customPhonetic,
                                            definition: customDefinition,
                                            examplesText: customExamples
                                        )
                                        customPhonetic = ""
                                        customDefinition = ""
                                        customExamples = ""
                                        customAddError = nil
                                        isShowingCustomAddForm = false
                                    } catch {
                                        customAddError = error.localizedDescription
                                    }
                                }
                            } label: {
                                Text("儲存並查詢")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(p.accentForeground)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 6)
                                    .background(p.accent, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                } else {
                    HStack {
                        Text("要將「\(query)」加入自建詞庫嗎？")
                            .font(.caption)
                            .foregroundStyle(p.subtleText)
                            .lineLimit(1)
                        Spacer()
                        Button {
                            customPhonetic = ""
                            customDefinition = ""
                            customExamples = ""
                            customAddError = nil
                            isShowingCustomAddForm = true
                        } label: {
                            Text("＋ 加入字典")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(p.accentForeground)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(p.accent, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .padding(16)
    }

    private func dismissButton(palette p: DelphinThemePalette) -> some View {
        Button(action: onDismiss) {
            Image(systemName: "xmark")
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(p.secondaryText)
                .frame(width: 30, height: 30)
                .background(p.elevatedBackground, in: Circle())
                .overlay(Circle().strokeBorder(p.border, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("popup-close-button")
        .help("關閉彈卡 (Esc)")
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
