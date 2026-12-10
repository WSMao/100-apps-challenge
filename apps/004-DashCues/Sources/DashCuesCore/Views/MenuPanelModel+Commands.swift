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
        case .sort, .view:
            setPendingText("")
            overlay.open(command == .sort ? .sort : .view)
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

    /// Returns nil when the key is not a command-mode / picker key.
    func handleCommandKey(_ keyCode: UInt16) -> Bool? {
        if isCommandMode {
            let matches = commandMatches
            switch keyCode {
            case 125: commandHighlight = SlashCommandParser.clampedIndex(commandHighlight + 1, count: matches.count); return true
            case 126: commandHighlight = SlashCommandParser.clampedIndex(commandHighlight - 1, count: matches.count); return true
            case 36, 76:
                let index = SlashCommandParser.clampedIndex(commandHighlight, count: matches.count)
                if matches.indices.contains(index) { runCommand(matches[index]) }
                return true
            default: return nil
            }
        }
        if isAppsPickerActive {
            let ids = pickerApplications.map(\.id)
            func move(_ delta: Int) -> Bool {
                guard !ids.isEmpty else { return true }
                let current = pickerHighlightID.flatMap { ids.firstIndex(of: $0) } ?? 0
                pickerHighlightID = ids[SlashCommandParser.clampedIndex(current + delta, count: ids.count)]
                return true
            }
            switch keyCode {
            case 125: return move(max(pickerColumns, 1))
            case 126: return move(-max(pickerColumns, 1))
            case 124: return move(1)
            case 123: return move(-1)
            case 36, 76:
                if let id = pickerHighlightID, ids.contains(id) { selectApp(id) }
                return true
            case 53:
                isAppsPickerActive = false
                return true
            default: return nil
            }
        }
        return nil
    }
}
