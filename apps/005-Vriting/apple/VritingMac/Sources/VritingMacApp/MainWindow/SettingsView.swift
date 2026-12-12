import CoreKit
import SwiftUI

public struct SettingsView: View {
    @ObservedObject private var appModel: VritingAppModel
    @State private var modelIDDraft: String = ""
    @State private var editingPreset: PromptPreset?
    @State private var isCreatingPreset = false

    private static let suggestedModels = [
        "gemini-4-hydrogen",
        "gemini-3.5-flash-lite",
        "gemini-4-neon"
    ]

    public init(appModel: VritingAppModel) {
        self.appModel = appModel
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                sessionModesSection
                systemPermissionsSection
                targetInsertionSection
                aiPipelineSection
                promptPresetsSection
            }
            .padding(20)
        }
        .onAppear {
            modelIDDraft = appModel.preferences.modelID
            refreshPermissions()
        }
        .sheet(isPresented: $isCreatingPreset) {
            PromptPresetEditorSheet(existingPreset: nil) { name, instructions in
                _ = try appModel.savePromptPreset(id: nil, name: name, instructions: instructions)
            }
        }
        .sheet(item: $editingPreset) { preset in
            PromptPresetEditorSheet(existingPreset: preset) { name, instructions in
                _ = try appModel.savePromptPreset(id: preset.id, name: name, instructions: instructions)
            }
        }
    }

    private var usesFnShortcut: Bool {
        let shortcuts = [
            appModel.preferences.globalShortcut,
            appModel.preferences.translateShortcut,
            appModel.preferences.askAIShortcut
        ]
        return shortcuts.contains { shortcut in
            switch shortcut {
            case .fnKey:
                return true
            case let .modifierChord(modifiers):
                return modifiers.contains(.fn)
            case let .keyCombo(_, modifiers, _):
                return modifiers.contains(.fn)
            }
        }
    }

    private var sessionModesSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Session Modes & Shortcuts")
                    .font(.headline)
                Text("Press a mode's shortcut to start; press it again or tap Fn to stop and submit. Press Esc to cancel.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            // 1. Dictate Mode Card
            ModeSettingsCard(
                iconName: "mic.fill",
                title: "Dictate Mode",
                accentColor: Color(red: 96 / 255, green: 165 / 255, blue: 250 / 255),
                accessibilityID: "settings-mode-card-dictate"
            ) {
                ShortcutRecorderView(appModel: appModel, mode: .dictate)
            } content: {
                Text("Preserves your original spoken language and mixed-language phrasing (Traditional Chinese script convention for Chinese, no cross-language translation), applies the Active Prompt, and delivers via Target Insertion.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            // 2. Translate Mode Card
            ModeSettingsCard(
                iconName: "globe",
                title: "Translate Mode",
                accentColor: Color(red: 129 / 255, green: 140 / 255, blue: 248 / 255),
                accessibilityID: "settings-mode-card-translate"
            ) {
                ShortcutRecorderView(appModel: appModel, mode: .translate)
            } content: {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Translates speech from any language into your selected Translation Target Language and delivers via Target Insertion.")
                        .font(.caption)
                        .foregroundStyle(.secondary)

                    Divider()

                    HStack {
                        Text("Translation Target Language")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                        Spacer()
                        Picker("", selection: Binding(
                            get: { appModel.preferences.translationTargetLanguage },
                            set: { appModel.updateTranslationTargetLanguage($0) }
                        )) {
                            ForEach(TranslationTargetLanguage.allCases) { language in
                                Text(language.displayName).tag(language)
                            }
                        }
                        .labelsHidden()
                        .frame(width: 230)
                        .accessibilityIdentifier("settings-translation-target-language-picker")
                    }
                }
            }

            // 3. Ask AI Mode Card
            ModeSettingsCard(
                iconName: "sparkles",
                title: "Ask AI Mode",
                accentColor: Color(red: 52 / 255, green: 211 / 255, blue: 153 / 255),
                accessibilityID: "settings-mode-card-askAI"
            ) {
                ShortcutRecorderView(appModel: appModel, mode: .askAI)
            } content: {
                Text("Enables Google Search grounding by default and presents answers in the floating Answer Panel without triggering Target Insertion or overwriting your system clipboard.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            if usesFnShortcut && MacPermissionsChecker.isSystemFnKeyConflictLikely() {
                HStack(spacing: 8) {
                    Label("macOS Globe (Fn) key is not set to 'Do Nothing'", systemImage: "keyboard.badge.exclamationmark")
                        .font(.caption)
                        .foregroundStyle(.orange)
                    Spacer()
                    Button("Open Keyboard Settings") {
                        MacPermissionsChecker.openKeyboardSettings()
                    }
                    .controlSize(.small)
                }
                .padding(.top, 2)
            }
        }
    }

    private var systemPermissionsSection: some View {
        SettingsCard(title: "System Permissions") {
            VStack(alignment: .leading, spacing: 10) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Label(
                            appModel.isAccessibilityTrusted ? "Accessibility Granted" : "Accessibility Required",
                            systemImage: appModel.isAccessibilityTrusted ? "checkmark.circle.fill" : "exclamationmark.triangle.fill"
                        )
                        .foregroundStyle(appModel.isAccessibilityTrusted ? .green : .orange)
                        .font(.caption.weight(.medium))

                        Spacer()

                        Button("Refresh") {
                            refreshPermissions()
                        }
                        .controlSize(.small)
                        .accessibilityIdentifier("settings-refresh-permissions")

                        if !appModel.isAccessibilityTrusted {
                            Button("Request / Open Settings") {
                                MacPermissionsChecker.promptAccessibilityPermission()
                                MacPermissionsChecker.openAccessibilitySettings()
                            }
                            .controlSize(.small)
                        }
                    }

                    if !appModel.isAccessibilityTrusted {
                        Text("If Vriting is already toggled ON in Accessibility (common after rebuilding with ad-hoc signing), select Vriting in System Settings, click − to remove it, then re-add Vriting.app.")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                }

                Divider()

                HStack {
                    Label(
                        appModel.isMicrophoneAuthorized ? "Microphone Granted" : "Microphone Permission Needed",
                        systemImage: appModel.isMicrophoneAuthorized ? "checkmark.circle.fill" : "mic.slash.fill"
                    )
                    .foregroundStyle(appModel.isMicrophoneAuthorized ? .green : .orange)
                    .font(.caption.weight(.medium))

                    Spacer()

                    if !appModel.isMicrophoneAuthorized {
                        Button("Grant Microphone") {
                            Task {
                                let granted = await MacPermissionsChecker.requestMicrophoneAccess()
                                appModel.isMicrophoneAuthorized = granted
                                if !granted {
                                    MacPermissionsChecker.openMicrophoneSettings()
                                }
                            }
                        }
                        .controlSize(.small)
                    }
                }
            }
        }
    }

    private var targetInsertionSection: some View {
        SettingsCard(title: "Target Insertion & Clipboard") {
            Toggle(
                isOn: Binding(
                    get: { appModel.preferences.restorePreviousClipboard },
                    set: { appModel.updateRestorePreviousClipboard($0) }
                )
            ) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Restore previous clipboard after pasting")
                        .font(.subheadline.weight(.medium))
                    Text("By default, Structured Output remains in your system clipboard after Target Insertion pastes at the cursor. Enable this to restore your prior clipboard contents instead.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            .accessibilityIdentifier("settings-restore-clipboard-toggle")
        }
    }

    private var aiPipelineSection: some View {
        SettingsCard(title: "AI Pipeline") {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Gemini Model ID")
                        .font(.subheadline.weight(.medium))

                    HStack(spacing: 8) {
                        TextField("gemini-4-hydrogen", text: $modelIDDraft)
                            .textFieldStyle(.roundedBorder)
                            .font(.system(.body, design: .monospaced))
                            .onSubmit {
                                appModel.updateModelID(modelIDDraft)
                            }
                            .accessibilityIdentifier("settings-model-id-field")

                        Button("Apply") {
                            appModel.updateModelID(modelIDDraft)
                        }
                        .disabled(modelIDDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || modelIDDraft == appModel.preferences.modelID)
                    }

                    HStack(spacing: 6) {
                        ForEach(Self.suggestedModels, id: \.self) { model in
                            Button(model) {
                                modelIDDraft = model
                                appModel.updateModelID(model)
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                            .tint(appModel.preferences.modelID == model ? .accentColor : .secondary)
                        }
                    }
                }

                Divider()

                HStack {
                    Label(
                        appModel.isAPIKeyConfigured ? "Build-time GEMINI_API_KEY configured" : "GEMINI_API_KEY missing (configure apple/Secrets.xcconfig)",
                        systemImage: appModel.isAPIKeyConfigured ? "checkmark.shield.fill" : "exclamationmark.shield.fill"
                    )
                    .font(.caption)
                    .foregroundStyle(appModel.isAPIKeyConfigured ? .green : .orange)
                    Spacer()
                }
            }
        }
    }

    private var promptPresetsSection: some View {
        SettingsCard(title: "Prompt Presets (Dictate Mode)") {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Text("Choose the Active Prompt or create custom presets for AI prompts, emails, and meeting notes.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button {
                        isCreatingPreset = true
                    } label: {
                        Label("New Preset", systemImage: "plus")
                    }
                    .controlSize(.small)
                    .accessibilityIdentifier("settings-new-preset-button")
                }

                ForEach(appModel.promptPresets) { preset in
                    let isActive = preset.id == appModel.activePrompt.id
                    HStack(alignment: .top, spacing: 10) {
                        Button {
                            appModel.selectActivePrompt(id: preset.id)
                        } label: {
                            Image(systemName: isActive ? "largecircle.fill.circle" : "circle")
                                .foregroundStyle(isActive ? Color.accentColor : .secondary)
                                .font(.body)
                        }
                        .buttonStyle(.plain)
                        .padding(.top, 2)
                        .help("Set as Active Prompt")

                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 6) {
                                Text(preset.name)
                                    .font(.subheadline.weight(.semibold))
                                if preset.isBuiltIn {
                                    Text("Built-in")
                                        .font(.caption2)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 1)
                                        .background(Capsule().fill(Color.secondary.opacity(0.18)))
                                }
                                if isActive {
                                    Text("Active")
                                        .font(.caption2.weight(.semibold))
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 1)
                                        .background(Capsule().fill(Color.accentColor.opacity(0.18)))
                                        .foregroundStyle(Color.accentColor)
                                }
                            }
                            Text(preset.instructions)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .lineLimit(2)
                        }

                        Spacer()

                        Button {
                            editingPreset = preset
                        } label: {
                            Image(systemName: "pencil")
                        }
                        .buttonStyle(.borderless)
                        .help("Edit Prompt Preset")

                        if !preset.isBuiltIn {
                            Button(role: .destructive) {
                                appModel.deletePromptPreset(id: preset.id)
                            } label: {
                                Image(systemName: "trash")
                                    .foregroundStyle(.red)
                            }
                            .buttonStyle(.borderless)
                            .help("Delete Prompt Preset")
                        }
                    }
                    .padding(10)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(isActive ? Color.accentColor.opacity(0.06) : Color(nsColor: .windowBackgroundColor).opacity(0.6))
                            .overlay(
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .strokeBorder(isActive ? Color.accentColor.opacity(0.35) : Color.secondary.opacity(0.15), lineWidth: 1)
                            )
                    )
                }
            }
        }
    }

    private func refreshPermissions() {
        appModel.isAccessibilityTrusted = MacPermissionsChecker.isAccessibilityTrusted()
        appModel.isMicrophoneAuthorized = MacPermissionsChecker.isMicrophoneAuthorized()
        appModel.onPermissionsRefreshed?()
    }
}

private struct ModeSettingsCard<Accessory: View, Content: View>: View {
    let iconName: String
    let title: String
    let accentColor: Color
    let accessibilityID: String
    @ViewBuilder let accessory: Accessory
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .center) {
                Label(title, systemImage: iconName)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(accentColor)
                Spacer()
                accessory
            }

            content
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 13)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: 11, style: .continuous)
                .fill(Color(nsColor: .controlBackgroundColor))
                .overlay(
                    RoundedRectangle(cornerRadius: 11, style: .continuous)
                        .strokeBorder(Color.secondary.opacity(0.16), lineWidth: 1)
                )
        )
        .accessibilityIdentifier(accessibilityID)
    }
}

private struct SettingsCard<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title)
                .font(.headline)

            content
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .fill(Color(nsColor: .controlBackgroundColor))
                        .overlay(
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .strokeBorder(Color.secondary.opacity(0.16), lineWidth: 1)
                        )
                )
        }
    }
}
