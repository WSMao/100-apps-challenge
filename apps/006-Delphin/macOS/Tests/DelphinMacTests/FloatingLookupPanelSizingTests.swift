import AppKit
import CoreGraphics
import Foundation
import Testing
import DelphinCore
@testable import DelphinMacKit

@Suite("FloatingLookupPanelSizing")
@MainActor
struct FloatingLookupPanelSizingTests {

    private struct StubLookup: DictionaryLookingUp {
        let result: DictionaryLookupResult
        func lookup(query: String) async -> DictionaryLookupResult {
            result
        }
    }

    @Test("Clamps panel height within [140, 480] and preserves minimum base width")
    func clampsPanelSizeBounds() {
        let base = FloatingLookupPanelController.defaultPanelSize

        let tooShort = FloatingLookupPanelController.clampedPanelSize(
            fittingSize: CGSize(width: 240, height: 60),
            baseSize: base
        )
        #expect(tooShort.width == base.width)
        #expect(tooShort.height == FloatingLookupPanelController.minPanelHeight)

        let normal = FloatingLookupPanelController.clampedPanelSize(
            fittingSize: CGSize(width: 390, height: 280),
            baseSize: base
        )
        #expect(normal.width == 390)
        #expect(normal.height == 280)

        let tooTall = FloatingLookupPanelController.clampedPanelSize(
            fittingSize: CGSize(width: 390, height: 920),
            baseSize: base
        )
        #expect(tooTall.width == 390)
        #expect(tooTall.height == FloatingLookupPanelController.maxPanelHeight)
    }

    @Test("Keeps hostingView frame synced with panel size and height within [140, 480] for long entries")
    func keepsHostingViewSyncedWithPanelSize() async {
        let container = DelphinAppContainer.makeUnifiedModelContainer(inMemory: true)
        let repo = FlashcardRepository(modelContainer: container)

        let longEntry = DictionaryEntry(
            word: "ubiquitous",
            lemma: "ubiquitous",
            kkPhonetic: "[juˋbɪkwətəs]",
            definitions: [
                DictionaryDefinition(partOfSpeech: "adj.", meaning: "無所不在的；普遍存在的；隨處可見的"),
                DictionaryDefinition(partOfSpeech: "adj.", meaning: "（技術與日常工具）幾乎滲透每個生活與工作場景的"),
                DictionaryDefinition(partOfSpeech: "adj.", meaning: "似乎同時出現在所有地方的；無處不在的")
            ],
            examples: (1...8).map { idx in
                BilingualExample(
                    english: "Example sentence \(idx): Modern software tools are becoming ubiquitous across desktop and mobile workflows.",
                    traditionalChinese: "例句 \(idx)：現代軟體工具在桌面與行動裝置工作流程中已變得無所不在。"
                )
            },
            source: .offline
        )

        let viewModel = LookupPopupViewModel(
            dictionaryLookup: StubLookup(result: .found(longEntry)),
            flashcardRepository: repo,
            pronunciationService: PronunciationService()
        )
        let suiteName = "com.wsmao.delphin.panel.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let settingsStore = DelphinSettingsStore(userDefaults: defaults, environment: [:])

        let controller = FloatingLookupPanelController(
            viewModel: viewModel,
            settingsStore: settingsStore
        )

        controller.show(at: CGPoint(x: 400, y: 500))
        await viewModel.lookup(query: "ubiquitous")
        controller.relayoutNow()

        #expect(controller.contentViewFrame.origin == .zero)
        #expect(controller.contentViewFrame.size == controller.panelFrame.size)
        #expect(controller.panelFrame.height >= FloatingLookupPanelController.minPanelHeight)
        #expect(controller.panelFrame.height <= FloatingLookupPanelController.maxPanelHeight)
        #expect(controller.contentViewAutoresizingMask.contains(.width))
        #expect(controller.contentViewAutoresizingMask.contains(.height))

        // Verify Esc & outside-click dismiss predicates while visible vs after dismiss
        let insidePoint = CGPoint(x: controller.panelFrame.midX, y: controller.panelFrame.midY)
        let outsidePoint = CGPoint(x: controller.panelFrame.maxX + 120, y: controller.panelFrame.maxY + 120)
        #expect(controller.shouldDismissForKeyCode(53) == true)
        #expect(controller.shouldDismissForKeyCode(36) == false)
        #expect(controller.shouldDismissForClick(at: insidePoint) == false)
        #expect(controller.shouldDismissForClick(at: outsidePoint) == true)

        controller.dismiss()
        #expect(controller.shouldDismissForKeyCode(53) == false)
        #expect(controller.shouldDismissForClick(at: outsidePoint) == false)
    }

    @Test("Rejects structural container AX roles and distant blank-space hover bounds to prevent phantom lookups")
    func rejectsContainerRolesAndDistantBlankSpaceBounds() {
        // Container roles carrying hidden ARIA titles like "conversation" must be rejected
        #expect(LiveAccessibilityTextReader.isTextFallbackRoleAllowed("AXGroup") == false)
        #expect(LiveAccessibilityTextReader.isTextFallbackRoleAllowed("AXScrollArea") == false)
        #expect(LiveAccessibilityTextReader.isTextFallbackRoleAllowed("AXWebArea") == false)
        #expect(LiveAccessibilityTextReader.isTextFallbackRoleAllowed("AXWindow") == false)
        #expect(LiveAccessibilityTextReader.isTextFallbackRoleAllowed(nil) == false)

        // Genuine visible leaf text/label roles are allowed
        #expect(LiveAccessibilityTextReader.isTextFallbackRoleAllowed("AXStaticText") == true)
        #expect(LiveAccessibilityTextReader.isTextFallbackRoleAllowed("AXLink") == true)
        #expect(LiveAccessibilityTextReader.isTextFallbackRoleAllowed("AXButton") == true)

        // Cursor must be near the resolved character bounding box
        let charBounds = CGRect(x: 200, y: 300, width: 12, height: 18)
        #expect(LiveAccessibilityTextReader.isPointNearCharacterBounds(CGPoint(x: 206, y: 308), bounds: charBounds) == true)
        #expect(LiveAccessibilityTextReader.isPointNearCharacterBounds(CGPoint(x: 450, y: 308), bounds: charBounds) == false)
    }
}
