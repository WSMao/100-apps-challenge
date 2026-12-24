import SwiftUI
import DelphinCore

/// Main Window tab showing recent lookup queries with one-click re-lookup.
public struct LookupHistoryView: View {
    @Environment(\.delphinPalette) private var palette
    @Bindable private var viewModel: LookupPopupViewModel
    private let onSelectRecord: (LookupHistoryRecord) -> Void

    public init(
        viewModel: LookupPopupViewModel,
        onSelectRecord: @escaping (LookupHistoryRecord) -> Void
    ) {
        self.viewModel = viewModel
        self.onSelectRecord = onSelectRecord
    }

    public var body: some View {
        VStack(spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("最近查詢紀錄")
                        .font(.title3.bold())
                        .foregroundStyle(palette.primaryText)
                    Text("共 \(viewModel.lookupHistory.count) 筆紀錄，點擊「重查」立即開啟浮動彈卡")
                        .font(.caption)
                        .foregroundStyle(palette.subtleText)
                }
                Spacer()
                if !viewModel.lookupHistory.isEmpty {
                    Button {
                        viewModel.clearHistory()
                    } label: {
                        Text("清除紀錄")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.ratingAgainForeground)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(palette.ratingAgainBackground, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(20)

            Rectangle()
                .fill(palette.border)
                .frame(height: 1)

            if viewModel.lookupHistory.isEmpty {
                Spacer()
                VStack(spacing: 8) {
                    Image(systemName: "clock.arrow.circlepath")
                        .font(.largeTitle)
                        .foregroundStyle(palette.subtleText)
                    Text("尚無查詢紀錄")
                        .font(.headline)
                        .foregroundStyle(palette.primaryText)
                    Text("透過 Menu Bar 或全域取詞查詢單字後，紀錄會顯示於此。")
                        .font(.caption)
                        .foregroundStyle(palette.subtleText)
                }
                Spacer()
            } else {
                ScrollView {
                    LazyVStack(spacing: 10) {
                        ForEach(viewModel.lookupHistory) { record in
                            HStack(spacing: 12) {
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack(spacing: 8) {
                                        Text(record.resolvedWord ?? record.query)
                                            .font(.subheadline.bold())
                                            .foregroundStyle(palette.primaryText)
                                        if let source = record.source {
                                            Text(source.rawValue.uppercased())
                                                .font(.caption2.weight(.semibold))
                                                .foregroundStyle(palette.badgeForeground)
                                                .padding(.horizontal, 7)
                                                .padding(.vertical, 2)
                                                .background(palette.badgeBackground, in: Capsule())
                                        } else {
                                            Text("未命中")
                                                .font(.caption2.weight(.semibold))
                                                .foregroundStyle(palette.ratingHardForeground)
                                                .padding(.horizontal, 7)
                                                .padding(.vertical, 2)
                                                .background(palette.ratingHardBackground, in: Capsule())
                                        }
                                    }
                                    if let sentence = record.contextSentence, !sentence.isEmpty {
                                        Text(sentence)
                                            .font(.caption)
                                            .foregroundStyle(palette.subtleText)
                                            .lineLimit(1)
                                    }
                                }

                                Spacer()

                                Text(record.lookedUpAt.formatted(date: .omitted, time: .shortened))
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(palette.subtleText)

                                Button {
                                    onSelectRecord(record)
                                } label: {
                                    Text("重查")
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(palette.accent)
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 5)
                                        .background(palette.accentSoft, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(14)
                            .background(palette.elevatedBackground, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .strokeBorder(palette.border, lineWidth: 1)
                            )
                        }
                    }
                    .padding(20)
                }
            }
        }
        .background(palette.cardBackground)
    }
}
