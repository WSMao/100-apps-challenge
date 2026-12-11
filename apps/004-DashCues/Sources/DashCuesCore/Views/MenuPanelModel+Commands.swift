import Foundation

/// Slash-command behaviour of the menu panel: command list, /window and the /apps picker.
extension MenuPanelModel {
    var isCommandMode: Bool { SlashCommandParser.isCommandMode(filter.pendingText) }

    var commandMatches: [SlashCommand] { SlashCommandParser.matches(for: filter.pendingText) }

    /// Apps the /apps picker offers: none once an App chip exists; otherwise every App narrowed by the
    /// typed text and by the keyword chips (an App must match each keyword by name or content).
    var pickerApplications: [ShortcutApplication] {
        guard isAppsPickerActive, filter.appID == nil else { return [] }
        let text = filter.pendingText.trimmingCharacters(in: .whitespacesAndNewlines)
        let keywords: [String] = filter.chips.compactMap {
            if case .keyword(let word) = $0 { return word }
            return nil
        }
        return (store.pinnedApplications + store.otherApplications).filter { app in
            (text.isEmpty || app.name.localizedCaseInsensitiveContains(text))
                && keywords.allSatisfy { word in
                    app.name.localizedCaseInsensitiveContains(word)
                        || !store.searchAllSheets(query: word, in: app).isEmpty
                }
        }
    }

    func runCommand(_ command: SlashCommand) {
        switch command {
        case .window:
            let (appID, sheetID) = (filter.appID, filter.sheetID)
            onClose()
            onOpenWindow(appID, sheetID)
        case .apps:
            setPendingText("")
            isAppsPickerActive = true
            pickerHighlightID = pickerApplications.first?.id
        case .sort, .view, .settings:
            setPendingText("")
            overlay.open(command == .sort ? .sort : (command == .view ? .view : .settings))
        case .pin:
            pinCurrentFilter()
        }
    }

    /// `/pin` and ⌘P: closes the panel and pins the chips; with no chips nothing is created and a hint shows.
    @discardableResult
    func pinCurrentFilter() -> Bool {
        guard let pinned = PinnedFilter(chips: filter.chips) else {
            setPendingText("")
            pinHint = "請先選擇 App 或加入篩選,再釘選"
            return false
        }
        onClose()
        onPin(pinned)
        return true
    }

    func textChangedForCommands() {
        commandHighlight = SlashCommandParser.clampedIndex(0, count: commandMatches.count)
        if isCommandMode { isAppsPickerActive = false }
        if isAppsPickerActive { pickerHighlightID = pickerApplications.first?.id }
    }

    func handleCommandKey(_ keyCode: UInt16) -> CommandKeyResult {
        if isCommandMode {
            let matches = commandMatches
            switch keyCode {
            case PanelKey.downArrow:
                commandHighlight = SlashCommandParser.clampedIndex(commandHighlight + 1, count: matches.count)
                return .handled
            case PanelKey.upArrow:
                commandHighlight = SlashCommandParser.clampedIndex(commandHighlight - 1, count: matches.count)
                return .handled
            case PanelKey.returnKey, PanelKey.keypadEnter:
                let index = SlashCommandParser.clampedIndex(commandHighlight, count: matches.count)
                if matches.indices.contains(index) { runCommand(matches[index]) }
                return .handled
            default: return .passThrough
            }
        }
        if isAppsPickerActive {
            let ids = pickerApplications.map(\.id)
            func move(_ delta: Int) -> CommandKeyResult {
                guard !ids.isEmpty else { return .handled }
                let current = pickerHighlightID.flatMap { ids.firstIndex(of: $0) } ?? 0
                pickerHighlightID = ids[SlashCommandParser.clampedIndex(current + delta, count: ids.count)]
                return .handled
            }
            switch keyCode {
            case PanelKey.downArrow: return move(max(pickerColumns, 1))
            case PanelKey.upArrow: return move(-max(pickerColumns, 1))
            case PanelKey.rightArrow: return move(1)
            case PanelKey.leftArrow: return move(-1)
            case PanelKey.returnKey, PanelKey.keypadEnter:
                if let id = pickerHighlightID, ids.contains(id) { selectApp(id) }
                return .handled
            case PanelKey.escape:
                isAppsPickerActive = false
                return .handled
            default: return .passThrough
            }
        }
        return .passThrough
    }
}
