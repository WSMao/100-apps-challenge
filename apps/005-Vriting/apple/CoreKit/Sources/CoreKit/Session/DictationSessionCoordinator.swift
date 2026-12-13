import Foundation

@MainActor
public final class DictationSessionCoordinator {
    public private(set) var state: DictationSessionState = .idle {
        didSet {
            onStateChange?(state)
        }
    }

    public var onStateChange: ((DictationSessionState) -> Void)?
    public var onHistoryDidChange: (() -> Void)?
    public var onPreferencesDidChange: ((UserPreferences) -> Void)?
    public var onAskAIResult: ((AskAIResult) -> Void)?

    private let audioCapture: AudioCapturing
    private let generator: StructuredOutputGenerating
    private let targetInserter: TargetInserting
    private let repository: VritingStorageRepository
    private let audioFileStore: FailedAudioStoring
    private let autoDismissNanoseconds: UInt64

    private var autoDismissTask: Task<Void, Never>?
    private var currentActivePrompt: PromptPreset

    public init(
        audioCapture: AudioCapturing,
        generator: StructuredOutputGenerating,
        targetInserter: TargetInserting,
        repository: VritingStorageRepository,
        audioFileStore: FailedAudioStoring,
        autoDismissNanoseconds: UInt64 = 1_600_000_000
    ) throws {
        self.audioCapture = audioCapture
        self.generator = generator
        self.targetInserter = targetInserter
        self.repository = repository
        self.audioFileStore = audioFileStore
        self.autoDismissNanoseconds = autoDismissNanoseconds
        self.currentActivePrompt = try Self.resolveActivePrompt(repository: repository)
    }

    public func toggleDictationSession(mode: SessionMode = .dictate) async {
        switch state {
        case .idle, .completed, .noSpeechDetected, .failed:
            await startRecording(mode: mode)
        case .recording:
            await stopAndProcess()
        case .processing:
            // Ignore toggle while an AI request is already in flight
            break
        }
    }

    public func stopActiveSession() async {
        if case .recording = state {
            await stopAndProcess()
        }
    }

    public func cancelDictationSession() async {
        autoDismissTask?.cancel()
        autoDismissTask = nil

        switch state {
        case .recording:
            await audioCapture.cancelCapture()
            state = .idle
        case .completed, .noSpeechDetected, .failed:
            state = .idle
        case .idle, .processing:
            break
        }
    }

    public func selectActivePrompt(id: UUID) throws {
        let presets = try repository.fetchPromptPresets()
        guard let selected = presets.first(where: { $0.id == id }) else {
            throw StorageRepositoryError.presetNotFound(id)
        }

        var prefs = try repository.loadPreferences()
        prefs.activePromptID = selected.id
        try repository.savePreferences(prefs)

        currentActivePrompt = selected
        onPreferencesDidChange?(prefs)

        if case let .recording(level, _, mode) = state {
            state = .recording(audioLevel: level, activePrompt: selected, mode: mode)
        }
    }

    public func selectTranslationTargetLanguage(_ language: TranslationTargetLanguage) throws {
        var prefs = try repository.loadPreferences()
        prefs.translationTargetLanguage = language
        try repository.savePreferences(prefs)
        onPreferencesDidChange?(prefs)
    }

    public func refreshActivePromptFromStorage() {
        if let resolved = try? Self.resolveActivePrompt(repository: repository) {
            currentActivePrompt = resolved
            if case let .recording(level, _, mode) = state {
                state = .recording(audioLevel: level, activePrompt: resolved, mode: mode)
            }
        }
    }

    public func retryFailedEntry(id: UUID, deliverViaTargetInsertion: Bool) async {
        autoDismissTask?.cancel()
        autoDismissTask = nil

        guard let entry = try? repository.fetchHistoryEntry(id: id),
              let audioURL = entry.failedAudioFileURL,
              let mimeType = entry.failedAudioMimeType
        else {
            return
        }

        let prefs = (try? repository.loadPreferences()) ?? UserPreferences()
        let presets = (try? repository.fetchPromptPresets()) ?? [.builtInDefault]
        let prompt = presets.first(where: { $0.id == prefs.activePromptID })
            ?? presets.first(where: { $0.id == entry.promptPresetID })
            ?? .builtInDefault

        if deliverViaTargetInsertion {
            state = .processing(activePrompt: prompt, mode: entry.sessionMode)
        }

        let audio: CapturedAudio
        do {
            audio = try audioFileStore.loadAudio(at: audioURL, mimeType: mimeType)
        } catch {
            let message = "Failed to load saved audio: \(error.localizedDescription)"
            _ = try? repository.updateFailedHistoryEntryError(id: id, errorMessage: message)
            onHistoryDidChange?()
            if deliverViaTargetInsertion {
                state = .failed(historyEntryID: id, errorMessage: message)
            }
            return
        }

        let dictionaryEntries = (try? repository.fetchDictionaryEntries()) ?? []
        let resolvedTranslationLanguage: TranslationTargetLanguage =
            entry.translationTargetLanguage ?? prefs.translationTargetLanguage

        do {
            if entry.sessionMode == .askAI {
                let result = try await generator.generateAskAI(
                    audio: audio,
                    modelID: prefs.modelID,
                    dictionaryEntries: dictionaryEntries
                )

                if PromptAssembler.isNoSpeechOutput(result.answer) {
                    let message = "No speech detected in saved audio."
                    _ = try? repository.updateFailedHistoryEntryError(id: id, errorMessage: message)
                    onHistoryDidChange?()
                    if deliverViaTargetInsertion {
                        state = .failed(historyEntryID: id, errorMessage: message)
                    }
                    return
                }

                _ = try repository.promoteFailedHistoryEntry(
                    id: id,
                    structuredOutput: result.answer,
                    deliveryMode: nil,
                    promptPresetID: nil,
                    promptPresetName: SessionMode.askAI.displayName,
                    targetLanguage: prefs.targetLanguage,
                    modelID: prefs.modelID,
                    askAIQuestion: result.question
                )
                onHistoryDidChange?()
                onAskAIResult?(result)

                if deliverViaTargetInsertion {
                    state = .idle
                } else if case let .failed(shownID, _) = state, shownID == id {
                    state = .idle
                }
                return
            }

            let output = try await generator.generateStructuredOutput(
                audio: audio,
                preset: prompt,
                targetLanguage: prefs.targetLanguage,
                modelID: prefs.modelID,
                mode: entry.sessionMode,
                translationTargetLanguage: resolvedTranslationLanguage,
                dictionaryEntries: dictionaryEntries
            )

            if PromptAssembler.isNoSpeechOutput(output) {
                let message = "No speech detected in saved audio."
                _ = try? repository.updateFailedHistoryEntryError(id: id, errorMessage: message)
                onHistoryDidChange?()
                if deliverViaTargetInsertion {
                    state = .failed(historyEntryID: id, errorMessage: message)
                }
                return
            }

            let deliveryMode: DeliveryMode?
            if deliverViaTargetInsertion {
                deliveryMode = await targetInserter.deliver(
                    structuredOutput: output,
                    restorePreviousClipboard: prefs.restorePreviousClipboard
                )
            } else {
                deliveryMode = nil
            }

            _ = try repository.promoteFailedHistoryEntry(
                id: id,
                structuredOutput: output,
                deliveryMode: deliveryMode,
                promptPresetID: entry.sessionMode == .dictate ? prompt.id : nil,
                promptPresetName: entry.sessionMode == .dictate ? prompt.name : entry.sessionMode.displayName,
                targetLanguage: prefs.targetLanguage,
                modelID: prefs.modelID,
                askAIQuestion: nil
            )
            onHistoryDidChange?()

            if let deliveryMode {
                state = .completed(deliveryMode: deliveryMode, structuredOutput: output)
                await completeAutoDismiss()
            } else if case let .failed(shownID, _) = state, shownID == id {
                state = .idle
            }
        } catch {
            let message = error.localizedDescription
            _ = try? repository.updateFailedHistoryEntryError(id: id, errorMessage: message)
            onHistoryDidChange?()
            if deliverViaTargetInsertion {
                state = .failed(historyEntryID: id, errorMessage: message)
            }
        }
    }

    // MARK: - Private Flow

    private func startRecording(mode: SessionMode) async {
        autoDismissTask?.cancel()
        autoDismissTask = nil

        let prompt = (try? Self.resolveActivePrompt(repository: repository)) ?? .builtInDefault
        currentActivePrompt = prompt

        do {
            try audioCapture.startCapture { [weak self] level in
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    if case let .recording(_, activePrompt, activeMode) = self.state {
                        self.state = .recording(audioLevel: level, activePrompt: activePrompt, mode: activeMode)
                    }
                }
            }
            state = .recording(audioLevel: 0, activePrompt: prompt, mode: mode)
        } catch {
            state = .failed(historyEntryID: nil, errorMessage: error.localizedDescription)
        }
    }

    private func stopAndProcess() async {
        let activePrompt: PromptPreset
        let activeMode: SessionMode
        if case let .recording(_, prompt, mode) = state {
            activePrompt = prompt
            activeMode = mode
        } else {
            activePrompt = currentActivePrompt
            activeMode = .dictate
        }

        let prefs = (try? repository.loadPreferences()) ?? UserPreferences()

        // Transition immediately before awaiting stopCapture to prevent double-tap re-entrancy.
        state = .processing(activePrompt: activePrompt, mode: activeMode)

        let audio: CapturedAudio
        do {
            audio = try await audioCapture.stopCapture()
        } catch AudioCaptureError.noSpeechDetected, AudioCaptureError.emptyAudio {
            state = .noSpeechDetected
            await completeAutoDismiss()
            return
        } catch {
            state = .failed(historyEntryID: nil, errorMessage: error.localizedDescription)
            return
        }

        let dictionaryEntries = (try? repository.fetchDictionaryEntries()) ?? []

        do {
            if activeMode == .askAI {
                let result = try await generator.generateAskAI(
                    audio: audio,
                    modelID: prefs.modelID,
                    dictionaryEntries: dictionaryEntries
                )

                if PromptAssembler.isNoSpeechOutput(result.answer) {
                    state = .noSpeechDetected
                    await completeAutoDismiss()
                    return
                }

                let entry = HistoryEntry.completed(
                    promptPresetID: nil,
                    promptPresetName: SessionMode.askAI.displayName,
                    targetLanguage: prefs.targetLanguage,
                    modelID: prefs.modelID,
                    structuredOutput: result.answer,
                    deliveryMode: nil,
                    sessionMode: .askAI,
                    translationTargetLanguage: nil,
                    askAIQuestion: result.question
                )
                try? repository.saveHistoryEntry(entry)
                onHistoryDidChange?()
                onAskAIResult?(result)

                state = .idle
                return
            }

            let structuredOutput = try await generator.generateStructuredOutput(
                audio: audio,
                preset: activePrompt,
                targetLanguage: prefs.targetLanguage,
                modelID: prefs.modelID,
                mode: activeMode,
                translationTargetLanguage: prefs.translationTargetLanguage,
                dictionaryEntries: dictionaryEntries
            )

            if PromptAssembler.isNoSpeechOutput(structuredOutput) {
                state = .noSpeechDetected
                await completeAutoDismiss()
                return
            }

            let deliveryMode = await targetInserter.deliver(
                structuredOutput: structuredOutput,
                restorePreviousClipboard: prefs.restorePreviousClipboard
            )

            let entry = HistoryEntry.completed(
                promptPresetID: activeMode == .dictate ? activePrompt.id : nil,
                promptPresetName: activeMode == .dictate ? activePrompt.name : activeMode.displayName,
                targetLanguage: prefs.targetLanguage,
                modelID: prefs.modelID,
                structuredOutput: structuredOutput,
                deliveryMode: deliveryMode,
                sessionMode: activeMode,
                translationTargetLanguage: activeMode == .translate ? prefs.translationTargetLanguage : nil
            )
            try? repository.saveHistoryEntry(entry)
            onHistoryDidChange?()

            state = .completed(deliveryMode: deliveryMode, structuredOutput: structuredOutput)
            await completeAutoDismiss()
        } catch {
            let entryID = UUID()
            let errorMessage = error.localizedDescription
            guard let fileURL = try? audioFileStore.persistAudio(audio, for: entryID) else {
                state = .failed(
                    historyEntryID: nil,
                    errorMessage: "\(errorMessage) (failed to save raw audio locally)"
                )
                return
            }

            let failedEntry = HistoryEntry.failed(
                id: entryID,
                promptPresetID: activeMode == .dictate ? activePrompt.id : nil,
                promptPresetName: activeMode == .dictate ? activePrompt.name : activeMode.displayName,
                targetLanguage: prefs.targetLanguage,
                modelID: prefs.modelID,
                audioFilePath: fileURL.path,
                audioMimeType: audio.mimeType,
                errorMessage: errorMessage,
                sessionMode: activeMode,
                translationTargetLanguage: activeMode == .translate ? prefs.translationTargetLanguage : nil
            )
            try? repository.saveHistoryEntry(failedEntry)
            onHistoryDidChange?()

            state = .failed(historyEntryID: entryID, errorMessage: errorMessage)
        }
    }

    private func completeAutoDismiss() async {
        if autoDismissNanoseconds == 0 {
            if case .completed = state {
                state = .idle
            } else if case .noSpeechDetected = state {
                state = .idle
            }
            return
        }

        let delay = autoDismissNanoseconds
        autoDismissTask?.cancel()
        autoDismissTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: delay)
            guard !Task.isCancelled, let self else { return }
            if case .completed = self.state {
                self.state = .idle
            } else if case .noSpeechDetected = self.state {
                self.state = .idle
            }
        }
    }

    private static func resolveActivePrompt(repository: VritingStorageRepository) throws -> PromptPreset {
        let prefs = try repository.loadPreferences()
        let presets = try repository.fetchPromptPresets()
        return presets.first(where: { $0.id == prefs.activePromptID })
            ?? presets.first(where: { $0.isBuiltIn })
            ?? .builtInDefault
    }
}
