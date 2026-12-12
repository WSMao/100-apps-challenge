import AppKit
import CoreKit
import Foundation

@MainActor
public final class MenuBarController: NSObject {
    private let statusItem: NSStatusItem
    private let appModel: VritingAppModel
    private let onOpenMainWindow: () -> Void
    private let onQuit: () -> Void
    private var lastPresentation: MenuBarStatusPresentation?
    private var lastActivePromptID: UUID?
    private var lastTargetLanguage: TranslationTargetLanguage?

    public init(
        appModel: VritingAppModel,
        onOpenMainWindow: @escaping () -> Void,
        onQuit: @escaping () -> Void
    ) {
        self.statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        self.appModel = appModel
        self.onOpenMainWindow = onOpenMainWindow
        self.onQuit = onQuit
        super.init()

        updatePresentation(for: appModel.sessionState)
        rebuildMenu()
    }

    public func updatePresentation(for state: DictationSessionState) {
        let presentation = MenuBarStatusPresentation(state: state)
        let activePromptID = appModel.activePrompt.id
        let targetLanguage = appModel.preferences.translationTargetLanguage
        if presentation == lastPresentation && activePromptID == lastActivePromptID && targetLanguage == lastTargetLanguage {
            return
        }
        lastPresentation = presentation
        lastActivePromptID = activePromptID
        lastTargetLanguage = targetLanguage

        if let button = statusItem.button {
            let config = NSImage.SymbolConfiguration(pointSize: 14, weight: .medium)
            if let image = NSImage(systemSymbolName: presentation.symbolName, accessibilityDescription: "Vriting — \(presentation.statusTitle)")?.withSymbolConfiguration(config) {
                image.isTemplate = !presentation.isHighlighted
                button.image = image
            }
            if case .recording = state {
                button.contentTintColor = .systemRed
            } else if case .failed = state {
                button.contentTintColor = .systemOrange
            } else {
                button.contentTintColor = nil
            }
            button.toolTip = "Vriting: \(presentation.statusTitle)"
        }

        rebuildMenu()
    }

    public func rebuildMenu() {
        let presentation = appModel.menuBarPresentation
        let menu = NSMenu()

        let statusHeader = NSMenuItem(title: "Status: \(presentation.statusTitle)", action: nil, keyEquivalent: "")
        statusHeader.isEnabled = false
        menu.addItem(statusHeader)

        let shortcutHint = appModel.preferences.globalShortcut.displayLabel
        let toggleItem = NSMenuItem(
            title: "\(presentation.primaryActionTitle) (\(shortcutHint))",
            action: #selector(handleToggleDictation),
            keyEquivalent: ""
        )
        toggleItem.target = self
        toggleItem.isEnabled = !appModel.sessionState.isProcessing
        menu.addItem(toggleItem)

        if presentation.canCancel {
            let cancelItem = NSMenuItem(
                title: "Cancel Dictation Session (Esc)",
                action: #selector(handleCancelDictation),
                keyEquivalent: ""
            )
            cancelItem.target = self
            menu.addItem(cancelItem)
        }

        menu.addItem(.separator())

        // Active Prompt submenu
        let promptRoot = NSMenuItem(
            title: "Active Prompt: \(appModel.activePrompt.name)",
            action: nil,
            keyEquivalent: ""
        )
        let promptSubmenu = NSMenu()
        for preset in appModel.promptPresets {
            let item = NSMenuItem(
                title: preset.name,
                action: #selector(handleSelectPrompt(_:)),
                keyEquivalent: ""
            )
            item.target = self
            item.representedObject = preset.id
            item.state = preset.id == appModel.activePrompt.id ? .on : .off
            promptSubmenu.addItem(item)
        }
        promptRoot.submenu = promptSubmenu
        menu.addItem(promptRoot)

        // Translation Target Language submenu
        let languageRoot = NSMenuItem(
            title: "Translate Target: \(appModel.preferences.translationTargetLanguage.displayName)",
            action: nil,
            keyEquivalent: ""
        )
        let languageSubmenu = NSMenu()
        for language in TranslationTargetLanguage.allCases {
            let item = NSMenuItem(
                title: language.displayName,
                action: #selector(handleSelectLanguage(_:)),
                keyEquivalent: ""
            )
            item.target = self
            item.representedObject = language.rawValue
            item.state = language == appModel.preferences.translationTargetLanguage ? .on : .off
            languageSubmenu.addItem(item)
        }
        languageRoot.submenu = languageSubmenu
        menu.addItem(languageRoot)

        menu.addItem(.separator())

        let openItem = NSMenuItem(
            title: "Open Vriting (History & Settings)",
            action: #selector(handleOpenMainWindow),
            keyEquivalent: ","
        )
        openItem.target = self
        menu.addItem(openItem)

        let quitItem = NSMenuItem(
            title: "Quit Vriting",
            action: #selector(handleQuit),
            keyEquivalent: "q"
        )
        quitItem.target = self
        menu.addItem(quitItem)

        statusItem.menu = menu
    }

    @objc private func handleToggleDictation() {
        Task { @MainActor in
            await appModel.toggleDictationSession()
        }
    }

    @objc private func handleCancelDictation() {
        Task { @MainActor in
            await appModel.cancelDictationSession()
        }
    }

    @objc private func handleSelectPrompt(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? UUID else { return }
        appModel.selectActivePrompt(id: id)
        rebuildMenu()
    }

    @objc private func handleSelectLanguage(_ sender: NSMenuItem) {
        guard let rawValue = sender.representedObject as? String,
              let language = TranslationTargetLanguage(rawValue: rawValue)
        else {
            return
        }
        appModel.updateTranslationTargetLanguage(language)
    }

    @objc private func handleOpenMainWindow() {
        onOpenMainWindow()
    }

    @objc private func handleQuit() {
        onQuit()
    }
}
