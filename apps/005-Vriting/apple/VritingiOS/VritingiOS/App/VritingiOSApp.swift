import CoreKit
import ObjectiveC.runtime
import SwiftUI
import UIKit

@MainActor
private final class IOSPreviousAppReturner: PreviousAppReturning {
    @discardableResult
    func returnToPreviousApp() -> Bool {
        #if DEBUG
        let scenes = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .filter { $0.activationState == .foregroundActive || $0.activationState == .foregroundInactive }

        var candidates: [AnyObject] = [UIApplication.shared]
        candidates.append(contentsOf: scenes)
        for scene in scenes {
            if let statusBarManager = scene.statusBarManager {
                candidates.append(statusBarManager)
            }
        }

        for candidate in candidates {
            if let action = findSystemNavigationAction(on: candidate, scenes: scenes) {
                let invoked = invokeNavigationAction(action)
                print("[VritingAutoReturn] Found action on \(type(of: candidate)), invoked=\(invoked)")
                if invoked {
                    return true
                }
            }
        }

        print("[VritingAutoReturn] No _systemNavigationAction found across \(candidates.count) candidate(s) (scenes=\(scenes.count))")
        return false
        #else
        return false
        #endif
    }

    #if DEBUG
    private func findSystemNavigationAction(on holder: AnyObject, scenes: [UIWindowScene]) -> NSObject? {
        let getterSelector = NSSelectorFromString("_systemNavigationAction")
        if holder.responds(to: getterSelector),
           let action = holder.perform(getterSelector)?.takeUnretainedValue() as? NSObject {
            return action
        }

        let forSceneSelector = NSSelectorFromString("_systemNavigationActionForScene:")
        if holder === UIApplication.shared, holder.responds(to: forSceneSelector) {
            for scene in scenes {
                if let action = holder.perform(forSceneSelector, with: scene)?.takeUnretainedValue() as? NSObject {
                    return action
                }
            }
        }

        var currentClass: AnyClass? = type(of: holder)
        while let cls = currentClass {
            if let ivar = class_getInstanceVariable(cls, "_systemNavigationAction"),
               let encodingPtr = ivar_getTypeEncoding(ivar),
               String(cString: encodingPtr).hasPrefix("@"),
               let action = object_getIvar(holder, ivar) as? NSObject {
                return action
            }
            currentClass = class_getSuperclass(cls)
        }
        return nil
    }

    private func invokeNavigationAction(_ action: NSObject) -> Bool {
        let destinationsSelector = NSSelectorFromString("destinations")
        let sendResponseSelector = NSSelectorFromString("sendResponseForDestination:")
        guard action.responds(to: destinationsSelector),
              action.responds(to: sendResponseSelector),
              let destinations = action.perform(destinationsSelector)?.takeUnretainedValue() as? [NSNumber],
              let firstDestination = destinations.first?.uintValue,
              let method = class_getMethodImplementation(type(of: action), sendResponseSelector)
        else {
            print("[VritingAutoReturn] Action \(type(of: action)) missing destinations or sendResponseForDestination:")
            return false
        }

        typealias SendResponseFunc = @convention(c) (AnyObject, Selector, UInt) -> ObjCBool
        let sendResponse = unsafeBitCast(method, to: SendResponseFunc.self)
        return sendResponse(action, sendResponseSelector, firstDestination).boolValue
    }
    #endif
}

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
            handoffStore: AppGroupHandoffStoreFactory.makeDefault(appGroupIdentifier: VritingAppGroup.defaultIdentifier)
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
                previousAppReturner: IOSPreviousAppReturner(),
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
                .onReceive(NotificationCenter.default.publisher(for: UIApplication.willTerminateNotification)) { _ in
                    model.disableBackgroundMicStandby()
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
