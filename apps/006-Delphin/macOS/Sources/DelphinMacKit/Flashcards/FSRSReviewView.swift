import SwiftUI
import DelphinCore

/// Main Window tab for interactive FSRS flashcard review sessions with flip & 4-level rating.
public struct FSRSReviewView: View {
    @Environment(\.delphinPalette) private var palette
    @Bindable private var viewModel: FlashcardReviewViewModel

    public init(viewModel: FlashcardReviewViewModel) {
        self.viewModel = viewModel
    }

    public var body: some View {
        VStack(spacing: 20) {
            if let card = viewModel.currentReviewCard {
                reviewHeader(for: card)

                Spacer(minLength: 8)

                reviewCardArea(card)

                Spacer(minLength: 8)

                actionBar
            } else {
                emptyHeader
                Spacer()
                VStack(spacing: 12) {
                    Image(systemName: "checkmark.seal.fill")
                        .font(.system(size: 44))
                        .foregroundStyle(palette.accent)
                    Text("今日複習已完成")
                        .font(.title2.bold())
                        .foregroundStyle(palette.primaryText)
                    Text("目前沒有到期的生字卡。繼續閱讀並收錄新詞吧！")
                        .font(.subheadline)
                        .foregroundStyle(palette.subtleText)
                }
                .padding(32)
                .background(palette.elevatedBackground, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .strokeBorder(palette.border, lineWidth: 1)
                )
                Spacer()
            }
        }
        .padding(28)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(palette.cardBackground)
        .onAppear {
            viewModel.refresh()
        }
    }

    private var emptyHeader: some View {
        HStack {
            Text("FSRS 智慧排程 · 待複習 0 張")
                .font(.caption.weight(.medium))
                .foregroundStyle(palette.subtleText)
            Spacer()
            Button {
                viewModel.refresh()
            } label: {
                Label("重新整理", systemImage: "arrow.clockwise")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(palette.accent)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(palette.accentSoft, in: Capsule())
            }
            .buttonStyle(.plain)
        }
    }

    private func reviewHeader(for card: Flashcard) -> some View {
        HStack {
            HStack(spacing: 6) {
                Text("FSRS 智慧排程 · 剩餘待複習")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(palette.subtleText)
                Text("\(viewModel.dueCards.count) 張")
                    .font(.caption.monospacedDigit().weight(.semibold))
                    .foregroundStyle(palette.primaryText)
            }

            Spacer()

            Text("已在閱讀中遇過 \(card.encounterCount) 次")
                .font(.caption.weight(.medium))
                .foregroundStyle(palette.badgeForeground)
                .padding(.horizontal, 12)
                .padding(.vertical, 5)
                .background(palette.badgeBackground, in: Capsule())
        }
    }

    private func reviewCardArea(_ card: Flashcard) -> some View {
        let sortedContexts = (card.contexts ?? []).sorted { $0.capturedAt > $1.capturedAt }

        return ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if !viewModel.isAnswerRevealed {
                    // Front of Flashcard
                    VStack(spacing: 12) {
                        Text(card.word)
                            .font(.system(size: 36, weight: .bold))
                            .foregroundStyle(palette.primaryText)
                            .multilineTextAlignment(.center)

                        if let phonetic = card.kkPhonetic, !phonetic.isEmpty {
                            Text("KK \(phonetic)")
                                .font(.callout.monospaced())
                                .foregroundStyle(palette.subtleText)
                        }

                        Button {
                            Task { await viewModel.playWord(for: card) }
                        } label: {
                            Label("朗讀發音", systemImage: "speaker.wave.2.fill")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(palette.accent)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(palette.accentSoft, in: Capsule())
                        }
                        .buttonStyle(.plain)

                        if let firstContext = sortedContexts.first {
                            Text("「\(firstContext.sentence)」")
                                .font(.callout)
                                .italic()
                                .foregroundStyle(palette.secondaryText)
                                .multilineTextAlignment(.center)
                                .frame(maxWidth: 480)
                                .padding(.top, 8)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 28)
                } else {
                    // Back of Flashcard: Word + Definitions + Stacked Reading Contexts
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text(card.word)
                            .font(.title.bold())
                            .foregroundStyle(palette.primaryText)

                        if let phonetic = card.kkPhonetic, !phonetic.isEmpty {
                            Text("KK \(phonetic)")
                                .font(.caption.monospaced())
                                .foregroundStyle(palette.subtleText)
                        }

                        Spacer()

                        Button {
                            Task { await viewModel.playWord(for: card) }
                        } label: {
                            Label("朗讀", systemImage: "speaker.wave.2.fill")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(palette.accent)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(palette.accentSoft, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(Array(card.definitions.enumerated()), id: \.offset) { _, def in
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                if !def.partOfSpeech.isEmpty {
                                    Text(def.partOfSpeech)
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(palette.accent)
                                        .padding(.horizontal, 7)
                                        .padding(.vertical, 2)
                                        .background(palette.accentSoft, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                                }
                                Text(def.meaning)
                                    .font(.headline.weight(.semibold))
                                    .foregroundStyle(palette.primaryText)
                            }
                        }
                    }

                    if !sortedContexts.isEmpty {
                        Rectangle()
                            .fill(palette.border)
                            .frame(height: 1)

                        VStack(alignment: .leading, spacing: 8) {
                            Text("累積的原始閱讀上下文（\(sortedContexts.count) 筆）")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(palette.subtleText)

                            ForEach(sortedContexts, id: \.id) { context in
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack(spacing: 6) {
                                        Text(context.sourceApp?.isEmpty == false ? context.sourceApp! : "閱讀語境")
                                            .font(.caption2.weight(.semibold))
                                            .foregroundStyle(palette.accent)
                                        Text("· \(context.capturedAt.formatted(date: .abbreviated, time: .shortened))")
                                            .font(.caption2)
                                            .foregroundStyle(palette.subtleText)
                                    }
                                    Text(context.sentence)
                                        .font(.callout)
                                        .foregroundStyle(palette.primaryText)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                                .padding(12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(palette.cardBackground, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                                        .strokeBorder(palette.border, lineWidth: 1)
                                )
                            }
                        }
                    } else if !card.examples.isEmpty {
                        Rectangle()
                            .fill(palette.border)
                            .frame(height: 1)

                        VStack(alignment: .leading, spacing: 6) {
                            Text("精選例句")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(palette.subtleText)
                            ForEach(Array(card.examples.prefix(2).enumerated()), id: \.offset) { _, example in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(example.english)
                                        .font(.callout)
                                        .foregroundStyle(palette.primaryText)
                                    if !example.traditionalChinese.isEmpty {
                                        Text(example.traditionalChinese)
                                            .font(.caption)
                                            .foregroundStyle(palette.subtleText)
                                    }
                                }
                                .padding(10)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(palette.cardBackground, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                                        .strokeBorder(palette.border, lineWidth: 1)
                                )
                            }
                        }
                    }
                }
            }
            .padding(24)
        }
        .frame(maxWidth: 660)
        .background(palette.elevatedBackground, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .strokeBorder(palette.border, lineWidth: 1)
        )
    }

    @ViewBuilder
    private var actionBar: some View {
        if viewModel.isAnswerRevealed {
            ratingButtons
                .frame(maxWidth: 660)
        } else {
            Button {
                viewModel.revealAnswer()
            } label: {
                Text("顯示釋義與累積語境（Space）")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(palette.accentForeground)
                    .frame(maxWidth: 660)
                    .padding(.vertical, 13)
                    .background(palette.accent, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            .buttonStyle(.plain)
            .keyboardShortcut(.space, modifiers: [])
        }
    }

    private var ratingButtons: some View {
        let previews = viewModel.intervalPreviews()
        return HStack(spacing: 10) {
            ratingButton(
                .again,
                title: "Again",
                subtitle: intervalLabel(for: .again, previews: previews),
                foreground: palette.ratingAgainForeground,
                background: palette.ratingAgainBackground,
                border: palette.ratingAgainBorder
            )
            ratingButton(
                .hard,
                title: "Hard",
                subtitle: intervalLabel(for: .hard, previews: previews),
                foreground: palette.ratingHardForeground,
                background: palette.ratingHardBackground,
                border: palette.ratingHardBorder
            )
            ratingButton(
                .good,
                title: "Good",
                subtitle: intervalLabel(for: .good, previews: previews),
                foreground: palette.ratingGoodForeground,
                background: palette.ratingGoodBackground,
                border: palette.ratingGoodBorder
            )
            ratingButton(
                .easy,
                title: "Easy",
                subtitle: intervalLabel(for: .easy, previews: previews),
                foreground: palette.accent,
                background: palette.accentSoft,
                border: palette.accent.opacity(0.35)
            )
        }
    }

    private func ratingButton(
        _ rating: FSRSRating,
        title: String,
        subtitle: String,
        foreground: Color,
        background: Color,
        border: Color
    ) -> some View {
        Button {
            viewModel.rateCurrentCard(rating)
        } label: {
            VStack(spacing: 3) {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                Text(subtitle)
                    .font(.caption2.monospaced())
                    .opacity(0.85)
            }
            .foregroundStyle(foreground)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 11)
            .background(background, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(border, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
    }

    private func intervalLabel(for rating: FSRSRating, previews: [FSRSRating: FSRSScheduleResult]) -> String {
        guard let result = previews[rating] else { return "" }
        return FlashcardReviewViewModel.formattedInterval(days: result.scheduledDays)
    }
}
