import CoreKit
import Foundation
import XCTest

@MainActor
final class VritingiOSIntegrationTests: XCTestCase {
    func testDeepLinkRoundTripMatchesRegisteredURLScheme() throws {
        let presetID = UUID()
        let url = VritingDeepLink.dictateURL(presetID: presetID)
        XCTAssertEqual(url.scheme, VritingAppGroup.urlScheme)
        XCTAssertEqual(VritingDeepLink.parse(url), .dictate(presetID: presetID, source: "keyboard"))
    }

    func testUserDefaultsHandoffStoreSingleConsumePreventsDuplicateInsertion() throws {
        let suiteName = "com.wsmao.vriting.ios.tests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = UserDefaultsAppGroupHandoffStore(userDefaults: defaults)
        let token = PendingInsertionToken(
            structuredOutput: "Inserted once on iOS",
            promptPresetName: PromptPreset.builtInDefault.name
        )
        try store.saveSnapshot(HandoffSnapshot(pendingInsertion: token))

        XCTAssertEqual(store.consumePendingInsertion()?.structuredOutput, "Inserted once on iOS")
        XCTAssertNil(store.consumePendingInsertion())
    }

    func testHostAndKeyboardHandoffRoundTripOnSimulator() throws {
        final class RecordingProxy: TextDocumentInserting {
            var texts: [String] = []
            func insertText(_ text: String) { texts.append(text) }
            func deleteBackward() {}
        }
        final class RecordingOpener: URLOpening {
            var opened: [URL] = []
            func open(_ url: URL) -> Bool {
                opened.append(url)
                return true
            }
        }
        final class NoOpNotifier: CrossProcessNotifying {
            func postNotification() {}
            func startObserving(_ handler: @escaping @MainActor () -> Void) {}
            func stopObserving() {}
        }

        let suiteName = "com.wsmao.vriting.ios.roundtrip.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let store = UserDefaultsAppGroupHandoffStore(userDefaults: defaults)
        let host = HostHandoffCoordinator(handoffStore: store, notifier: NoOpNotifier(), incomingNotifier: NoOpNotifier())
        let opener = RecordingOpener()
        let keyboard = KeyboardHandoffCoordinator(
            handoffStore: store,
            urlOpener: opener,
            notifier: NoOpNotifier(),
            outgoingNotifier: NoOpNotifier(),
            hasFullAccessProvider: { true }
        )

        XCTAssertTrue(store.hasConfirmedKeyboardFullAccess)

        let customPrompt = PromptPreset(name: "Mobile Reply", instructions: "Reply briefly.")
        host.publishSnapshot(
            sessionState: .idle,
            activePrompt: customPrompt,
            prompts: [.builtInDefault, customPrompt],
            historyEntries: []
        )

        keyboard.refresh()
        XCTAssertTrue(keyboard.triggerDictation())
        XCTAssertEqual(opener.opened.count, 1)
        XCTAssertEqual(VritingDeepLink.parse(opener.opened[0]), .dictate(presetID: customPrompt.id, source: "keyboard"))

        host.queuePendingInsertion(
            structuredOutput: "Delivered to iOS text field",
            activePrompt: customPrompt,
            prompts: [.builtInDefault, customPrompt],
            historyEntries: []
        )

        let proxy = RecordingProxy()
        XCTAssertTrue(keyboard.handleKeyboardWillAppear(documentProxy: proxy))
        XCTAssertFalse(keyboard.handleKeyboardWillAppear(documentProxy: proxy))
        XCTAssertEqual(proxy.texts, ["Delivered to iOS text field"])
    }
}
