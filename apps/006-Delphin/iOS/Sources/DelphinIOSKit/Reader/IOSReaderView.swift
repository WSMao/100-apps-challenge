import PDFKit
import SwiftUI
import UniformTypeIdentifiers
#if os(iOS)
import UIKit
import WebKit
#endif

/// Reader mode selector for Phase 1B iOS built-in reading & capture tools.
/// Note: EPUB reader is explicitly out of scope (TBD).
public enum IOSReaderMode: String, CaseIterable, Identifiable, Sendable {
    case pdf = "PDF"
    case web = "網頁文章"
    case photoOCR = "照片 OCR"

    public var id: String { rawValue }
}

/// Built-in iOS Reader tab hosting PDF (`PDFKit`), Web Article (`WKWebView`),
/// and Photo Live Text OCR (`VisionKit` / `Vision`) with tap-to-lookup sheet and one-tap flashcard save.
public struct IOSReaderView: View {
    @Bindable private var pdfViewModel: PDFReaderViewModel
    @Bindable private var webViewModel: WebReaderViewModel
    @Bindable private var photoOCRCoordinator: PhotoOCRCoordinator
    private let lookupViewModel: IOSLookupViewModel
    private let onFlashcardSaved: (() -> Void)?

    @State private var mode: IOSReaderMode = .pdf
    @State private var activeCaptureRequest: DelphinCaptureRequest?
    @State private var isShowingPDFImporter: Bool = false

    public init(
        pdfViewModel: PDFReaderViewModel,
        webViewModel: WebReaderViewModel,
        photoOCRCoordinator: PhotoOCRCoordinator,
        lookupViewModel: IOSLookupViewModel,
        onFlashcardSaved: (() -> Void)? = nil
    ) {
        self.pdfViewModel = pdfViewModel
        self.webViewModel = webViewModel
        self.photoOCRCoordinator = photoOCRCoordinator
        self.lookupViewModel = lookupViewModel
        self.onFlashcardSaved = onFlashcardSaved
    }

    public var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("閱讀模式", selection: $mode) {
                    ForEach(IOSReaderMode.allCases) { readerMode in
                        Text(readerMode.rawValue).tag(readerMode)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)
                .padding(.vertical, 8)

                Divider()

                switch mode {
                case .pdf:
                    pdfReaderBody
                case .web:
                    webReaderBody
                case .photoOCR:
                    PhotoLiveTextView(coordinator: photoOCRCoordinator) { request in
                        activeCaptureRequest = request
                    }
                }
            }
            .navigationTitle("閱讀")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .fileImporter(
                isPresented: $isShowingPDFImporter,
                allowedContentTypes: [.pdf]
            ) { result in
                if case .success(let url) = result {
                    pdfViewModel.load(url: url)
                }
            }
            .sheet(item: $activeCaptureRequest) { request in
                ShareLookupSheetView(
                    viewModel: lookupViewModel,
                    request: request,
                    onFlashcardSaved: onFlashcardSaved,
                    onDismiss: { activeCaptureRequest = nil }
                )
                .presentationDetents([.medium, .large])
            }
        }
    }

    // MARK: - PDF Reader

    private var pdfReaderBody: some View {
        VStack(spacing: 0) {
            HStack {
                Button {
                    isShowingPDFImporter = true
                } label: {
                    Label("匯入 PDF", systemImage: "doc.badge.plus")
                        .font(.subheadline.weight(.semibold))
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)

                if let title = pdfViewModel.documentTitle {
                    Text(title)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }

                Spacer()

                if pdfViewModel.isLoaded {
                    Button("關閉") {
                        pdfViewModel.closeDocument()
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
            }
            .padding(.horizontal)
            .padding(.vertical, 8)

            if let error = pdfViewModel.errorMessage {
                Label(error, systemImage: "exclamationmark.triangle.fill")
                    .font(.footnote)
                    .foregroundStyle(.red)
                    .padding(.horizontal)
            }

            if let document = pdfViewModel.document {
                #if os(iOS)
                PDFDocumentViewRepresentable(document: document) { word, pageText in
                    if let request = pdfViewModel.extractCapture(word: word, pageText: pageText) {
                        activeCaptureRequest = request
                    }
                }
                #else
                Text("已載入 PDF（\(document.pageCount) 頁）")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                #endif
            } else {
                VStack(spacing: 10) {
                    Image(systemName: "doc.richtext")
                        .font(.system(size: 40))
                        .foregroundStyle(.secondary)
                    Text("匯入 PDF 開始點詞即查")
                        .font(.headline)
                    Text("在 PDF 頁面直接點擊英文單字，即可彈出釋義卡片並擷取原句加入生字卡。")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }

    // MARK: - Web Article Reader

    private var webReaderBody: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                TextField("輸入英文文章網址（例如 https://…）", text: $webViewModel.urlString)
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    .keyboardType(.URL)
                    #endif
                    .autocorrectionDisabled(true)
                    .submitLabel(.go)
                    .onSubmit {
                        webViewModel.loadURL()
                    }
                    .textFieldStyle(.roundedBorder)

                Button("前往") {
                    webViewModel.loadURL()
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }
            .padding(.horizontal)
            .padding(.vertical, 8)

            if let error = webViewModel.errorMessage {
                Label(error, systemImage: "exclamationmark.triangle.fill")
                    .font(.footnote)
                    .foregroundStyle(.red)
                    .padding(.horizontal)
                    .padding(.bottom, 6)
            }

            if let url = webViewModel.currentURL {
                #if os(iOS)
                WebArticleViewRepresentable(
                    url: url,
                    viewModel: webViewModel,
                    onWordCapture: { request in
                        activeCaptureRequest = request
                    }
                )
                #else
                Text("Web Article: \(url.absoluteString)")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                #endif
            } else {
                VStack(spacing: 10) {
                    Image(systemName: "safari")
                        .font(.system(size: 40))
                        .foregroundStyle(.secondary)
                    Text("輸入網址閱讀英文文章")
                        .font(.headline)
                    Text("點擊網頁中的英文單字即可即時查詞、播放發音並帶入上下文收錄生字卡。")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }
}

extension DelphinCaptureRequest: Identifiable {
    public var id: String {
        "\(text)|\(contextSentence ?? "")|\(sourceApp ?? "")|\(sourceURL ?? "")"
    }
}

#if os(iOS)
/// Native `PDFKit.PDFView` wrapper supporting tap-to-lookup word & surrounding sentence extraction.
struct PDFDocumentViewRepresentable: UIViewRepresentable {
    let document: PDFDocument
    let onWordTapped: (String, String?) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onWordTapped: onWordTapped)
    }

    func makeUIView(context: Context) -> PDFView {
        let pdfView = PDFView()
        pdfView.autoScales = true
        pdfView.displayMode = .singlePageContinuous
        pdfView.displayDirection = .vertical
        pdfView.document = document

        let tap = UITapGestureRecognizer(
            target: context.coordinator,
            action: #selector(Coordinator.handleTap(_:))
        )
        tap.cancelsTouchesInView = false
        pdfView.addGestureRecognizer(tap)
        context.coordinator.pdfView = pdfView
        return pdfView
    }

    func updateUIView(_ uiView: PDFView, context: Context) {
        if uiView.document !== document {
            uiView.document = document
        }
    }

    @MainActor
    final class Coordinator: NSObject {
        let onWordTapped: (String, String?) -> Void
        weak var pdfView: PDFView?

        init(onWordTapped: @escaping (String, String?) -> Void) {
            self.onWordTapped = onWordTapped
        }

        @objc func handleTap(_ gesture: UITapGestureRecognizer) {
            guard let pdfView else { return }
            let location = gesture.location(in: pdfView)
            guard let page = pdfView.page(for: location, nearest: true) else { return }
            let pagePoint = pdfView.convert(location, to: page)
            guard let wordSelection = page.selectionForWord(at: pagePoint),
                  let word = wordSelection.string?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !word.isEmpty else {
                return
            }
            onWordTapped(word, page.string)
        }
    }
}

/// Native `WKWebView` wrapper injecting the word-tap JavaScript bridge for instant lookup.
struct WebArticleViewRepresentable: UIViewRepresentable {
    let url: URL
    let viewModel: WebReaderViewModel
    let onWordCapture: (DelphinCaptureRequest) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(viewModel: viewModel, onWordCapture: onWordCapture)
    }

    func makeUIView(context: Context) -> WKWebView {
        let contentController = WKUserContentController()
        contentController.add(
            context.coordinator,
            name: WebReaderViewModel.scriptMessageHandlerName
        )
        let script = WKUserScript(
            source: WebReaderViewModel.wordTapBridgeJavaScript,
            injectionTime: .atDocumentEnd,
            forMainFrameOnly: false
        )
        contentController.addUserScript(script)

        let config = WKWebViewConfiguration()
        config.userContentController = contentController

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.load(URLRequest(url: url))
        context.coordinator.lastLoadedURL = url
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        if context.coordinator.lastLoadedURL != url {
            context.coordinator.lastLoadedURL = url
            uiView.load(URLRequest(url: url))
        }
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        let viewModel: WebReaderViewModel
        let onWordCapture: (DelphinCaptureRequest) -> Void
        var lastLoadedURL: URL?

        init(
            viewModel: WebReaderViewModel,
            onWordCapture: @escaping (DelphinCaptureRequest) -> Void
        ) {
            self.viewModel = viewModel
            self.onWordCapture = onWordCapture
        }

        func userContentController(
            _ userContentController: WKUserContentController,
            didReceive message: WKScriptMessage
        ) {
            guard message.name == WebReaderViewModel.scriptMessageHandlerName else { return }
            if let request = viewModel.handleWebMessage(message.body) {
                onWordCapture(request)
            }
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            viewModel.isLoading = true
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            viewModel.isLoading = false
            viewModel.pageTitle = webView.title
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            viewModel.isLoading = false
        }
    }
}
#endif
