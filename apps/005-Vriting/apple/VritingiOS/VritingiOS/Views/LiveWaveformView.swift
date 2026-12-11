import SwiftUI

struct LiveWaveformView: View {
    let samples: [Float]
    var tint: Color = .accentColor

    var body: some View {
        HStack(alignment: .center, spacing: 4) {
            ForEach(Array(samples.enumerated()), id: \.offset) { _, sample in
                Capsule(style: .continuous)
                    .fill(tint)
                    .frame(width: 5, height: max(8, CGFloat(sample) * 54))
                    .animation(.easeOut(duration: 0.08), value: sample)
            }
        }
        .frame(height: 60)
        .accessibilityLabel("Live audio waveform")
    }
}
