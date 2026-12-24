import SwiftUI
import DelphinCore

/// Responsive mobile FSRS flashcard review tab for iOS 18+.
/// Supports tap-to-flip, swipe gestures (left = Again, right = Good), 4-grade FSRS rating bar,
/// accumulated original contexts, encounter counts, pronunciation playback, and daily progress stats.
public struct IOSReviewView: View {
    @Bindable private var viewModel: IOSReviewViewModel
    @State private var dragOffset: CGSize = .zero

    public init(viewModel: IOSReviewViewModel) {
        self.viewModel = viewModel
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    statsHeader

                    if let error = viewModel.errorMessage {
                        Label(error, systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundStyle(.red)
                    }

                    if let card = viewModel.currentCard {
                        flashcardView(card)
                            .offset(x: dragOffset.width, y: 0)
                            .rotationEffect(.degrees(Double(dragOffset.width / 25)))
                            .gesture(swipeGesture)
                            .animation(.spring(response: 0.3, dampingFraction: 0.8), value: dragOffset)

                        if viewModel.isFlipped {
                            ratingButtonsBar
                        } else {
                            Button {
                                withAnimation(.easeInOut(duration: 0.2)) {
                                    viewModel.flipCard()
                                }
                            } label: {
                                Text("點擊翻面檢視釋義與語境")
                                    .font(.headline)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 12)
                            }
                            .buttonStyle(.borderedProminent)
                        }
                    } else {
                        allCaughtUpView
                    }
                }
                .padding()
            }
            .navigationTitle("複習")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.large)
            #endif
            .onAppear {
                viewModel.loadQueue()
            }
        }
    }

    private var statsHeader: some View {
        HStack(spacing: 12) {
            statTile(title: "待複習", value: "\(viewModel.stats.dueCount)", tint: .blue)
            statTile(title: "今日完成", value: "\(viewModel.stats.reviewedTodayCount)", tint: .green)
            statTile(title: "記憶保留率", value: viewModel.retentionPercentageText, tint: .purple)
        }
    }

    private func statTile(title: String, value: String, tint: Color) -> some View {
        VStack(spacing: 4) {
            Text(value)
                .font(.title2.bold())
                .foregroundStyle(tint)
            Text(title)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 10)
        .background(.quaternary.opacity(0.4), in: RoundedRectangle(cornerRadius: 12))
    }

    private func flashcardView(_ card: Flashcard) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("遇見 \(card.encounterCount) 次")
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(.tint.opacity(0.12), in: Capsule())

                Spacer()

                Button {
                    Task { await viewModel.playCurrentCardWord() }
                } label: {
                    Image(systemName: viewModel.isPlayingCurrentWord ? "speaker.wave.3.fill" : "speaker.wave.2")
                        .font(.title3)
                        .padding(8)
                        .background(.tint.opacity(0.12), in: Circle())
                }
                .accessibilityLabel("播放單字發音")
            }

            VStack(alignment: .leading, spacing: 6) {
                Text(card.word)
                    .font(.largeTitle.bold())
                if let phonetic = card.kkPhonetic, !phonetic.isEmpty {
                    Text(phonetic)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }

            if viewModel.isFlipped {
                Divider()

                VStack(alignment: .leading, spacing: 8) {
                    ForEach(Array(card.definitions.enumerated()), id: \.offset) { _, def in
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

                if !viewModel.currentContexts.isEmpty {
                    Divider()
                    VStack(alignment: .leading, spacing: 8) {
                        Text("原始語境（\(viewModel.currentContexts.count)）")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.secondary)

                        ForEach(viewModel.currentContexts, id: \.id) { context in
                            HStack(alignment: .top, spacing: 8) {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(context.sentence)
                                        .font(.subheadline)
                                    if let app = context.sourceApp, !app.isEmpty {
                                        Text(app)
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                }
                                Spacer()
                                Button {
                                    Task { await viewModel.playContextSentence(context) }
                                } label: {
                                    Image(systemName: viewModel.isPlayingContext(context) ? "speaker.wave.3.fill" : "speaker.wave.2")
                                        .font(.caption)
                                        .padding(6)
                                }
                                .accessibilityLabel("播放語境例句")
                            }
                            .padding(10)
                            .background(.quaternary.opacity(0.35), in: RoundedRectangle(cornerRadius: 8))
                        }
                    }
                }
            } else {
                Text("點擊卡片或下方按鈕翻面")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 24)
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.background, in: RoundedRectangle(cornerRadius: 20))
        .overlay(
            RoundedRectangle(cornerRadius: 20)
                .stroke(.quaternary, lineWidth: 1)
        )
        .contentShape(Rectangle())
        .onTapGesture {
            withAnimation(.easeInOut(duration: 0.2)) {
                viewModel.flipCard()
            }
        }
    }

    private var ratingButtonsBar: some View {
        HStack(spacing: 8) {
            ratingButton(rating: .again, title: "重來", tint: .red)
            ratingButton(rating: .hard, title: "困難", tint: .orange)
            ratingButton(rating: .good, title: "記得", tint: .blue)
            ratingButton(rating: .easy, title: "簡單", tint: .green)
        }
    }

    private func ratingButton(rating: FSRSRating, title: String, tint: Color) -> some View {
        Button {
            viewModel.rateCurrentCard(rating)
        } label: {
            VStack(spacing: 2) {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                Text(viewModel.formattedInterval(for: rating))
                    .font(.caption2)
                    .opacity(0.85)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 10)
            .background(tint.opacity(0.15), in: RoundedRectangle(cornerRadius: 12))
            .foregroundStyle(tint)
        }
        .buttonStyle(.plain)
    }

    private var swipeGesture: some Gesture {
        DragGesture(minimumDistance: 20)
            .onChanged { value in
                guard viewModel.isFlipped else { return }
                dragOffset = value.translation
            }
            .onEnded { value in
                guard viewModel.isFlipped else {
                    dragOffset = .zero
                    return
                }
                let threshold: CGFloat = 110
                if value.translation.width <= -threshold {
                    viewModel.rateCurrentCard(.again)
                } else if value.translation.width >= threshold {
                    viewModel.rateCurrentCard(.good)
                }
                dragOffset = .zero
            }
    }

    private var allCaughtUpView: some View {
        VStack(spacing: 12) {
            Image(systemName: "checkmark.seal.fill")
                .font(.system(size: 48))
                .foregroundStyle(.green)
            Text("今日待複習已完成")
                .font(.title3.bold())
            Text("目前共有 \(viewModel.stats.totalCount) 張生字卡，已精通 \(viewModel.stats.masteredCount) 張。")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 48)
    }
}
