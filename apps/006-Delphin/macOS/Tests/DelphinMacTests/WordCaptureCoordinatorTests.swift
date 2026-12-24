import AppKit
import CoreGraphics
import Foundation
import Testing
import DelphinCore
@testable import DelphinMacKit

@MainActor
private final class CaptureSpyPanelPresenter: FloatingLookupPanelPresenting {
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

private struct CaptureStubLookup: DictionaryLookingUp {
    func lookup(query: String) async -> DictionaryLookupResult {
        .found(
            DictionaryEntry(
                word: query,
                lemma: query.lowercased(),
                kkPhonetic: "[test]",
                definitions: [DictionaryDefinition(partOfSpeech: "n.", meaning: "測試釋義")],
                examples: [BilingualExample(english: "Example for \(query).", traditionalChinese: "範例。")],
                source: .offline
            )
        )
    }
}

@MainActor
private final class FakeAccessibilityTextReader: AccessibilityTextReading {
    var isAccessibilityTrusted: Bool = true
    var requestPermissionResult: Bool = true
    var requestPermissionCallCount = 0
    var frontmostBundleID: String? = "com.apple.Safari"
    var hoveredSnapshot: CapturedTextSnapshot?
    var selectedSnapshot: CapturedTextSnapshot?
    var readWordPoints: [CGPoint] = []
    var readSelectedCallCount = 0

    func requestAccessibilityPermission() -> Bool {
        requestPermissionCallCount += 1
        isAccessibilityTrusted = requestPermissionResult
        return requestPermissionResult
    }

    func frontmostApplicationBundleID() -> String? {
        frontmostBundleID
    }

    func readWord(at screenPoint: CGPoint) -> CapturedTextSnapshot? {
        readWordPoints.append(screenPoint)
        return hoveredSnapshot
    }

    func readSelectedText() -> CapturedTextSnapshot? {
        readSelectedCallCount += 1
        return selectedSnapshot
    }
}

@MainActor
private final class FakeClipboardFallbackReader: ClipboardFallbackReading {
    var nextCopiedText: String?
    var captureCallCount = 0

    func captureSelectedTextViaClipboard() async -> String? {
        captureCallCount += 1
        return nextCopiedText
    }
}

@MainActor
private final class FakeGlobalEventMonitor: GlobalEventMonitoring {
    private(set) var isMonitoring: Bool = false
    private var handler: (@MainActor (GlobalCaptureEvent) -> Void)?

    func start(handler: @escaping @MainActor (GlobalCaptureEvent) -> Void) {
        isMonitoring = true
        self.handler = handler
    }

    func stop() {
        isMonitoring = false
        handler = nil
    }

    func emit(_ event: GlobalCaptureEvent) {
        handler?(event)
    }
}

@Suite("WordCaptureCoordinator")
@MainActor
struct WordCaptureCoordinatorTests {

    private func makeFixture() throws -> (
        coordinator: WordCaptureCoordinator,
        lookupCoordinator: LookupPopupCoordinator,
        presenter: CaptureSpyPanelPresenter,
        settings: DelphinSettingsStore,
        axReader: FakeAccessibilityTextReader,
        clipboard: FakeClipboardFallbackReader,
        eventMonitor: FakeGlobalEventMonitor,
        cleanup: () -> Void
    ) {
        let suiteName = "com.wsmao.delphin.capture.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        let settings = DelphinSettingsStore(userDefaults: defaults)
        let presenter = CaptureSpyPanelPresenter()
        let container = try FlashcardRepository.makeInMemoryContainer()
        let flashcardRepo = FlashcardRepository(modelContainer: container)
        let vm = LookupPopupViewModel(
            dictionaryLookup: CaptureStubLookup(),
            flashcardRepository: flashcardRepo,
            pronunciationService: PronunciationService()
        )
        let lookupCoordinator = LookupPopupCoordinator(
            viewModel: vm,
            settingsStore: settings,
            panelPresenter: presenter
        )
        let axReader = FakeAccessibilityTextReader()
        let clipboard = FakeClipboardFallbackReader()
        let eventMonitor = FakeGlobalEventMonitor()
        let coordinator = WordCaptureCoordinator(
            lookupCoordinator: lookupCoordinator,
            settingsStore: settings,
            accessibilityReader: axReader,
            clipboardFallback: clipboard,
            eventMonitor: eventMonitor
        )
        return (
            coordinator,
            lookupCoordinator,
            presenter,
            settings,
            axReader,
            clipboard,
            eventMonitor,
            { defaults.removePersistentDomain(forName: suiteName) }
        )
    }

    @Test("Option+Hover over English word in non-blacklisted app opens lookup popup with context sentence")
    func optionHoverPresentsWordAndContext() async throws {
        let f = try makeFixture()
        defer { f.cleanup() }

        f.axReader.frontmostBundleID = "com.apple.Safari"
        f.axReader.hoveredSnapshot = CapturedTextSnapshot(
            text: "resilient",
            contextSentence: "Dolphins are resilient marine mammals.",
            sourceAppBundleID: "com.apple.Safari"
        )

        let point = CGPoint(x: 410, y: 520)
        let triggered = await f.coordinator.handle(.optionHover(point: point))

        #expect(triggered == true)
        #expect(f.presenter.presentedPoints == [point])
        #expect(f.lookupCoordinator.viewModel.lookupHistory.first?.query == "resilient")
        #expect(f.lookupCoordinator.viewModel.currentContextSentence == "Dolphins are resilient marine mammals.")
        #expect(f.lookupCoordinator.viewModel.currentSourceApp == "com.apple.Safari")
    }

    @Test("Suppresses automatic Option+Hover when frontmost app is in App Blacklist")
    func suppressesHoverInBlacklistedApp() async throws {
        let f = try makeFixture()
        defer { f.cleanup() }

        f.axReader.frontmostBundleID = "com.apple.dt.Xcode"
        f.axReader.hoveredSnapshot = CapturedTextSnapshot(
            text: "struct",
            contextSentence: "struct ContentView: View {}",
            sourceAppBundleID: "com.apple.dt.Xcode"
        )

        let triggered = await f.coordinator.handle(.optionHover(point: CGPoint(x: 200, y: 300)))

        #expect(triggered == false)
        #expect(f.axReader.readWordPoints.isEmpty)
        #expect(f.presenter.presentedPoints.isEmpty)
    }

    @Test("Deduplicates repeated Option+Hover events on the same word while popup is visible")
    func deduplicatesConsecutiveHoverOnSameWord() async throws {
        let f = try makeFixture()
        defer { f.cleanup() }

        f.axReader.hoveredSnapshot = CapturedTextSnapshot(
            text: "dolphin",
            contextSentence: "A dolphin leaped out of the water.",
            sourceAppBundleID: "com.apple.Safari"
        )

        let first = await f.coordinator.handle(.optionHover(point: CGPoint(x: 100, y: 100)))
        let second = await f.coordinator.handle(.optionHover(point: CGPoint(x: 104, y: 102)))

        #expect(first == true)
        #expect(second == false)
        #expect(f.presenter.presentedPoints.count == 1)
    }

    @Test("Highlight+Option captures selected phrase and surrounding context via Accessibility API")
    func highlightPlusOptionCapturesAXSelection() async throws {
        let f = try makeFixture()
        defer { f.cleanup() }

        f.axReader.frontmostBundleID = "com.apple.Preview"
        f.axReader.selectedSnapshot = CapturedTextSnapshot(
            text: "take it for granted",
            contextSentence: "People often take it for granted that oceans are vast.",
            sourceAppBundleID: "com.apple.Preview"
        )

        let point = CGPoint(x: 500, y: 600)
        let triggered = await f.coordinator.handle(.optionPressed(point: point))

        #expect(triggered == true)
        #expect(f.clipboard.captureCallCount == 0)
        #expect(f.presenter.presentedPoints == [point])
        #expect(f.lookupCoordinator.viewModel.lookupHistory.first?.query == "take it for granted")
        #expect(f.lookupCoordinator.viewModel.currentContextSentence == "People often take it for granted that oceans are vast.")
    }

    @Test("Bare Option press without Accessibility selection or hovered word does not synthesize Cmd+C clipboard capture")
    func bareOptionPressDoesNotTriggerClipboardFallback() async throws {
        let f = try makeFixture()
        defer { f.cleanup() }

        f.axReader.frontmostBundleID = "org.mozilla.firefox"
        f.axReader.selectedSnapshot = nil
        f.axReader.hoveredSnapshot = nil
        f.clipboard.nextCopiedText = "serendipitous discovery"

        let point = CGPoint(x: 350, y: 420)
        let triggered = await f.coordinator.handle(.optionPressed(point: point))

        #expect(triggered == false)
        #expect(f.clipboard.captureCallCount == 0)
        #expect(f.presenter.presentedPoints.isEmpty)
    }

    @Test("Stationary cursor over word + Option press falls back to hover lookup when nothing is selected")
    func stationaryOptionPressFallsBackToHoveredWord() async throws {
        let f = try makeFixture()
        defer { f.cleanup() }

        f.axReader.frontmostBundleID = "com.apple.Safari"
        f.axReader.selectedSnapshot = nil
        f.axReader.hoveredSnapshot = CapturedTextSnapshot(
            text: "resilient",
            contextSentence: "Dolphins are resilient marine mammals.",
            sourceAppBundleID: "com.apple.Safari"
        )

        let point = CGPoint(x: 360, y: 440)
        let triggered = await f.coordinator.handle(.optionPressed(point: point))

        #expect(triggered == true)
        #expect(f.clipboard.captureCallCount == 0)
        #expect(f.presenter.presentedPoints == [point])
        #expect(f.lookupCoordinator.viewModel.lookupHistory.first?.query == "resilient")
    }

    @Test("Suppresses automatic Highlight+Option in blacklisted apps without touching clipboard")
    func suppressesHighlightPlusOptionInBlacklistedApp() async throws {
        let f = try makeFixture()
        defer { f.cleanup() }

        f.axReader.frontmostBundleID = "com.apple.Terminal"
        f.axReader.selectedSnapshot = CapturedTextSnapshot(text: "ls -la", contextSentence: "ls -la")

        let triggered = await f.coordinator.handle(.optionPressed(point: CGPoint(x: 120, y: 120)))

        #expect(triggered == false)
        #expect(f.axReader.readSelectedCallCount == 0)
        #expect(f.clipboard.captureCallCount == 0)
        #expect(f.presenter.presentedPoints.isEmpty)
    }

    @Test("Customizable global shortcut triggers lookup on selection with clipboard fallback")
    func customizableGlobalShortcutTriggersSelectionLookup() async throws {
        let f = try makeFixture()
        defer { f.cleanup() }

        f.settings.globalLookupShortcut = "⌘⇧L"
        f.axReader.frontmostBundleID = "com.apple.Terminal"
        f.axReader.selectedSnapshot = nil
        f.clipboard.nextCopiedText = "idempotent operation"

        let ignoredKey = await f.coordinator.handle(
            .keyDown(key: "d", modifiers: [.option, .command], point: CGPoint(x: 10, y: 10))
        )
        #expect(ignoredKey == false)

        let shortcutPoint = CGPoint(x: 620, y: 310)
        let triggered = await f.coordinator.handle(
            .keyDown(key: "l", modifiers: [.command, .shift], point: shortcutPoint)
        )

        #expect(triggered == true)
        #expect(f.clipboard.captureCallCount == 1)
        #expect(f.presenter.presentedPoints == [shortcutPoint])
        #expect(f.lookupCoordinator.viewModel.lookupHistory.first?.query == "idempotent operation")
    }

    @Test("Tracks live Accessibility permission status and monitor start/stop lifecycle")
    func tracksPermissionStatusAndMonitorLifecycle() throws {
        let f = try makeFixture()
        defer { f.cleanup() }

        f.axReader.isAccessibilityTrusted = false
        #expect(f.coordinator.refreshAccessibilityPermission() == false)
        #expect(f.coordinator.isAccessibilityGranted == false)

        f.axReader.requestPermissionResult = true
        #expect(f.coordinator.requestAccessibilityPermission() == true)
        #expect(f.axReader.requestPermissionCallCount == 1)
        #expect(f.coordinator.isAccessibilityGranted == true)

        f.coordinator.start()
        #expect(f.coordinator.isMonitoring == true)
        #expect(f.eventMonitor.isMonitoring == true)

        f.coordinator.stop()
        #expect(f.coordinator.isMonitoring == false)
        #expect(f.eventMonitor.isMonitoring == false)
    }

    @Test("AccessibilityPermissionView deep link targets Privacy_Accessibility and container wires captureCoordinator")
    func wiresContainerAndPermissionSettingsDeepLink() {
        #expect(
            AccessibilityPermissionView.accessibilitySettingsURL.absoluteString
                == "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
        )

        let suiteName = "com.wsmao.delphin.container.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let container = DelphinAppContainer(inMemory: true, userDefaults: defaults)
        #expect(container.captureCoordinator.lookupCoordinator === container.lookupCoordinator)
        #expect(container.captureCoordinator.settingsStore === container.settingsStore)
    }
}
