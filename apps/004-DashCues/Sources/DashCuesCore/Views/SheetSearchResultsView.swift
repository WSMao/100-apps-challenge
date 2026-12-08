import AppKit
import SwiftUI

enum SearchResultTarget: Equatable {
    case keyValue(cheatsheet: KeyValueCheatsheet, entry: KeyValueEntry)
    case shortcut(sheet: ShortcutSheet, item: ShortcutItem)

    var id: String {
        switch self {
        case .keyValue(_, let entry): return "kv-\(entry.id)"
        case .shortcut(_, let item): return "sc-\(item.id)"
        }
    }
}

@MainActor
final class SearchResultsCoordinator: ObservableObject {
    @Published var focusedIndex: Int = 0
    @Published var selectedColumn: KeyValueColumn = .key
    var getIsFocused: () -> Bool = { false }
    var setIsFocused: (Bool) -> Void = { _ in }
    var getTargetsCount: () -> Int = { 0 }
    var getTargetAtIndex: ((Int) -> SearchResultTarget?) = { _ in nil }
    var onExitToSearch: (() -> Void)?
    var onTriggerJump: ((Int) -> Void)?
    var onCopy: ((String, String) -> Void)?
    var onSelectSheetIndex: ((Int) -> Void)?

    private var keyMonitor: Any?

    func setupMonitor() {
        if keyMonitor == nil {
            keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
                guard let self, self.getIsFocused() else { return event }
                let flags = event.modifierFlags.intersection([.command, .option, .control, .shift])

                // Handle Cmd-C
                if flags == .command && event.charactersIgnoringModifiers?.lowercased() == "c" {
                    let count = self.getTargetsCount()
                    if count > 0, let target = self.getTargetAtIndex(self.focusedIndex) {
                        switch target {
                        case .keyValue(_, let entry):
                            let text = self.selectedColumn == .key ? entry.key : entry.value
                            let name = self.selectedColumn == .key ? "Key" : "Value"
                            self.onCopy?(text, name)
                        case .shortcut(_, let item):
                            let text = item.keys.joined(separator: " ")
                            self.onCopy?(text, "快捷鍵")
                        }
                    }
                    return nil
                }

                guard flags.isEmpty else { return event }

                if event.keyCode == 53 { // Esc
                    self.setIsFocused(false)
                    self.onExitToSearch?()
                    return nil
                }

                // Digits 1-9 for selecting sheet tabs
                if let chars = event.characters, chars.count == 1,
                   let digit = Int(chars), digit >= 1 && digit <= 9 {
                    self.onSelectSheetIndex?(digit - 1)
                    return nil
                }

                let count = self.getTargetsCount()
                guard count > 0 else {
                    if event.keyCode == 126 { // Up Arrow
                        self.setIsFocused(false)
                        self.onExitToSearch?()
                        return nil
                    }
                    return event
                }

                let currentTarget = self.getTargetAtIndex(self.focusedIndex)

                if event.keyCode == 125 { // Down Arrow
                    if self.focusedIndex + 1 < count {
                        self.focusedIndex += 1
                    }
                    return nil
                } else if event.keyCode == 126 { // Up Arrow
                    if self.focusedIndex > 0 {
                        self.focusedIndex -= 1
                    } else {
                        self.setIsFocused(false)
                        self.onExitToSearch?()
                    }
                    return nil
                } else if event.keyCode == 123 { // Left Arrow
                    if case .keyValue = currentTarget {
                        if self.selectedColumn == .value {
                            self.selectedColumn = .key
                        }
                        return nil
                    }
                    return nil
                } else if event.keyCode == 124 { // Right Arrow
                    if case .keyValue = currentTarget {
                        if self.selectedColumn == .key {
                            self.selectedColumn = .value
                        }
                        return nil
                    }
                    return nil
                } else if event.keyCode == 36 || event.keyCode == 76 { // Enter
                    self.onTriggerJump?(self.focusedIndex)
                    return nil
                }
                return event
            }
        }
    }

    func teardownMonitor() {
        if let keyMonitor {
            NSEvent.removeMonitor(keyMonitor)
            self.keyMonitor = nil
        }
    }
}

struct SheetSearchResultsView: View {
    let application: ShortcutApplication
    let query: String
    let store: ShortcutStore
    let clipboardWriter: (String) -> Bool
    var isFocused: Binding<Bool> = .constant(false)
    var onExitToSearch: (() -> Void)? = nil
    var onSelectSheetIndex: ((Int) -> Void)? = nil
    let onCopySuccess: (String) -> Void
    let onJumpToKeyValue: (KeyValueCheatsheet, KeyValueEntry) -> Void
    let onJumpToShortcut: (ShortcutSheet, ShortcutItem) -> Void

    @StateObject private var coordinator = SearchResultsCoordinator()
    @State private var copiedFieldToken: String?

    private var sections: [SheetSearchResultSection] {
        store.searchAllSheets(query: query, in: application)
    }

    private var allTargets: [SearchResultTarget] {
        var targets: [SearchResultTarget] = []
        for section in sections {
            if section.kind == .keyValue {
                for item in section.keyValueEntries {
                    targets.append(.keyValue(cheatsheet: item.cheatsheet, entry: item.entry))
                }
            } else {
                for pair in section.shortcuts {
                    targets.append(.shortcut(sheet: pair.sheet, item: pair.item))
                }
            }
        }
        return targets
    }

    var body: some View {
        let _ = syncCoordinator()
        Group {
            if sections.isEmpty {
                VStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.title2)
                        .foregroundStyle(.secondary)
                    Text("找不到符合的項目")
                        .font(.headline)
                    Text("請嘗試其他搜尋文字。")
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .accessibilityIdentifier("sheet.search-no-results")
                .background(identifiableView(identifier: "sheet.search-no-results"))
            } else {
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 18) {
                            ForEach(sections) { section in
                                sectionCard(for: section)
                            }
                        }
                        .padding(8)
                    }
                    .accessibilityIdentifier("sheet.search-results")
                    .background(identifiableView(identifier: "sheet.search-results"))
                    .onChange(of: coordinator.focusedIndex) { newIndex in
                        if allTargets.indices.contains(newIndex) {
                            withAnimation {
                                proxy.scrollTo(allTargets[newIndex].id, anchor: .center)
                            }
                        }
                    }
                }
            }
        }
        .frame(maxHeight: .infinity)
        .onAppear {
            syncCoordinator()
            coordinator.setupMonitor()
        }
        .onDisappear {
            coordinator.teardownMonitor()
        }
        .onChange(of: isFocused.wrappedValue) { focused in
            syncCoordinator()
            if focused {
                coordinator.focusedIndex = 0
                coordinator.selectedColumn = .key
            }
        }
    }

    private func syncCoordinator() {
        let focusedBinding = isFocused
        coordinator.getIsFocused = { focusedBinding.wrappedValue }
        coordinator.setIsFocused = { focusedBinding.wrappedValue = $0 }
        coordinator.getTargetsCount = { [self] in allTargets.count }
        coordinator.getTargetAtIndex = { [self] idx in
            let targets = allTargets
            return targets.indices.contains(idx) ? targets[idx] : nil
        }
        coordinator.onExitToSearch = onExitToSearch
        coordinator.onSelectSheetIndex = onSelectSheetIndex
        coordinator.onCopy = { [self] text, name in
            let targets = allTargets
            if targets.indices.contains(coordinator.focusedIndex) {
                let target = targets[coordinator.focusedIndex]
                switch target {
                case .keyValue(_, let entry):
                    let token = coordinator.selectedColumn == .key ? "\(entry.id)-key" : "\(entry.id)-val"
                    copyText(text, fieldName: name, token: token)
                case .shortcut:
                    copyText(text, fieldName: name, token: "shortcut-\(coordinator.focusedIndex)")
                }
            }
        }
        coordinator.onTriggerJump = { [self] idx in
            let targets = allTargets
            if targets.indices.contains(idx) {
                triggerJump(target: targets[idx])
            }
        }
    }

    private func triggerJump(target: SearchResultTarget) {
        switch target {
        case .keyValue(let cheatsheet, let entry):
            onJumpToKeyValue(cheatsheet, entry)
        case .shortcut(let sheet, let item):
            onJumpToShortcut(sheet, item)
        }
    }

    @ViewBuilder
    private func sectionCard(for section: SheetSearchResultSection) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            // Section Header
            HStack(spacing: 8) {
                Image(systemName: section.kind == .keyValue ? "list.bullet.rectangle" : "command")
                    .foregroundStyle(Color.accentColor)
                Text(section.sheetName)
                    .font(.headline)
                Text(section.kind == .keyValue ? "Key-Value" : "快捷鍵")
                    .font(.caption2)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Color.secondary.opacity(0.15), in: Capsule())
                    .foregroundStyle(.secondary)
                Spacer()
                let count = section.kind == .keyValue ? section.keyValueEntries.count : section.shortcuts.count
                Text("\(count) 個項目")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(Color(nsColor: .windowBackgroundColor))

            Divider()

            // Section Body
            if section.kind == .keyValue {
                keyValueSectionContent(section)
            } else {
                shortcutSectionContent(section)
            }
        }
        .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(nsColor: .separatorColor)))
        .accessibilityIdentifier("sheet.search-section.\(section.sheetID)")
        .background(identifiableView(identifier: "sheet.search-section.\(section.sheetID)"))
    }

    private func keyValueSectionContent(_ section: SheetSearchResultSection) -> some View {
        // Searching also matches tags, so the tag column appears whenever a result has tags, with the
        // matching ones highlighted to show why the row was found.
        let showsTags = section.keyValueEntries.contains { !$0.1.tags.isEmpty }
        return VStack(alignment: .leading, spacing: 0) {
            // Table Header
            HStack(spacing: 0) {
                Text("Key")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                Divider()
                Text("Value")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                if showsTags {
                    Divider()
                    Text("標籤")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .frame(width: Self.tagColumnWidth, alignment: .leading)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                }
                Divider()
                Text("跳轉")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .frame(width: 44, alignment: .center)
                    .padding(.vertical, 8)
            }
            .background(Color(nsColor: .controlBackgroundColor))

            Divider()

            // Rows
            ForEach(Array(section.keyValueEntries.enumerated()), id: \.element.entry.id) { index, item in
                let (cheatsheet, entry) = item
                let targetID = "kv-\(entry.id)"
                let isRowFocused = isFocused.wrappedValue && allTargets.indices.contains(coordinator.focusedIndex) && allTargets[coordinator.focusedIndex].id == targetID
                let isKeyFocused = isRowFocused && coordinator.selectedColumn == .key
                let isValueFocused = isRowFocused && coordinator.selectedColumn == .value

                HStack(alignment: .top, spacing: 0) {
                    // Key Cell
                    HStack(alignment: .top, spacing: 8) {
                        Text(highlighted(entry.key.isEmpty ? "（空白 Key）" : entry.key))
                            .lineLimit(2)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .textSelection(.enabled)
                        Button {
                            copyText(entry.key, fieldName: "Key", token: "\(entry.id)-key")
                        } label: {
                            Image(systemName: copiedFieldToken == "\(entry.id)-key" ? "checkmark" : "doc.on.doc")
                                .font(.system(size: 12))
                                .foregroundStyle(copiedFieldToken == "\(entry.id)-key" ? Color.green : Color.secondary)
                        }
                        .buttonStyle(.plain)
                        .help("複製 Key")
                        .accessibilityIdentifier("sheet.search-copy-key.\(entry.id)")
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                    .overlay {
                        if isKeyFocused {
                            RoundedRectangle(cornerRadius: 4)
                                .stroke(Color.accentColor, lineWidth: 2)
                                .shadow(color: Color.accentColor.opacity(0.35), radius: 3, x: 0, y: 0)
                                .padding(2)
                                .accessibilityElement()
                                .accessibilityIdentifier("sheet.search-kv-cell.focused")
                                .accessibilityValue("Key")
                                .background(identifiableView(identifier: "sheet.search-kv-cell.focused", value: "Key"))
                        }
                    }
                    .contentShape(Rectangle())
                    .onTapGesture {
                        if let idx = allTargets.firstIndex(where: { $0.id == targetID }) {
                            coordinator.focusedIndex = idx
                            coordinator.selectedColumn = .key
                            isFocused.wrappedValue = true
                        }
                    }

                    Divider()

                    // Value Cell
                    HStack(alignment: .top, spacing: 8) {
                        Text(highlighted(entry.value.isEmpty ? "（空白 Value）" : entry.value))
                            .lineLimit(2)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .textSelection(.enabled)
                        Button {
                            copyText(entry.value, fieldName: "Value", token: "\(entry.id)-val")
                        } label: {
                            Image(systemName: copiedFieldToken == "\(entry.id)-val" ? "checkmark" : "doc.on.doc")
                                .font(.system(size: 12))
                                .foregroundStyle(copiedFieldToken == "\(entry.id)-val" ? Color.green : Color.secondary)
                        }
                        .buttonStyle(.plain)
                        .help("複製 Value")
                        .accessibilityIdentifier("sheet.search-copy-value.\(entry.id)")
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                    .overlay {
                        if isValueFocused {
                            RoundedRectangle(cornerRadius: 4)
                                .stroke(Color.accentColor, lineWidth: 2)
                                .shadow(color: Color.accentColor.opacity(0.35), radius: 3, x: 0, y: 0)
                                .padding(2)
                                .accessibilityElement()
                                .accessibilityIdentifier("sheet.search-kv-cell.focused")
                                .accessibilityValue("Value")
                                .background(identifiableView(identifier: "sheet.search-kv-cell.focused", value: "Value"))
                        }
                    }
                    .contentShape(Rectangle())
                    .onTapGesture {
                        if let idx = allTargets.firstIndex(where: { $0.id == targetID }) {
                            coordinator.focusedIndex = idx
                            coordinator.selectedColumn = .value
                            isFocused.wrappedValue = true
                        }
                    }

                    if showsTags {
                        Divider()
                        FlowLayout(spacing: 4) {
                            ForEach(entry.tags, id: \.self) { tag in
                                TagChip(name: tag, onRemove: nil, isSearchMatch: tagMatchesQuery(tag))
                            }
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .frame(width: Self.tagColumnWidth, alignment: .topLeading)
                        .accessibilityIdentifier("sheet.search-tags.\(entry.id)")
                        .background(identifiableView(identifier: "sheet.search-tags.\(entry.id)"))
                    }

                    Divider()

                    // Jump Cell
                    Button {
                        onJumpToKeyValue(cheatsheet, entry)
                    } label: {
                        Image(systemName: "arrow.up.right.square")
                            .font(.system(size: 14))
                            .foregroundStyle(Color.accentColor)
                    }
                    .buttonStyle(.plain)
                    .help("跳轉至「\(section.sheetName)」並選取此項目")
                    .accessibilityLabel("跳轉至「\(section.sheetName)」並選取此項目")
                    .accessibilityIdentifier("sheet.search-jump.key-value.\(entry.id)")
                    .background(identifiableView(identifier: "sheet.search-jump.key-value.\(entry.id)"))
                    .frame(width: 44, height: 32, alignment: .center)
                }
                .background(isRowFocused ? Color.accentColor.opacity(0.08) : Color.clear)
                .overlay {
                    if isRowFocused {
                        Color.clear
                            .accessibilityElement()
                            .accessibilityIdentifier("sheet.search-result.focused")
                            .accessibilityValue("已選取")
                            .background(identifiableView(identifier: "sheet.search-result.focused"))
                    }
                }
                .id(targetID)

                if index < section.keyValueEntries.count - 1 {
                    Divider()
                }
            }
        }
    }

    @ViewBuilder
    private func shortcutSectionContent(_ section: SheetSearchResultSection) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(section.shortcuts.enumerated()), id: \.element.item.id) { index, pair in
                let (sheet, item) = pair
                let targetID = "sc-\(item.id)"
                let isRowFocused = isFocused.wrappedValue && allTargets.indices.contains(coordinator.focusedIndex) && allTargets[coordinator.focusedIndex].id == targetID

                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(highlighted(item.title))
                            .font(.body.weight(.medium))
                            .lineLimit(1)
                        if !item.tags.isEmpty {
                            FlowLayout(spacing: 4) {
                                ForEach(item.tags, id: \.self) { tag in
                                    TagChip(
                                        name: tag,
                                        onRemove: nil,
                                        isSearchMatch: tagMatchesQuery(tag)
                                    )
                                }
                            }
                        }
                    }

                    Spacer(minLength: 8)

                    HStack(spacing: 3) {
                        ForEach(item.keys, id: \.self) { key in
                            Text(ShortcutKeyFormatter.displaySymbol(for: key))
                                .font(.system(.body, design: .rounded).weight(.medium))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 3)
                                .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 5))
                                .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color(nsColor: .separatorColor)))
                        }
                    }

                    Button {
                        onJumpToShortcut(sheet, item)
                    } label: {
                        Image(systemName: "arrow.up.right.square")
                            .font(.system(size: 14))
                            .foregroundStyle(Color.accentColor)
                    }
                    .buttonStyle(.plain)
                    .help("跳轉至「\(section.sheetName)」並選取此快捷鍵")
                    .accessibilityLabel("跳轉至「\(section.sheetName)」並選取此快捷鍵")
                    .accessibilityIdentifier("sheet.search-jump.shortcut.\(item.id)")
                    .background(identifiableView(identifier: "sheet.search-jump.shortcut.\(item.id)"))
                    .frame(width: 44, height: 32, alignment: .center)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .background(isRowFocused ? Color.accentColor.opacity(0.12) : Color.clear)
                .overlay {
                    if isRowFocused {
                        RoundedRectangle(cornerRadius: 6)
                            .stroke(Color.accentColor, lineWidth: 2)
                            .shadow(color: Color.accentColor.opacity(0.4), radius: 3)
                            .accessibilityElement()
                            .accessibilityIdentifier("sheet.search-result.focused")
                            .accessibilityValue("已選取")
                            .background(identifiableView(identifier: "sheet.search-result.focused"))
                    }
                }
                .contentShape(Rectangle())
                .onTapGesture {
                    if let idx = allTargets.firstIndex(where: { $0.id == targetID }) {
                        coordinator.focusedIndex = idx
                        isFocused.wrappedValue = true
                    }
                }
                .id(targetID)

                if index < section.shortcuts.count - 1 {
                    Divider()
                }
            }
        }
    }

    /// `text` with every case-insensitive occurrence of the search query marked, so the match is easy to spot.
    private func highlighted(_ text: String) -> AttributedString {
        var result = AttributedString(text)
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return result }
        var searchStart = result.startIndex
        while searchStart < result.endIndex,
              let range = result[searchStart...].range(of: trimmed, options: .caseInsensitive) {
            result[range].backgroundColor = Color.yellow.opacity(0.45)
            searchStart = range.upperBound
        }
        return result
    }

    private static let tagColumnWidth: CGFloat = 160

    private func tagMatchesQuery(_ tag: String) -> Bool {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return !trimmed.isEmpty && tag.localizedCaseInsensitiveContains(trimmed)
    }

    private func identifiableView(identifier: String, value: String? = nil) -> some View {
        ViewAnchor {
            $0.setAccessibilityElement(false)
            $0.setAccessibilityIdentifier(identifier)
            if let value {
                $0.setAccessibilityValue(value)
            }
        }
        .accessibilityHidden(true)
    }

    private func copyText(_ text: String, fieldName: String, token: String) {
        if clipboardWriter(text) {
            copiedFieldToken = token
            onCopySuccess("已複製 \(fieldName)")
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) {
                if copiedFieldToken == token {
                    copiedFieldToken = nil
                }
            }
        }
    }
}
