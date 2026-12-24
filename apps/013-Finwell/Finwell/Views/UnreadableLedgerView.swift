import SwiftUI

/// 帳本讀不出來時取代整個 App 的說明畫面，刻意不提供任何記帳入口。
struct UnreadableLedgerView: View {
    let reason: String

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Image(systemName: "exclamationmark.triangle")
                    .font(.system(size: 44, weight: .light))
                    .foregroundStyle(Theme.expense)
                    .accessibilityHidden(true)
                Text("帳本讀不出來")
                    .font(.title2.weight(.semibold))
                Text(reason)
                Text("原始檔案已保留，沒有被改動。為了避免新的紀錄遺失，目前無法記帳。")
                    .foregroundStyle(.secondary)
            }
            .multilineTextAlignment(.center)
            .padding(32)
            .containerRelativeFrame(.vertical)
        }
        .background(Theme.background)
    }
}
