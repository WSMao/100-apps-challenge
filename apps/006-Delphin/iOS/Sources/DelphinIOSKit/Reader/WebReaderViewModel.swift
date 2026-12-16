import Foundation
import Observation

/// ViewModel driving the built-in `WKWebView` web article reader on iOS 18+.
/// Normalizes article URLs, provides the injected word-tap JavaScript bridge,
/// and parses tapped word + surrounding sentence messages into `DelphinCaptureRequest`.
@MainActor
@Observable
public final class WebReaderViewModel {
    public static let sourceAppName = "Web Reader"
    public static let scriptMessageHandlerName = "delphinWordTap"

    public var urlString: String = ""
    public private(set) var currentURL: URL?
    public var pageTitle: String?
    public var isLoading: Bool = false
    public private(set) var errorMessage: String?
    public private(set) var lastCaptureRequest: DelphinCaptureRequest?

    public init(initialURL: URL? = nil) {
        self.currentURL = initialURL
        self.urlString = initialURL?.absoluteString ?? ""
    }

    /// Validates and normalizes user-entered article URLs, allowing only `http` and `https`.
    @discardableResult
    public func loadURL(_ raw: String? = nil) -> URL? {
        let input = (raw ?? urlString).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !input.isEmpty else {
            errorMessage = "請輸入文章網址。"
            return nil
        }

        let candidateString: String
        if input.contains("://") || input.contains(":") && !input.contains("/") && !input.contains(".") {
            candidateString = input
        } else if input.lowercased().hasPrefix("javascript:") || input.lowercased().hasPrefix("file:") || input.lowercased().hasPrefix("data:") {
            candidateString = input
        } else {
            candidateString = "https://\(input)"
        }

        guard let url = URL(string: candidateString),
              let scheme = url.scheme?.lowercased(),
              scheme == "https" || scheme == "http",
              let host = url.host,
              !host.isEmpty else {
            errorMessage = "僅支援有效的 http / https 網頁文章網址。"
            return nil
        }

        errorMessage = nil
        urlString = url.absoluteString
        currentURL = url
        return url
    }

    /// Parses a message posted from `window.webkit.messageHandlers.delphinWordTap.postMessage(...)`.
    public func handleWebMessage(_ body: Any) -> DelphinCaptureRequest? {
        guard let dict = body as? [String: Any],
              let rawWord = dict["word"] as? String,
              let cleanedWord = ContextSentenceExtractor.cleanCapturedTerm(rawWord) else {
            return nil
        }

        let rawSentence = dict["sentence"] as? String
        let sentence = ContextSentenceExtractor.extractContainingSentence(
            for: cleanedWord,
            in: rawSentence
        )
        let messageURL = (dict["url"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let resolvedURL = (messageURL?.isEmpty == false) ? messageURL : currentURL?.absoluteString

        if let title = dict["title"] as? String, !title.isEmpty {
            pageTitle = title
        }

        let request = DelphinCaptureRequest(
            text: cleanedWord,
            contextSentence: sentence,
            sourceApp: Self.sourceAppName,
            sourceURL: resolvedURL
        )
        lastCaptureRequest = request
        return request
    }

    /// JavaScript injected at document end into `WKWebView` to detect tapped English words
    /// and send the word, surrounding sentence, and page URL back to Swift.
    public static let wordTapBridgeJavaScript: String = """
    (function() {
      if (window.__delphinTapBridgeInstalled) { return; }
      window.__delphinTapBridgeInstalled = true;

      function extractWordAndSentence(node, offset) {
        if (!node || node.nodeType !== Node.TEXT_NODE) { return null; }
        var text = node.textContent || "";
        if (!text.length) { return null; }

        var isWordChar = function(ch) { return /[A-Za-z'’\\-]/.test(ch); };
        var idx = Math.min(Math.max(offset, 0), text.length - 1);
        if (!isWordChar(text[idx])) { return null; }

        var start = idx;
        while (start > 0 && isWordChar(text[start - 1])) { start--; }
        var end = idx;
        while (end < text.length && isWordChar(text[end])) { end++; }

        var word = text.slice(start, end).replace(/^['’\\-]+|['’\\-]+$/g, "");
        if (word.length < 2) { return null; }

        var blockText = (node.parentElement && node.parentElement.innerText) ? node.parentElement.innerText : text;
        var sentences = blockText.match(/[^.!?\\n]+[.!?]?/g) || [blockText];
        var match = sentences.find(function(s) {
          return s.toLowerCase().indexOf(word.toLowerCase()) !== -1;
        }) || blockText;

        return { word: word, sentence: match.trim().slice(0, 280) };
      }

      document.addEventListener("click", function(event) {
        if (event.target && event.target.closest("a, button, input, textarea, select")) {
          return;
        }
        var range = null;
        if (document.caretRangeFromPoint) {
          range = document.caretRangeFromPoint(event.clientX, event.clientY);
        } else if (document.caretPositionFromPoint) {
          var pos = document.caretPositionFromPoint(event.clientX, event.clientY);
          if (pos) {
            range = { startContainer: pos.offsetNode, startOffset: pos.offset };
          }
        }
        if (!range) { return; }
        var result = extractWordAndSentence(range.startContainer, range.startOffset);
        if (result && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.\(scriptMessageHandlerName)) {
          window.webkit.messageHandlers.\(scriptMessageHandlerName).postMessage({
            word: result.word,
            sentence: result.sentence,
            url: window.location.href,
            title: document.title || ""
          });
        }
      }, false);
    })();
    """
}
