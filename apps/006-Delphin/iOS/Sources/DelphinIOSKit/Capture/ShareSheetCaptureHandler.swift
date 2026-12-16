import Foundation
import UniformTypeIdentifiers

/// Normalized payload extracted from an iOS Share Sheet (`NSExtensionItem`) or Shortcuts invocation.
public struct SharePayload: Sendable, Equatable {
    public let selectedText: String
    public let surroundingText: String?
    public let sourceURL: URL?
    public let sourceApp: String?

    public init(
        selectedText: String,
        surroundingText: String? = nil,
        sourceURL: URL? = nil,
        sourceApp: String? = nil
    ) {
        self.selectedText = selectedText
        self.surroundingText = surroundingText
        self.sourceURL = sourceURL
        self.sourceApp = sourceApp
    }
}

/// Handles incoming iOS Share Sheet payloads, extracting the target English word/phrase,
/// surrounding sentence context, and source metadata into a `DelphinCaptureRequest`.
public struct ShareSheetCaptureHandler: Sendable {
    public static let defaultSourceApp = "Share Sheet"

    public init() {}

    /// Converts a `SharePayload` into a `DelphinCaptureRequest` suitable for `IOSLookupViewModel`
    /// or `DelphinIOSEnvironment.handleCapture(_:)`.
    public func makeCaptureRequest(from payload: SharePayload) -> DelphinCaptureRequest? {
        guard let cleanedTerm = ContextSentenceExtractor.cleanCapturedTerm(payload.selectedText) else {
            return nil
        }

        let contextSentence = ContextSentenceExtractor.extractContainingSentence(
            for: cleanedTerm,
            in: payload.surroundingText
        )

        let trimmedSourceApp = payload.sourceApp?.trimmingCharacters(in: .whitespacesAndNewlines)
        let resolvedSourceApp = (trimmedSourceApp?.isEmpty == false) ? trimmedSourceApp : Self.defaultSourceApp

        return DelphinCaptureRequest(
            text: cleanedTerm,
            contextSentence: contextSentence,
            sourceApp: resolvedSourceApp,
            sourceURL: payload.sourceURL?.absoluteString
        )
    }

    /// Extracts a `SharePayload` from `NSExtensionItem` attachments provided by an iOS Share Extension.
    public func extractPayload(
        from extensionItems: [NSExtensionItem],
        sourceApp: String? = nil
    ) async -> SharePayload? {
        var foundText: String?
        var foundSurrounding: String?
        var foundURL: URL?

        for item in extensionItems {
            if foundText == nil, let attributed = item.attributedContentText?.string, !attributed.isEmpty {
                foundText = attributed
            }
            if foundSurrounding == nil, let title = item.attributedTitle?.string, !title.isEmpty {
                foundSurrounding = title
            }

            for provider in item.attachments ?? [] {
                if foundURL == nil, provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
                    if let url = await loadURL(from: provider) {
                        foundURL = url
                    }
                }
                if foundText == nil, provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                    if let text = await loadPlainText(from: provider) {
                        foundText = text
                    }
                }
            }
        }

        guard let selectedText = foundText else { return nil }
        return SharePayload(
            selectedText: selectedText,
            surroundingText: foundSurrounding,
            sourceURL: foundURL,
            sourceApp: sourceApp
        )
    }

    private func loadPlainText(from provider: NSItemProvider) async -> String? {
        await withCheckedContinuation { continuation in
            provider.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { item, _ in
                if let text = item as? String {
                    continuation.resume(returning: text)
                } else if let attributed = item as? NSAttributedString {
                    continuation.resume(returning: attributed.string)
                } else {
                    continuation.resume(returning: nil)
                }
            }
        }
    }

    private func loadURL(from provider: NSItemProvider) async -> URL? {
        await withCheckedContinuation { continuation in
            provider.loadItem(forTypeIdentifier: UTType.url.identifier, options: nil) { item, _ in
                if let url = item as? URL {
                    continuation.resume(returning: url)
                } else if let urlString = item as? String {
                    continuation.resume(returning: URL(string: urlString))
                } else {
                    continuation.resume(returning: nil)
                }
            }
        }
    }
}

/// App Group shared container handoff queue for passing pending `DelphinCaptureRequest`
/// payloads between the iOS Share Sheet Extension and the main Delphin host app.
public final class CaptureHandoffStore: @unchecked Sendable {
    private static let pendingRequestKey = "com.wsmao.delphin.pendingCaptureRequest"

    private let userDefaults: UserDefaults?

    public init(appGroupIdentifier: String = DelphinSyncConfiguration.appGroupIdentifier) {
        self.userDefaults = UserDefaults(suiteName: appGroupIdentifier)
    }

    public init(userDefaults: UserDefaults) {
        self.userDefaults = userDefaults
    }

    /// Persists a `DelphinCaptureRequest` into the shared App Group container.
    public func enqueue(_ request: DelphinCaptureRequest) throws {
        let data = try JSONEncoder().encode(request)
        userDefaults?.set(data, forKey: Self.pendingRequestKey)
    }

    /// Reads and clears the pending `DelphinCaptureRequest`, if any.
    public func consumePendingRequest() -> DelphinCaptureRequest? {
        guard let data = userDefaults?.data(forKey: Self.pendingRequestKey) else {
            return nil
        }
        userDefaults?.removeObject(forKey: Self.pendingRequestKey)
        return try? JSONDecoder().decode(DelphinCaptureRequest.self, from: data)
    }
}
