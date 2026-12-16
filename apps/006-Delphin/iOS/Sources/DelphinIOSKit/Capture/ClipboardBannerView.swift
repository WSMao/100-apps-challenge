import SwiftUI

/// Non-intrusive one-tap lookup banner shown at the top of `DelphinIOSRootView`
/// when an English word or short phrase is detected in the system clipboard.
public struct ClipboardBannerView: View {
    let candidate: DelphinCaptureRequest
    let onLookup: () -> Void
    let onDismiss: () -> Void

    public init(
        candidate: DelphinCaptureRequest,
        onLookup: @escaping () -> Void,
        onDismiss: @escaping () -> Void
    ) {
        self.candidate = candidate
        self.onLookup = onLookup
        self.onDismiss = onDismiss
    }

    public var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "doc.on.clipboard")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.tint)

            VStack(alignment: .leading, spacing: 2) {
                Text("偵測到剪貼簿英文")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                Text(candidate.text)
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1)
            }

            Spacer()

            Button("一鍵查詢") {
                onLookup()
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.small)

            Button {
                onDismiss()
            } label: {
                Image(systemName: "xmark")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .padding(6)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("忽略剪貼簿提示")
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(.regularMaterial)
        .overlay(alignment: .bottom) {
            Divider()
        }
    }
}
