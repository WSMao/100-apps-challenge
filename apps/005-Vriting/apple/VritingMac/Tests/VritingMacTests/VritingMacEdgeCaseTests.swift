import AppKit
import CoreKit
import Foundation
import SwiftUI
import Testing
@testable import VritingMacApp

@MainActor
private final class EdgeStubCapture: AudioCapturing {
    func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws {}
    func stopCapture() async throws -> CapturedAudio {
        CapturedAudio(data: Data("RIFF".utf8), mimeType: "audio/wav", duration: 1)
    }
    func cancelCapture() async {}
}

@MainActor
private final class EdgeStubPlayer: AudioPlaying {
    var playingURL: URL?
    private(set) var stopCalls = 0
    func play(url: URL, onFinish: @escaping @MainActor () -> Void) throws { playingURL = url }
    func stop() {
        stopCalls += 1
        playingURL = nil
    }
}

@MainActor
private final class EdgeStubClipboard: ClipboardAccessing {
    var changeCount = 0
    func snapshot() -> ClipboardSnapshot { ClipboardSnapshot(items: []) }
    func writeString(_ text: String) { changeCount += 1 }
    func restore(_ snapshot: ClipboardSnapshot) { changeCount += 1 }
}

@MainActor
private final class EdgeStubInserter: TargetInserting {
    func deliver(structuredOutput: String, restorePreviousClipboard: Bool) async -> DeliveryMode { .pasted }
}

private final class EdgeStubGenerator: StructuredOutputGenerating, @unchecked Sendable {
    func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String,
        sessionMode: SessionMode,
        translationTargetLanguage: TranslationTargetLanguage?
    ) async throws -> String {
        throw GeminiClientError.networkFailure("Simulated failure")
    }
}

@Suite("Mac Edge Cases — Hosted Views, Key Mapping & Lifecycle")
@MainActor
struct VritingMacEdgeCaseTests {
    @Test("KeyCodeDisplayMapper maps common macOS keys and modifier flags")
    func keyCodeAndModifierMapping() {
        #expect(KeyCodeDisplayMapper.label(for: 49) == "Space")
        #expect(KeyCodeDisplayMapper.label(for: 53) == "Esc")
        #expect(KeyCodeDisplayMapper.label(for: 0) == "A")
        #expect(KeyCodeDisplayMapper.label(for: 96) == "F5")
        #expect(KeyCodeDisplayMapper.isFunctionKey(96) == true)
        #expect(KeyCodeDisplayMapper.isFunctionKey(122) == true)
        #expect(KeyCodeDisplayMapper.isFunctionKey(111) == true)
        #expect(KeyCodeDisplayMapper.isFunctionKey(0) == false)
        #expect(KeyCodeDisplayMapper.isFunctionKey(49) == false)

        let mods = KeyCodeDisplayMapper.modifiers(from: [.command, .shift])
        #expect(mods == [.command, .shift])
        #expect(mods.symbols == "⇧⌘")
    }

    @Test("MenuBarStatusPresentation distinguishes saved vs unsaved failed states")
    func menuBarFailedPresentationDistinguishesSavedAudio() {
        let withSavedAudio = MenuBarStatusPresentation(state: .failed(historyEntryID: UUID(), errorMessage: "Timeout"))
        let withoutSavedAudio = MenuBarStatusPresentation(state: .failed(historyEntryID: nil, errorMessage: "Mic denied"))
        let noSpeech = MenuBarStatusPresentation(state: .noSpeechDetected)

        #expect(withSavedAudio.statusTitle == "Failed — Audio Saved")
        #expect(withoutSavedAudio.statusTitle == "Failed")
        #expect(noSpeech.statusTitle == "No Speech Detected")
    }

    @Test("deleting a currently playing failed HistoryEntry stops audio playback immediately")
    func deletingPlayingEntryStopsPlayback() async throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-mac-edge-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let player = EdgeStubPlayer()
        let coordinator = try DictationSessionCoordinator(
            audioCapture: EdgeStubCapture(),
            generator: EdgeStubGenerator(),
            targetInserter: EdgeStubInserter(),
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: EdgeStubClipboard(),
            audioPlayer: player,
            isAPIKeyConfigured: true
        )

        await appModel.toggleDictationSession()
        await appModel.toggleDictationSession()
        let failed = try #require(appModel.historyEntries.first)

        appModel.togglePlayback(for: failed)
        #expect(appModel.playingEntryID == failed.id)

        appModel.deleteHistoryEntry(id: failed.id)
        #expect(appModel.playingEntryID == nil)
        #expect(player.stopCalls >= 1)
    }

    @Test("hosted MainWindowView and PillOverlayView compute valid non-zero layouts across states")
    func hostedSwiftUIViewsRenderCleanly() async throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-host-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let coordinator = try DictationSessionCoordinator(
            audioCapture: EdgeStubCapture(),
            generator: EdgeStubGenerator(),
            targetInserter: EdgeStubInserter(),
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: EdgeStubClipboard(),
            audioPlayer: EdgeStubPlayer(),
            isAPIKeyConfigured: false
        )

        let mainHost = NSHostingView(rootView: MainWindowView(appModel: appModel))
        mainHost.layoutSubtreeIfNeeded()
        #expect(mainHost.fittingSize.width >= 620)
        #expect(mainHost.fittingSize.height >= 500)

        #expect(PillOverlayView.mainPillHeight == 48)
        let pillHost = NSHostingView(rootView: PillOverlayView(appModel: appModel, onSizeChange: { _ in }))

        // Recording state across all three Session Modes (Dictate, Translate, Ask AI)
        for mode in SessionMode.allCases {
            await appModel.toggleDictationSession(mode: mode)
            pillHost.layoutSubtreeIfNeeded()
            #expect(pillHost.fittingSize.width > 120)
            #expect(pillHost.fittingSize.height >= 48)
            if mode == .translate {
                appModel.updateTranslationTargetLanguage(.english)
                pillHost.layoutSubtreeIfNeeded()
                let englishWidth = pillHost.fittingSize.width
                appModel.updateTranslationTargetLanguage(.traditionalChinese)
                pillHost.layoutSubtreeIfNeeded()
                let zhTWWidth = pillHost.fittingSize.width
                #expect(englishWidth > 120)
                #expect(zhTWWidth >= englishWidth)
            }
            await appModel.cancelDictationSession()
        }

        // SettingsView with three Mode-Centric cards renders valid non-zero layout
        let settingsHost = NSHostingView(rootView: SettingsView(appModel: appModel))
        settingsHost.layoutSubtreeIfNeeded()
        #expect(settingsHost.fittingSize.width > 300)
        #expect(settingsHost.fittingSize.height > 300)

        // Failed state (single-line 48pt pill + padding)
        await appModel.toggleDictationSession()
        await appModel.toggleDictationSession()
        pillHost.layoutSubtreeIfNeeded()
        #expect(pillHost.fittingSize.width > 160)
        #expect(pillHost.fittingSize.height >= 48)

        await appModel.cancelDictationSession()
    }

    @Test("VritingAppModel deallocates cleanly without retain cycles")
    func appModelDeallocatesCleanly() async throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-leak-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)

        weak var weakModel: VritingAppModel?
        do {
            let coordinator = try DictationSessionCoordinator(
                audioCapture: EdgeStubCapture(),
                generator: EdgeStubGenerator(),
                targetInserter: EdgeStubInserter(),
                repository: repo,
                audioFileStore: audioStore,
                autoDismissNanoseconds: 0
            )
            let model = try VritingAppModel(
                coordinator: coordinator,
                repository: repo,
                clipboard: EdgeStubClipboard(),
                audioPlayer: EdgeStubPlayer(),
                isAPIKeyConfigured: true
            )
            weakModel = model
            await model.toggleDictationSession()
            await model.cancelDictationSession()
        }

        #expect(weakModel == nil)
    }

    @Test("MainWindowTab exposes History | Dictionary | Settings and hosted DictionaryView and editor sheet render cleanly")
    func dictionaryTabAndHostedViewsRenderCleanly() throws {
        #expect(MainWindowTab.allCases == [.history, .dictionary, .settings])
        #expect(MainWindowTab.allCases.map(\.rawValue) == ["History", "Dictionary", "Settings"])

        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-dict-ui-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let coordinator = try DictationSessionCoordinator(
            audioCapture: EdgeStubCapture(),
            generator: EdgeStubGenerator(),
            targetInserter: EdgeStubInserter(),
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: EdgeStubClipboard(),
            audioPlayer: EdgeStubPlayer(),
            isAPIKeyConfigured: true
        )

        // Empty state layout
        let dictHost = NSHostingView(rootView: DictionaryView(appModel: appModel))
        dictHost.layoutSubtreeIfNeeded()
        #expect(dictHost.fittingSize.width > 300)
        #expect(dictHost.fittingSize.height > 120)

        // Populated state layout
        try appModel.saveDictionaryEntry(id: nil, term: "Antigravity", note: "保留英文不翻譯", source: .manual)
        try appModel.saveDictionaryEntry(id: nil, term: "SwiftData", note: nil, source: .manual)
        try appModel.saveDictionaryEntry(id: nil, term: "Gemini Interactions API", note: "Google 新版生成式 API", source: .auto)
        dictHost.layoutSubtreeIfNeeded()
        #expect(dictHost.fittingSize.width > 300)
        #expect(dictHost.fittingSize.height > 180)

        // Editor sheet layout
        let editorHost = NSHostingView(rootView: DictionaryEntryEditorSheet(existingEntry: nil, onSave: { _, _ in }))
        editorHost.layoutSubtreeIfNeeded()
        #expect(editorHost.fittingSize.width >= 400)
        #expect(editorHost.fittingSize.height > 150)
    }

    @Test("HistoryEntryPresentation maps Section 4B semantic accent tones, 3.5pt bar, metadata headers, and Ask AI Q/A layout")
    func historyEntryPresentationMatchesSection4BSpec() {
        #expect(HistoryEntryRowView.accentBarWidth == 3.5)

        let legacyDictate = HistoryEntry.completed(
            promptPresetID: PromptPreset.builtInDefaultID,
            promptPresetName: "Clean Structured Text",
            targetLanguage: .auto,
            modelID: UserPreferences.defaultModelID,
            structuredOutput: "Legacy Phase 1 text",
            deliveryMode: .pasted
        )
        let dictatePresentation = HistoryEntryPresentation(entry: legacyDictate)
        #expect(dictatePresentation.accentTone == .dictateBlue)
        #expect(dictatePresentation.metadataPrefix == "Dictate • Clean Structured Text")
        #expect(dictatePresentation.usesTwoBlockQALayout == false)

        let translateEntry = HistoryEntry.completed(
            promptPresetID: nil,
            promptPresetName: "Translate",
            targetLanguage: .auto,
            modelID: UserPreferences.defaultModelID,
            structuredOutput: "Translated output",
            deliveryMode: .pasted,
            sessionMode: .translate,
            translationTargetLanguage: .english
        )
        let translatePresentation = HistoryEntryPresentation(entry: translateEntry)
        #expect(translatePresentation.accentTone == .translatePink)
        #expect(translatePresentation.metadataPrefix == "Translate • English")
        #expect(translatePresentation.usesTwoBlockQALayout == false)

        let askAIEntry = HistoryEntry.completed(
            promptPresetID: nil,
            promptPresetName: "Ask AI",
            targetLanguage: .auto,
            modelID: UserPreferences.defaultModelID,
            structuredOutput: "S&P 500 rose 0.28%.",
            deliveryMode: nil,
            sessionMode: .askAI,
            askAIQuestion: "今天的美股狀況如何？"
        )
        let askAIPresentation = HistoryEntryPresentation(entry: askAIEntry)
        #expect(askAIPresentation.accentTone == .askAIEmerald)
        #expect(askAIPresentation.metadataPrefix == "Ask AI • Web Search")
        #expect(askAIPresentation.usesTwoBlockQALayout == true)
        #expect(askAIPresentation.askAIQuestionText == "今天的美股狀況如何？")
        #expect(askAIPresentation.copyHelpText == "Copy Answer")

        let failedTranslate = HistoryEntry.failed(
            promptPresetID: nil,
            promptPresetName: "Translate",
            targetLanguage: .auto,
            modelID: UserPreferences.defaultModelID,
            audioFilePath: "/tmp/failed.wav",
            audioMimeType: "audio/wav",
            errorMessage: "Timed out",
            sessionMode: .translate,
            translationTargetLanguage: .japanese
        )
        let failedPresentation = HistoryEntryPresentation(entry: failedTranslate)
        #expect(failedPresentation.accentTone == .failedAmber)
        #expect(failedPresentation.metadataPrefix == "Translate • Japanese")
        #expect(failedPresentation.usesTwoBlockQALayout == false)
    }

    @Test("hosted HistoryListView and HistoryEntryRowView render cleanly across all modes, failed state, and mode filters")
    func hostedHistoryViewsRenderCleanlyAcrossModesAndFilters() throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-hist-ui-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let coordinator = try DictationSessionCoordinator(
            audioCapture: EdgeStubCapture(),
            generator: EdgeStubGenerator(),
            targetInserter: EdgeStubInserter(),
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: EdgeStubClipboard(),
            audioPlayer: EdgeStubPlayer(),
            isAPIKeyConfigured: true
        )

        let listHost = NSHostingView(rootView: HistoryListView(appModel: appModel))
        // Empty state across every filter
        for filter in HistoryModeFilter.allCases {
            appModel.historyModeFilter = filter
            listHost.layoutSubtreeIfNeeded()
            #expect(listHost.fittingSize.width > 300)
            #expect(listHost.fittingSize.height > 120)
        }

        // Populate with Dictate (Phase 1 default), Translate, Ask AI, and Failed entries
        let entries: [HistoryEntry] = [
            HistoryEntry.completed(
                promptPresetID: PromptPreset.builtInDefaultID,
                promptPresetName: PromptPreset.builtInDefault.name,
                targetLanguage: .auto,
                modelID: UserPreferences.defaultModelID,
                structuredOutput: "Legacy Phase 1 dictation entry.",
                deliveryMode: .pasted
            ),
            HistoryEntry.completed(
                promptPresetID: nil,
                promptPresetName: SessionMode.translate.displayName,
                targetLanguage: .auto,
                modelID: UserPreferences.defaultModelID,
                structuredOutput: "Let's extend GlobalShortcutMatcher.",
                deliveryMode: .pasted,
                sessionMode: .translate,
                translationTargetLanguage: .english
            ),
            HistoryEntry.completed(
                promptPresetID: nil,
                promptPresetName: SessionMode.askAI.displayName,
                targetLanguage: .auto,
                modelID: UserPreferences.defaultModelID,
                structuredOutput: "美股休市，標普 500 上漲 0.28%。",
                deliveryMode: nil,
                sessionMode: .askAI,
                askAIQuestion: "今天的美股狀況如何？"
            ),
            HistoryEntry.failed(
                promptPresetID: nil,
                promptPresetName: SessionMode.translate.displayName,
                targetLanguage: .auto,
                modelID: UserPreferences.defaultModelID,
                audioFilePath: tempDir.appendingPathComponent("failed.wav").path,
                audioMimeType: "audio/wav",
                errorMessage: "Gemini API request timed out",
                sessionMode: .translate,
                translationTargetLanguage: .japanese
            ),
        ]
        for entry in entries {
            try repo.saveHistoryEntry(entry)
        }
        appModel.reloadHistory()

        for filter in HistoryModeFilter.allCases {
            appModel.historyModeFilter = filter
            listHost.layoutSubtreeIfNeeded()
            #expect(listHost.fittingSize.width > 300)
            #expect(listHost.fittingSize.height > 120)
        }

        for entry in entries {
            let rowHost = NSHostingView(rootView: HistoryEntryRowView(entry: entry, appModel: appModel))
            rowHost.layoutSubtreeIfNeeded()
            #expect(rowHost.fittingSize.width > 120)
            #expect(rowHost.fittingSize.height > 40)
        }
    }

    @Test("VritingBrandIcon renders 18x18 non-template Origami V Menu Bar icon with coral-pink sparkle")
    func brandMenuBarIconRendersExpectedGeometryAndSparkle() throws {
        let image = VritingBrandIcon.menuBarImage(accessibilityDescription: "Vriting — Idle")
        #expect(image.size == NSSize(width: 18, height: 18))
        #expect(image.isTemplate == false)
        #expect(image.accessibilityDescription == "Vriting — Idle")

        // Render into a 2x bitmap (36x36) and verify the #EC4899 sparkle pixel at (18.8, 17.2) in 24x24 space
        let rep = try #require(NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: 36,
            pixelsHigh: 36,
            bitsPerSample: 8,
            samplesPerPixel: 4,
            hasAlpha: true,
            isPlanar: false,
            colorSpaceName: .deviceRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        ))
        rep.size = NSSize(width: 18, height: 18)

        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        image.draw(in: NSRect(x: 0, y: 0, width: 18, height: 18))
        NSGraphicsContext.restoreGraphicsState()

        // Sparkle center in 36x36 flipped coordinates: x = 18.8/24*36 ≈ 28, y = 17.2/24*36 ≈ 26
        let sparklePixel = try #require(rep.colorAt(x: 28, y: 26)?.usingColorSpace(.sRGB))
        #expect(sparklePixel.alphaComponent > 0.9)
        #expect(sparklePixel.redComponent > 0.8)
        #expect(sparklePixel.blueComponent > 0.45)
    }
}
