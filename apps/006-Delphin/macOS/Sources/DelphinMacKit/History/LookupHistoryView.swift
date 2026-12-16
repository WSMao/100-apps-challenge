import SwiftUI
import DelphinCore

/// Main Window tab showing recent lookup queries with one-click re-lookup.
public struct LookupHistoryView: View {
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
                Text("最近查詢紀錄 (\(viewModel.lookupHistory.count))")
                    .font(.headline)
                Spacer()
                if !viewModel.lookupHistory.isEmpty {
                    Button("清除紀錄", role: .destructive) {
                        viewModel.clearHistory()
                    }
                }
            }
            .padding()

            Divider()

            if viewModel.lookupHistory.isEmpty {
                ContentUnavailableView(
                    "尚無查詢紀錄",
                    systemImage: "clock.arrow.circlepath",
                    description: Text("透過 Menu Bar 或全域取詞查詢單字後，紀錄會顯示於此。")
                )
            } else {
                List(viewModel.lookupHistory) { record in
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 6) {
                                Text(record.resolvedWord ?? record.query)
                                    .font(.headline)
                                if let source = record.source {
                                    Text(source.rawValue.uppercased())
                                        .font(.caption2.weight(.semibold))
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 1)
                                        .background(Color.secondary.opacity(0.14), in: Capsule())
                                } else {
                                    Text("未命中")
                                        .font(.caption2)
                                        .foregroundStyle(.orange)
                                }
                            }
                            if let sentence = record.contextSentence, !sentence.isEmpty {
                                Text(sentence)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                            }
                        }

                        Spacer()

                        Text(record.lookedUpAt.formatted(date: .omitted, time: .shortened))
                            .font(.caption)
                            .foregroundStyle(.secondary)

                        Button("重查") {
                            onSelectRecord(record)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }
}
