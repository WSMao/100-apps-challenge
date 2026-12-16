import SwiftUI
import DelphinCore

/// Main Window tab for interactive FSRS flashcard review sessions with flip & 4-level rating.
public struct FSRSReviewView: View {
    @Bindable private var viewModel: FlashcardReviewViewModel

    public init(viewModel: FlashcardReviewViewModel) {
        self.viewModel = viewModel
    }

    public var body: some View {
        VStack(spacing: 20) {
            statsBar

            Divider()

            if let card = viewModel.currentReviewCard {
                reviewCardArea(card)
            } else {
                Spacer()
                ContentUnavailableView(
                    "今日複習已完成",
                    systemImage: "checkmark.seal.fill",
                    description: Text("目前沒有到期的生字卡。繼續閱讀並收錄新詞吧！")
                )
                Spacer()
            }
        }
        .padding(24)
        .onAppear {
            viewModel.refresh()
        }
    }

    private var statsBar: some View {
        HStack(spacing: 16) {
            statBadge(title: "待複習", value: "\(viewModel.stats.dueCount)", systemImage: "clock.badge.exclamationmark")
            statBadge(title: "今日已複習", value: "\(viewModel.stats.reviewedTodayCount)", systemImage: "checkmark.circle")
            statBadge(title: "已精通", value: "\(viewModel.stats.masteredCount)", systemImage: "star.fill")
            statBadge(
                title: "記憶保留率",
                value: "\(Int((viewModel.stats.retentionRate * 100).rounded()))%",
                systemImage: "chart.line.uptrend.xyaxis"
            )
            Spacer()
            Button {
                viewModel.refresh()
            } label: {
                Label("重新整理", systemImage: "arrow.clockwise")
            }
        }
    }

    private func statBadge(title: String, value: String, systemImage: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: systemImage)
                .foregroundStyle(Color.accentColor)
            VStack(alignment: .leading, spacing: 1) {
                Text(title)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Text(value)
                    .font(.headline.monospacedDigit())
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Color.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
    }

    private func reviewCardArea(_ card: Flashcard) -> some View {
        VStack(spacing: 20) {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text(card.word)
                        .font(.system(size: 32, weight: .bold))
                    Spacer()
                    Button {
                        Task { await viewModel.playWord(for: card) }
                    } label: {
                        Image(systemName: "speaker.wave.2.fill")
                            .font(.title3)
                    }
                    .buttonStyle(.borderless)
                }

                if let phonetic = card.kkPhonetic, !phonetic.isEmpty {
                    Text("KK \(phonetic)")
                        .font(.title3.monospaced())
                        .foregroundStyle(.secondary)
                }

                if let firstContext = (card.contexts ?? []).sorted(by: { $0.capturedAt > $1.capturedAt }).first {
                    Text("語境：「\(firstContext.sentence)」")
                        .font(.callout)
                        .foregroundStyle(.secondary)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.secondary.opacity(0.07), in: RoundedRectangle(cornerRadius: 8))
                }

                if viewModel.isAnswerRevealed {
                    Divider()

                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(Array(card.definitions.enumerated()), id: \.offset) { _, def in
                            HStack(alignment: .firstTextBaseline, spacing: 6) {
                                if !def.partOfSpeech.isEmpty {
                                    Text(def.partOfSpeech)
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(.secondary)
                                }
                                Text(def.meaning)
                                    .font(.title3)
                            }
                        }

                        if !card.examples.isEmpty {
                            VStack(alignment: .leading, spacing: 6) {
                                ForEach(Array(card.examples.prefix(2).enumerated()), id: \.offset) { _, example in
                                    Text(example.english)
                                        .font(.callout)
                                    if !example.traditionalChinese.isEmpty {
                                        Text(example.traditionalChinese)
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                    }
                                }
                            }
                            .padding(.top, 4)
                        }
                    }
                }
            }
            .padding(24)
            .frame(maxWidth: 640, alignment: .leading)
            .background(.background, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .strokeBorder(Color.primary.opacity(0.1), lineWidth: 1)
            )
            .shadow(color: .black.opacity(0.06), radius: 10, x: 0, y: 4)

            if viewModel.isAnswerRevealed {
                ratingButtons
            } else {
                Button("顯示答案") {
                    viewModel.revealAnswer()
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .keyboardShortcut(.space, modifiers: [])
            }

            Spacer()
        }
    }

    private var ratingButtons: some View {
        let previews = viewModel.intervalPreviews()
        return HStack(spacing: 12) {
            ratingButton(.again, title: "Again", subtitle: intervalLabel(for: .again, previews: previews), tint: .red)
            ratingButton(.hard, title: "Hard", subtitle: intervalLabel(for: .hard, previews: previews), tint: .orange)
            ratingButton(.good, title: "Good", subtitle: intervalLabel(for: .good, previews: previews), tint: .blue)
            ratingButton(.easy, title: "Easy", subtitle: intervalLabel(for: .easy, previews: previews), tint: .green)
        }
    }

    private func ratingButton(_ rating: FSRSRating, title: String, subtitle: String, tint: Color) -> some View {
        Button {
            viewModel.rateCurrentCard(rating)
        } label: {
            VStack(spacing: 2) {
                Text(title)
                    .font(.headline)
                Text(subtitle)
                    .font(.caption2)
                    .opacity(0.85)
            }
            .frame(minWidth: 92)
            .padding(.vertical, 6)
        }
        .buttonStyle(.borderedProminent)
        .tint(tint)
    }

    private func intervalLabel(for rating: FSRSRating, previews: [FSRSRating: FSRSScheduleResult]) -> String {
        guard let result = previews[rating] else { return "" }
        return FlashcardReviewViewModel.formattedInterval(days: result.scheduledDays)
    }
}
