import Foundation
import Observation
import PDFKit

/// ViewModel driving the built-in native `PDFKit` reader on iOS 18+.
/// Supports loading PDF files/data and extracting tapped English words with their
/// surrounding sentence context for instant lookup and flashcard capture.
@MainActor
@Observable
public final class PDFReaderViewModel {
    public static let sourceAppName = "PDF Reader"

    public private(set) var document: PDFDocument?
    public private(set) var documentTitle: String?
    public private(set) var sourceURL: String?
    public var currentPageIndex: Int = 0
    public private(set) var errorMessage: String?
    public private(set) var lastCaptureRequest: DelphinCaptureRequest?

    public init() {}

    public var isLoaded: Bool {
        document != nil
    }

    public var pageCount: Int {
        document?.pageCount ?? 0
    }

    /// Loads a PDF from a local file URL (e.g. from SwiftUI `.fileImporter`).
    @discardableResult
    public func load(url: URL) -> Bool {
        let accessed = url.startAccessingSecurityScopedResource()
        defer {
            if accessed {
                url.stopAccessingSecurityScopedResource()
            }
        }

        guard let data = try? Data(contentsOf: url) else {
            errorMessage = "無法讀取 PDF 檔案：\(url.lastPathComponent)"
            document = nil
            return false
        }
        return load(data: data, title: url.lastPathComponent, sourceURL: url.absoluteString)
    }

    /// Loads a PDF from raw `Data`.
    @discardableResult
    public func load(data: Data, title: String? = nil, sourceURL: String? = nil) -> Bool {
        guard let pdf = PDFDocument(data: data), pdf.pageCount > 0 else {
            errorMessage = "PDF 檔案格式無效或沒有頁面。"
            document = nil
            return false
        }
        self.document = pdf
        self.documentTitle = title ?? (pdf.documentAttributes?[PDFDocumentAttribute.titleAttribute] as? String) ?? "PDF 文件"
        self.sourceURL = sourceURL
        self.currentPageIndex = 0
        self.errorMessage = nil
        return true
    }

    /// Returns extracted plain text for the given 0-based page index.
    public func text(forPage pageIndex: Int) -> String? {
        guard let page = document?.page(at: pageIndex) else { return nil }
        return page.string
    }

    /// Extracts the tapped English word and its surrounding sentence at `characterIndex` on `pageIndex`.
    public func captureWord(at characterIndex: Int, onPage pageIndex: Int) -> DelphinCaptureRequest? {
        guard let pageText = text(forPage: pageIndex),
              let extracted = ContextSentenceExtractor.extractWordAndSentence(at: characterIndex, in: pageText) else {
            return nil
        }

        let request = DelphinCaptureRequest(
            text: extracted.word,
            contextSentence: extracted.sentence,
            sourceApp: Self.sourceAppName,
            sourceURL: sourceURL
        )
        lastCaptureRequest = request
        return request
    }

    /// Builds a `DelphinCaptureRequest` from an explicitly selected word and page text (used by `PDFView` tap gesture).
    public func extractCapture(word rawWord: String, pageText: String?) -> DelphinCaptureRequest? {
        guard let cleaned = ContextSentenceExtractor.cleanCapturedTerm(rawWord) else {
            return nil
        }
        let sentence = ContextSentenceExtractor.extractContainingSentence(for: cleaned, in: pageText)
        let request = DelphinCaptureRequest(
            text: cleaned,
            contextSentence: sentence,
            sourceApp: Self.sourceAppName,
            sourceURL: sourceURL
        )
        lastCaptureRequest = request
        return request
    }

    public func closeDocument() {
        document = nil
        documentTitle = nil
        sourceURL = nil
        currentPageIndex = 0
        errorMessage = nil
        lastCaptureRequest = nil
    }
}
