import AppKit
import CoreGraphics
import Foundation
import Testing
import DelphinCore
@testable import DelphinMacKit

@MainActor
private final class SpyPanelPresenter: FloatingLookupPanelPresenting {
    var presentedPoints: [CGPoint] = []
    var dismissCount = 0
    var isVisible: Bool = false

    func show(at screenPoint: CGPoint) {
        presentedPoints.append(screenPoint)
        isVisible = true
    }

    func dismiss() {
        dismissCount += 1
        isVisible = false
    }
}

private struct FixedLookup: DictionaryLookingUp {
    let entry: DictionaryEntry
    func lookup(query: String) async -> DictionaryLookupResult {
        .found(entry)
    }
}

@Suite("LookupPopupCoordinator & FloatingLookupPanelController")
@MainActor
struct LookupPopupCoordinatorTests {

    private func makeCoordinator(
        presenter: SpyPanelPresenter,
        defaults: UserDefaults
    ) throws -> (LookupPopupCoordinator, LookupPopupViewModel, DelphinSettingsStore) {
        let entry = DictionaryEntry(
            word: "dolphin",
            lemma: "dolphin",
            kkPhonetic: "[ˋdɑlfɪn]",
            definitions: [DictionaryDefinition(partOfSpeech: "n.", meaning: "海豚")],
            examples: [BilingualExample(english: "Dolphins are intelligent.", traditionalChinese: "海豚很聰明。")],
            source: .offline
        )
        let container = try FlashcardRepository.makeInMemoryContainer()
        let flashcardRepo = FlashcardRepository(modelContainer: container)
        let pronunciation = PronunciationService()
        let vm = LookupPopupViewModel(
            dictionaryLookup: FixedLookup(entry: entry),
            flashcardRepository: flashcardRepo,
            pronunciationService: pronunciation
        )
        let settings = DelphinSettingsStore(userDefaults: defaults)
        let coordinator = LookupPopupCoordinator(
            viewModel: vm,
            settingsStore: settings,
            panelPresenter: presenter
        )
        return (coordinator, vm, settings)
    }

    @Test("Suppresses automatic popup when source app is in blacklist, unless ignoreBlacklist is true")
    func respectsAppBlacklist() async throws {
        let suiteName = "com.wsmao.delphin.coord.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let presenter = SpyPanelPresenter()
        let (coordinator, vm, _) = try makeCoordinator(presenter: presenter, defaults: defaults)

        let targetPoint = CGPoint(x: 320, y: 480)
        let presentedBlacklisted = await coordinator.present(
            query: "dolphin",
            contextSentence: nil,
            sourceApp: "com.apple.Terminal",
            at: targetPoint
        )

        #expect(presentedBlacklisted == false)
        #expect(presenter.presentedPoints.isEmpty)
        #expect(vm.state == .idle)

        let presentedOverride = await coordinator.present(
            query: "dolphin",
            contextSentence: "Dolphins are intelligent.",
            sourceApp: "com.apple.Terminal",
            at: targetPoint,
            ignoreBlacklist: true
        )

        #expect(presentedOverride == true)
        #expect(presenter.presentedPoints == [targetPoint])
        if case .found(let entry) = vm.state {
            #expect(entry.word == "dolphin")
        } else {
            Issue.record("Expected .found state after override presentation")
        }

        coordinator.dismiss()
        #expect(presenter.dismissCount == 1)
        #expect(presenter.isVisible == false)
    }

    @Test("Configures non-focus-stealing floating NSPanel")
    func configuresNonActivatingFloatingPanel() {
        let panel = FloatingLookupPanelController.makePanel(size: CGSize(width: 360, height: 340))

        #expect(panel.styleMask.contains(.nonactivatingPanel))
        #expect(panel.level == .floating)
        #expect(panel.becomesKeyOnlyIfNeeded == true)
        #expect(panel.hidesOnDeactivate == false)
        #expect(panel.isFloatingPanel == true)
    }
}
