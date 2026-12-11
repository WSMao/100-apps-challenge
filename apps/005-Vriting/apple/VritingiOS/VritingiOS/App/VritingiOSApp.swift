import CoreKit
import SwiftUI
import UIKit

@MainActor
private final class IOSBackgroundTaskExecutor: BackgroundTaskExecuting {
    private var activeTasks: [Int: UIBackgroundTaskIdentifier] = [:]
    private var nextID = 1

    func beginTask(named name: String, onExpiration: @escaping @MainActor () -> Void) -> Int {
        let localID = nextID
        nextID += 1
        let identifier = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in
            Task { @MainActor [weak self] in
                onExpiration()
                self?.endTask(localID)
            }
        }
        if identifier != .invalid {
            activeTasks[localID] = identifier
        }
        return localID
    }

    func endTask(_ identifier: Int) {
        guard let bgTask = activeTasks.removeValue(forKey: identifier), bgTask != .invalid else {
            return
        }
        UIApplication.shared.endBackgroundTask(bgTask)
    }
}

@MainActor
private enum VritingiOSBootstrap {
    static func makeAppModel() -> VritingiOSAppModel {
        let runtime = VritingRuntimeConfiguration.resolve()
        let clipboard = IOSClipboardAdapter()
        let permissions = IOSPermissionsProvider()
        let audioCapture = AVAudioEngineCaptureService()
        let audioPlayer = AVAudioPlayerService()
        let geminiClient = GeminiClient(configuration: runtime.gemini)
        let handoffCoordinator = HostHandoffCoordinator(
            handoffStore: UserDefaultsAppGroupHandoffStore(appGroupIdentifier: VritingAppGroup.defaultIdentifier)
        )

        do {
            let (repository, audioFileStore) = try makeStorageStack()
            let model = try VritingiOSAppModel(
                audioCapture: audioCapture,
                generator: geminiClient,
                repository: repository,
                audioFileStore: audioFileStore,
                clipboard: clipboard,
                audioPlayer: audioPlayer,
                permissionsChecker: permissions,
                handoffCoordinator: handoffCoordinator,
                backgroundStandby: audioCapture,
                backgroundTaskExecutor: IOSBackgroundTaskExecutor(),
                isAPIKeyConfigured: runtime.gemini.isConfigured,
                autoDismissNanoseconds: 1_800_000_000
            )
            audioCapture.onInterruption = { [weak model] in
                model?.handleAudioInterruption()
            }
            return model
        } catch {
            fatalError("Failed to initialize VritingiOSAppModel: \(error)")
        }
    }

    private static func makeStorageStack() throws -> (VritingStorageRepository, FailedAudioStoring) {
        if let containerURL = try? VritingAppGroup.resolveContainerURL(identifier: VritingAppGroup.defaultIdentifier),
           let audioStore = try? AudioFileStore(baseDirectory: AudioFileStore.failedAudioDirectory(inContainerURL: containerURL)),
           let repo = try? SwiftDataStorageRepository.onDisk(inContainerURL: containerURL, audioFileStore: audioStore) {
            return (repo, audioStore)
        }

        // Graceful fallback when running unsigned on iOS Simulator without App Group provisioning
        let fallbackAudioDir = (try? AudioFileStore.defaultApplicationSupportDirectory())
            ?? FileManager.default.temporaryDirectory.appendingPathComponent("VritingFailedAudio", isDirectory: true)
        let audioStore = try AudioFileStore(baseDirectory: fallbackAudioDir)

        if let onDiskRepo = try? SwiftDataStorageRepository.onDisk(audioFileStore: audioStore) {
            return (onDiskRepo, audioStore)
        }
        return (try SwiftDataStorageRepository.inMemory(audioFileStore: audioStore), audioStore)
    }
}

@main
struct VritingiOSApp: App {
    @StateObject private var model: VritingiOSAppModel
    @Environment(\.scenePhase) private var scenePhase

    init() {
        _model = StateObject(wrappedValue: VritingiOSBootstrap.makeAppModel())
    }

    var body: some Scene {
        WindowGroup {
            ContentTabView(model: model)
                .onOpenURL { url in
                    Task {
                        _ = await model.handleIncomingURL(url)
                    }
                }
                .onChange(of: scenePhase) { _, newPhase in
                    switch newPhase {
                    case .active:
                        model.refreshPermissions()
                        model.syncActivePromptFromExtensionIfNeeded()
                        model.clearReturnPromptIfConsumed()
                        model.reloadHistory()
                        model.publishHandoffSnapshot()
                    case .background:
                        if model.sessionState.isRecording,
                           !model.isBackgroundMicReady,
                           !model.isExtensionTriggeredSession {
                            Task {
                                await model.cancelDictation()
                            }
                        } else {
                            model.publishHandoffSnapshot()
                        }
                    case .inactive:
                        break
                    @unknown default:
                        break
                    }
                }
        }
    }
}
