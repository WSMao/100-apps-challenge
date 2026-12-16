import Foundation
import DelphinCore

/// Structured result returned by `LookupWordIntentExecutor` for iOS Shortcuts and Siri.
public struct LookupWordIntentOutput: Sendable, Equatable {
    public let word: String
    public let lemma: String
    public let phonetic: String?
    public let summary: String
    public let found: Bool

    public init(
        word: String,
        lemma: String,
        phonetic: String?,
        summary: String,
        found: Bool
    ) {
        self.word = word
        self.lemma = lemma
        self.phonetic = phonetic
        self.summary = summary
        self.found = found
    }
}

/// Platform-neutral executor backing `LookupWordIntent` so Shortcuts lookup behavior
/// can be verified directly in unit tests across macOS and iOS.
public struct LookupWordIntentExecutor: Sendable {
    private let lookupHandler: @Sendable (String) async -> DictionaryLookupResult

    public init(pipeline: DictionaryPipeline) {
        self.lookupHandler = { query in
            await pipeline.lookup(query: query)
        }
    }

    public init(lookupHandler: @escaping @Sendable (String) async -> DictionaryLookupResult) {
        self.lookupHandler = lookupHandler
    }

    /// Creates a live executor backed by `DelphinCore`'s 3-tier pipeline (with offline fallback).
    public static func makeLive(
        proxyBaseURL: URL = DelphinProxyDefaults.resolvedBaseURL()
    ) throws -> LookupWordIntentExecutor {
        if let cloudPipeline = try? DictionaryPipeline.defaultWithCloudProxy(baseURL: proxyBaseURL) {
            return LookupWordIntentExecutor(pipeline: cloudPipeline)
        }
        let offlinePipeline = try DictionaryPipeline.defaultOffline()
        return LookupWordIntentExecutor(pipeline: offlinePipeline)
    }

    public func lookup(word rawWord: String) async -> LookupWordIntentOutput {
        let trimmed = rawWord.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return LookupWordIntentOutput(
                word: "",
                lemma: "",
                phonetic: nil,
                summary: "請輸入要查詢的英文單字。",
                found: false
            )
        }

        let result = await lookupHandler(trimmed)
        switch result {
        case .found(let entry):
            var lines: [String] = []
            if let phonetic = entry.kkPhonetic, !phonetic.isEmpty {
                lines.append("\(entry.word) \(phonetic)")
            } else {
                lines.append(entry.word)
            }
            for def in entry.definitions.prefix(3) {
                lines.append("\(def.partOfSpeech) \(def.meaning)")
            }
            return LookupWordIntentOutput(
                word: entry.word,
                lemma: entry.lemma,
                phonetic: entry.kkPhonetic,
                summary: lines.joined(separator: "\n"),
                found: true
            )

        case .notFound(let query, let suggestions):
            let suggestionText: String
            if suggestions.isEmpty {
                suggestionText = ""
            } else {
                suggestionText = " 你是不是想找：\(suggestions.prefix(3).joined(separator: "、"))？"
            }
            return LookupWordIntentOutput(
                word: query,
                lemma: query.lowercased(),
                phonetic: nil,
                summary: "找不到「\(query)」的釋義。\(suggestionText)",
                found: false
            )
        }
    }
}

#if os(iOS)
import AppIntents

/// iOS Shortcuts & Siri AppIntent ("查詢英文單字") invoking `DelphinCore` directly
/// without requiring the full UI to be foregrounded.
@available(iOS 18.0, *)
public struct LookupWordIntent: AppIntent {
    public static let title: LocalizedStringResource = "查詢英文單字"
    public static let description = IntentDescription(
        "使用 Delphin 離線與雲端詞庫即時查詢英文單字與 KK 音標。"
    )
    public static let openAppWhenRun: Bool = false

    @Parameter(title: "英文單字")
    public var word: String

    public init() {}

    public init(word: String) {
        self.word = word
    }

    public func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let executor = try LookupWordIntentExecutor.makeLive()
        let output = await executor.lookup(word: word)
        return .result(
            value: output.summary,
            dialog: IntentDialog(stringLiteral: output.summary)
        )
    }
}

/// Registers "查詢英文單字" in the iOS Shortcuts app and Siri Suggestions.
@available(iOS 18.0, *)
public struct DelphinAppShortcutsProvider: AppShortcutsProvider {
    public static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: LookupWordIntent(),
            phrases: [
                "用 \(.applicationName) 查詢英文單字",
                "在 \(.applicationName) 查詢英文單字"
            ],
            shortTitle: "查詢英文單字",
            systemImageName: "magnifyingglass"
        )
    }
}
#endif
