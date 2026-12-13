import AppKit
import CoreKit
import Foundation
import SwiftUI
import Testing
@testable import VritingMacApp

@MainActor
private final class AnswerPanelStubCapture: AudioCapturing {
    func startCapture(onLevelUpdate: @escaping @Sendable (Float) -> Void) throws {}
    func stopCapture() async throws -> CapturedAudio {
        CapturedAudio(data: Data("RIFF".utf8), mimeType: "audio/wav", duration: 1)
    }
    func cancelCapture() async {}
}

@MainActor
private final class AnswerPanelStubPlayer: AudioPlaying {
    var playingURL: URL?
    func play(url: URL, onFinish: @escaping @MainActor () -> Void) throws { playingURL = url }
    func stop() { playingURL = nil }
}

@MainActor
private final class AnswerPanelStubClipboard: ClipboardAccessing {
    var changeCount = 0
    var lastWritten: String?
    func snapshot() -> ClipboardSnapshot { ClipboardSnapshot(items: []) }
    func writeString(_ text: String) {
        lastWritten = text
        changeCount += 1
    }
    func restore(_ snapshot: ClipboardSnapshot) { changeCount += 1 }
}

@MainActor
private final class AnswerPanelStubInserter: TargetInserting {
    func deliver(structuredOutput: String, restorePreviousClipboard: Bool) async -> DeliveryMode { .pasted }
}

private final class AnswerPanelStubGenerator: StructuredOutputGenerating, @unchecked Sendable {
    func generateStructuredOutput(
        audio: CapturedAudio,
        preset: PromptPreset,
        targetLanguage: TargetLanguage,
        modelID: String,
        sessionMode: SessionMode,
        translationTargetLanguage: TranslationTargetLanguage?
    ) async throws -> String {
        "[[QUESTION]]\n今天的美股狀況如何？\n[[ANSWER]]\n今天是 2026 年 12 月 12 日，美股休市。\n- **標普 500**：+0.28%"
    }
}

@Suite("Ask AI — AnswerPanel Floating Window, Centering & Markdown Rendering")
@MainActor
struct AnswerPanelTests {
    @Test("AnswerPanel is floating, draggable, resizable, stays open on deactivate, and dismisses on Esc")
    func panelWindowPropertiesAndEscapeDismiss() {
        let panel = AnswerPanel(contentRect: NSRect(origin: .zero, size: AnswerPanelLayout.defaultSize))

        #expect(panel.isFloatingPanel == true)
        #expect(panel.level == .floating)
        #expect(panel.hidesOnDeactivate == false)
        #expect(panel.isMovableByWindowBackground == true)
        #expect(panel.styleMask.contains(.resizable))
        #expect(panel.isOpaque == false)
        #expect(panel.canBecomeKey == true)
        #expect(panel.canBecomeMain == false)

        var escapeCount = 0
        panel.onEscapePressed = { escapeCount += 1 }
        panel.cancelOperation(nil)
        #expect(escapeCount == 1)
    }

    @Test("AnswerPanelLayout centers panel on primary and secondary display visibleFrames")
    func centersPanelOnActiveScreenVisibleFrame() {
        let primaryVisible = NSRect(x: 0, y: 40, width: 1440, height: 860)
        let primaryFrame = AnswerPanelLayout.centeredFrame(
            panelSize: NSSize(width: 460, height: 340),
            inVisibleFrame: primaryVisible
        )
        #expect(primaryFrame.origin.x == 490)
        #expect(primaryFrame.origin.y == 300)
        #expect(primaryFrame.size == NSSize(width: 460, height: 340))

        let secondaryVisible = NSRect(x: 1440, y: 0, width: 1920, height: 1080)
        let secondaryFrame = AnswerPanelLayout.centeredFrame(
            panelSize: NSSize(width: 460, height: 340),
            inVisibleFrame: secondaryVisible
        )
        #expect(secondaryFrame.origin.x == 2170)
        #expect(secondaryFrame.origin.y == 370)
    }

    @Test("AnswerPanelMarkdownParser parses headings, bullets, numbered lists, code blocks, and paragraphs")
    func parsesMarkdownBlocksCleanly() {
        let markdown = """
        ## 市場摘要
        今天美股休市。

        - **道瓊**：收跌 0.31%
        - **標普 500**：上漲 0.28%

        1. 檢查開盤時間
        2. 追蹤費半走勢

        ```swift
        let index = "SOX"
        ```
        """

        let blocks = AnswerPanelMarkdownParser.parse(markdown)

        #expect(blocks.contains(where: { if case .heading(2, "市場摘要") = $0 { return true }; return false }))
        #expect(blocks.contains(where: { if case .paragraph("今天美股休市。") = $0 { return true }; return false }))
        #expect(blocks.contains(where: { if case .bulletItem("**道瓊**：收跌 0.31%") = $0 { return true }; return false }))
        #expect(blocks.contains(where: { if case .numberedItem("1.", "檢查開盤時間") = $0 { return true }; return false }))
        #expect(blocks.contains(where: { if case .codeBlock("let index = \"SOX\"") = $0 { return true }; return false }))
    }

    @Test("hosted AnswerPanelView renders valid non-zero layout for Ask AI result and controller lifecycle")
    func hostedAnswerPanelViewAndControllerRenderCleanly() async throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("vriting-ap-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let audioStore = try AudioFileStore(baseDirectory: tempDir)
        let repo = try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore)
        let coordinator = try DictationSessionCoordinator(
            audioCapture: AnswerPanelStubCapture(),
            generator: AnswerPanelStubGenerator(),
            targetInserter: AnswerPanelStubInserter(),
            repository: repo,
            audioFileStore: audioStore,
            autoDismissNanoseconds: 0
        )
        let appModel = try VritingAppModel(
            coordinator: coordinator,
            repository: repo,
            clipboard: AnswerPanelStubClipboard(),
            audioPlayer: AnswerPanelStubPlayer(),
            isAPIKeyConfigured: true
        )

        await appModel.toggleDictationSession(mode: .askAI)
        await appModel.stopActiveSession()

        #expect(appModel.activeAnswerPanelResult != nil)

        let host = NSHostingView(rootView: AnswerPanelView(appModel: appModel))
        host.layoutSubtreeIfNeeded()
        #expect(host.fittingSize.width >= 360)
        #expect(host.fittingSize.height >= 160)

        let controller = AnswerPanelController(appModel: appModel)
        #expect(controller.isVisible == false)
        controller.dismiss()
        #expect(controller.isVisible == false)

        // Global Esc dismisses Answer Panel when visible over another app,
        // but does NOT dismiss while a new Dictation Session is actively recording.
        appModel.onShowAnswerPanel = { controller.show(result: $0) }
        appModel.onDismissAnswerPanel = { controller.dismiss() }
        await appModel.toggleDictationSession(mode: .askAI)
        await appModel.stopActiveSession()
        #expect(controller.isVisible == true)

        await appModel.toggleDictationSession(mode: .dictate)
        controller.handleGlobalEscapeKey()
        #expect(controller.isVisible == true)

        await appModel.cancelDictationSession()
        controller.handleGlobalEscapeKey()
        #expect(controller.isVisible == false)
        #expect(appModel.activeAnswerPanelResult == nil)
    }
}
