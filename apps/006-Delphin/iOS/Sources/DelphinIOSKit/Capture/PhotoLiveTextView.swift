import SwiftUI
#if os(iOS)
import PhotosUI
import UIKit
import VisionKit
#endif

/// Photo & Screenshot Live Text OCR view.
/// Integrates native iOS VisionKit `ImageAnalysisInteraction` alongside local Apple Vision
/// word-tap tokens so users can import photos/screenshots and tap any English word to look up.
public struct PhotoLiveTextView: View {
    @Bindable private var coordinator: PhotoOCRCoordinator
    private let onWordCapture: (DelphinCaptureRequest) -> Void

    @State private var selectedImageData: Data?
    #if os(iOS)
    @State private var selectedPhotoItem: PhotosPickerItem?
    #endif

    public init(
        coordinator: PhotoOCRCoordinator,
        onWordCapture: @escaping (DelphinCaptureRequest) -> Void
    ) {
        self.coordinator = coordinator
        self.onWordCapture = onWordCapture
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                headerControls

                if let error = coordinator.errorMessage {
                    Label(error, systemImage: "exclamationmark.triangle.fill")
                        .font(.footnote)
                        .foregroundStyle(.red)
                }

                if let imageData = selectedImageData {
                    imagePreview(data: imageData)
                } else {
                    emptyState
                }

                if coordinator.isAnalyzing {
                    HStack(spacing: 8) {
                        ProgressView()
                        Text("本地端辨識英文文字中…")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 12)
                }

                if !coordinator.tokens.isEmpty {
                    tappableWordsSection
                }
            }
            .padding()
        }
    }

    private var headerControls: some View {
        HStack {
            #if os(iOS)
            PhotosPicker(
                selection: $selectedPhotoItem,
                matching: .images,
                photoLibrary: .shared()
            ) {
                Label("選擇照片或截圖", systemImage: "photo.on.rectangle.angled")
                    .font(.subheadline.weight(.semibold))
            }
            .buttonStyle(.borderedProminent)
            .onChange(of: selectedPhotoItem) { _, newItem in
                guard let newItem else { return }
                Task {
                    if let data = try? await newItem.loadTransferable(type: Data.self) {
                        selectedImageData = data
                        await coordinator.analyze(imageData: data)
                    }
                }
            }
            #else
            Label("照片 Live Text OCR（iOS 原生）", systemImage: "text.viewfinder")
                .font(.subheadline.weight(.semibold))
            #endif

            Spacer()

            if selectedImageData != nil {
                Button("清除") {
                    selectedImageData = nil
                    #if os(iOS)
                    selectedPhotoItem = nil
                    #endif
                    coordinator.reset()
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
        }
    }

    @ViewBuilder
    private func imagePreview(data: Data) -> some View {
        #if os(iOS)
        if let uiImage = UIImage(data: data) {
            LiveTextImageView(
                image: uiImage,
                onLiveTextSelection: { selectedText, transcript in
                    if let request = coordinator.captureLiveTextSelection(
                        selectedText,
                        fullTranscript: transcript
                    ) {
                        onWordCapture(request)
                    }
                }
            )
            .frame(minHeight: 240, maxHeight: 360)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .overlay(
                RoundedRectangle(cornerRadius: 12)
                    .stroke(.quaternary, lineWidth: 1)
            )
        }
        #else
        RoundedRectangle(cornerRadius: 12)
            .fill(.quaternary.opacity(0.3))
            .frame(height: 180)
            .overlay {
                Label("已載入圖片（\(data.count) bytes）", systemImage: "photo")
                    .foregroundStyle(.secondary)
            }
        #endif
    }

    private var tappableWordsSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("點選辨識出的英文單字即查", systemImage: "hand.tap")
                .font(.headline)

            LazyVGrid(
                columns: [GridItem(.adaptive(minimum: 88), spacing: 8)],
                alignment: .leading,
                spacing: 8
            ) {
                ForEach(coordinator.tokens) { token in
                    Button(token.word) {
                        let request = coordinator.selectToken(token)
                        onWordCapture(request)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.quaternary.opacity(0.25), in: RoundedRectangle(cornerRadius: 12))
    }

    private var emptyState: some View {
        VStack(spacing: 10) {
            Image(systemName: "text.viewfinder")
                .font(.system(size: 40))
                .foregroundStyle(.secondary)
            Text("匯入照片或截圖以 Live Text 辨識查詞")
                .font(.headline)
            Text("所有 OCR 辨識皆於本地端完成，不將圖片上傳雲端。")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 44)
    }
}

#if os(iOS)
/// UIKit bridge embedding `UIImageView` with native VisionKit `ImageAnalysisInteraction` (Live Text).
struct LiveTextImageView: UIViewRepresentable {
    let image: UIImage
    let onLiveTextSelection: (String, String?) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onLiveTextSelection: onLiveTextSelection)
    }

    func makeUIView(context: Context) -> UIImageView {
        let imageView = UIImageView(image: image)
        imageView.contentMode = .scaleAspectFit
        imageView.isUserInteractionEnabled = true

        if ImageAnalyzer.isSupported {
            let interaction = ImageAnalysisInteraction()
            interaction.preferredInteractionTypes = .textSelection
            interaction.delegate = context.coordinator
            imageView.addInteraction(interaction)
            context.coordinator.interaction = interaction
            context.coordinator.analyze(image: image)
        }
        return imageView
    }

    func updateUIView(_ uiView: UIImageView, context: Context) {
        if uiView.image !== image {
            uiView.image = image
            context.coordinator.analyze(image: image)
        }
    }

    @MainActor
    final class Coordinator: NSObject, ImageAnalysisInteractionDelegate {
        let onLiveTextSelection: (String, String?) -> Void
        weak var interaction: ImageAnalysisInteraction?
        private let analyzer = ImageAnalyzer()
        private var analysisTask: Task<Void, Never>?

        init(onLiveTextSelection: @escaping (String, String?) -> Void) {
            self.onLiveTextSelection = onLiveTextSelection
        }

        func analyze(image: UIImage) {
            analysisTask?.cancel()
            guard ImageAnalyzer.isSupported, let interaction else { return }
            analysisTask = Task {
                let config = ImageAnalyzer.Configuration([.text])
                if let analysis = try? await analyzer.analyze(image, configuration: config),
                   !Task.isCancelled {
                    interaction.analysis = analysis
                }
            }
        }

        func textSelectionDidChange(_ interaction: ImageAnalysisInteraction) {
            let selected = interaction.selectedText.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !selected.isEmpty else { return }
            onLiveTextSelection(selected, interaction.analysis?.transcript)
        }
    }
}
#endif
