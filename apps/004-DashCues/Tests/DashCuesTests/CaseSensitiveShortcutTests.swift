import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

final class CaseSensitiveShortcutTests: XCTestCase {
    @MainActor
    private func makeStore() throws -> (ShortcutStore, URL, URL) {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("dashcues-case-sensitive-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let url = directory.appendingPathComponent("shortcuts.json")
        return (try ShortcutStore(storageURL: url), url, directory)
    }

    func testLegacyShortcutSheetDecodesWithCaseSensitiveRecordingFalse() throws {
        let json = #"{"type":"shortcuts","id":"s","name":"快捷鍵","shortcuts":[]}"#
        let sheet = try JSONDecoder().decode(AppSheet.self, from: Data(json.utf8))
        guard case .shortcuts(let decoded) = sheet else {
            return XCTFail("Expected shortcuts sheet")
        }
        XCTAssertFalse(decoded.caseSensitiveRecording)
    }

    @MainActor
    func testCaseSensitiveRecordingIsStoredPerShortcutSheetAndSurvivesReopen() throws {
        let (store, url, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }

        let appID = try store.addApplication(
            name: "VimTestApp",
            bundleIdentifier: "com.example.vim",
            symbolName: "terminal"
        )
        let sheet1ID = try XCTUnwrap(store.application(id: appID)?.sheets.first?.id)
        let sheet2ID = try store.createSheet(kind: .shortcuts, name: "第二頁", applicationID: appID)

        try store.updateShortcutSheetCaseSensitiveRecording(true, sheetID: sheet1ID, applicationID: appID)

        let app = try XCTUnwrap(store.application(id: appID))
        let sheetsByID = Dictionary(uniqueKeysWithValues: app.sheets.map { ($0.id, $0) })
        if case .shortcuts(let s1) = sheetsByID[sheet1ID],
           case .shortcuts(let s2) = sheetsByID[sheet2ID] {
            XCTAssertTrue(s1.caseSensitiveRecording)
            XCTAssertFalse(s2.caseSensitiveRecording)
        } else {
            XCTFail("Expected both sheets to be shortcuts sheets")
        }

        let reopened = try ShortcutStore(storageURL: url)
        let reopenedApp = try XCTUnwrap(reopened.application(id: appID))
        let reopenedByID = Dictionary(uniqueKeysWithValues: reopenedApp.sheets.map { ($0.id, $0) })
        if case .shortcuts(let s1) = reopenedByID[sheet1ID],
           case .shortcuts(let s2) = reopenedByID[sheet2ID] {
            XCTAssertTrue(s1.caseSensitiveRecording)
            XCTAssertFalse(s2.caseSensitiveRecording)
        } else {
            XCTFail("Expected both reopened sheets to be shortcuts sheets")
        }
    }

    @MainActor
    func testShortcutListModelRecordsUppercaseWhenCaseSensitiveDisabled() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }

        let appID = try store.addApplication(name: "UpperApp", bundleIdentifier: "com.example.upper", symbolName: "command")
        let sheetID = try XCTUnwrap(store.application(id: appID)?.sheets.first?.id)
        let item = ShortcutItem(title: "Test", keys: [])
        try store.saveShortcut(item, applicationID: appID, sheetID: sheetID)

        let model = ShortcutListModel(store: store, applicationID: appID, sheetID: sheetID)
        model.click(item.id, field: nil, modifiers: [])
        model.click(item.id, field: .keys, modifiers: [])

        XCTAssertTrue(model.handleKey(keyCode: 0, flags: [], characters: "a"))
        XCTAssertEqual(model.workingItem?.keys, ["A"])

        XCTAssertTrue(model.handleKey(keyCode: 8, flags: [.command], characters: "c"))
        XCTAssertEqual(model.workingItem?.keys, ["⌘", "C"])

        XCTAssertTrue(model.handleKey(keyCode: 0, flags: [.shift], characters: "A"))
        XCTAssertEqual(model.workingItem?.keys, ["⇧", "A"])
    }

    @MainActor
    func testShortcutListModelRecordsCaseSensitivelyWhenEnabled() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }

        let appID = try store.addApplication(name: "VimApp", bundleIdentifier: "com.example.vim", symbolName: "terminal")
        let sheetID = try XCTUnwrap(store.application(id: appID)?.sheets.first?.id)
        try store.updateShortcutSheetCaseSensitiveRecording(true, sheetID: sheetID, applicationID: appID)

        let item = ShortcutItem(title: "Test", keys: [])
        try store.saveShortcut(item, applicationID: appID, sheetID: sheetID)

        let model = ShortcutListModel(store: store, applicationID: appID, sheetID: sheetID)
        XCTAssertTrue(model.caseSensitiveRecording)
        model.click(item.id, field: nil, modifiers: [])
        model.click(item.id, field: .keys, modifiers: [])

        // Lowercase single letter
        XCTAssertTrue(model.handleKey(keyCode: 0, flags: [], characters: "a"))
        XCTAssertEqual(model.workingItem?.keys, ["a"])

        // Modifiers + lowercase letter
        XCTAssertTrue(model.handleKey(keyCode: 0, flags: [.command], characters: "a"))
        XCTAssertEqual(model.workingItem?.keys, ["⌘", "a"])

        XCTAssertTrue(model.handleKey(keyCode: 8, flags: [.control], characters: "c"))
        XCTAssertEqual(model.workingItem?.keys, ["⌃", "c"])

        XCTAssertTrue(model.handleKey(keyCode: 8, flags: [.option], characters: "c"))
        XCTAssertEqual(model.workingItem?.keys, ["⌥", "c"])

        // Caps Lock produces uppercase without Shift badge
        XCTAssertTrue(model.handleKey(keyCode: 0, flags: [.capsLock], characters: "A"))
        XCTAssertEqual(model.workingItem?.keys, ["A"])

        XCTAssertTrue(model.handleKey(keyCode: 0, flags: [.capsLock], characters: "a"))
        XCTAssertEqual(model.workingItem?.keys, ["A"])

        // Shift + letter preserves ⇧ / RShift
        XCTAssertTrue(model.handleKey(keyCode: 0, flags: [.shift], characters: "A"))
        XCTAssertEqual(model.workingItem?.keys, ["⇧", "A"])

        let rShiftFlags = NSEvent.ModifierFlags(
            rawValue: NSEvent.ModifierFlags.shift.rawValue | ShortcutKeyFormatter.NX_DEVICERSHIFTKEYMASK
        )
        XCTAssertTrue(model.handleKey(keyCode: 0, flags: rShiftFlags, characters: "A"))
        XCTAssertEqual(model.workingItem?.keys, ["RShift", "A"])

        XCTAssertTrue(model.handleKey(keyCode: 0, flags: [.command, .shift], characters: "A"))
        XCTAssertEqual(model.workingItem?.keys, ["⇧", "⌘", "A"])

        // Non-ASCII IME character falls back to ASCII letter case determined by Shift/CapsLock
        XCTAssertTrue(model.handleKey(keyCode: 0, flags: [], characters: "ㄇ"))
        XCTAssertEqual(model.workingItem?.keys, ["a"])

        XCTAssertTrue(model.handleKey(keyCode: 0, flags: [.shift], characters: "ㄇ"))
        XCTAssertEqual(model.workingItem?.keys, ["⇧", "A"])

        // Non-letter keys stay unchanged
        XCTAssertTrue(model.handleKey(keyCode: 49, flags: [], characters: " "))
        XCTAssertEqual(model.workingItem?.keys, ["Space"])

        XCTAssertTrue(model.handleKey(keyCode: 122, flags: [], characters: ""))
        XCTAssertEqual(model.workingItem?.keys, ["F1"])

        XCTAssertTrue(model.handleKey(keyCode: 18, flags: [], characters: "1"))
        XCTAssertEqual(model.workingItem?.keys, ["1"])

        // Unknown keyCode fallback preserves case when enabled, uppercases when disabled
        XCTAssertTrue(model.handleKey(keyCode: 200, flags: [], characters: "x"))
        XCTAssertEqual(model.workingItem?.keys, ["x"])
        XCTAssertEqual(
            ShortcutKeyFormatter.keys(keyCode: 200, flags: [], characters: "x", caseSensitive: false),
            ["X"]
        )
    }

    func testImportParserUppercasesOrdinaryKeysWhenCaseSensitiveIsFalse() throws {
        let json = """
        [
          { "title": "行首", "keys": ["g"] },
          { "title": "複製", "keys": ["⌘", "c"] },
          { "title": "雙鍵", "keys": ["gg"] },
          { "title": "字串", "keys": "Cmd+c" },
          { "title": "別名", "keys": ["lcmd", "拖曳", "fn", "f1", "space"] }
        ]
        """

        let defaultParsed = try ShortcutMappingParser.parse(json)
        XCTAssertEqual(defaultParsed[0].keys, ["G"])
        XCTAssertEqual(defaultParsed[1].keys, ["⌘", "C"])
        XCTAssertEqual(defaultParsed[2].keys, ["GG"])
        XCTAssertEqual(defaultParsed[3].keys, ["⌘", "C"])
        XCTAssertEqual(defaultParsed[4].keys, ["LCmd", "Drag", "Fn", "F1", "Space"])

        let explicitFalse = try ShortcutMappingParser.parse(json, caseSensitive: false)
        XCTAssertEqual(explicitFalse.map(\.keys), defaultParsed.map(\.keys))
    }

    func testImportParserPreservesCaseWhenCaseSensitiveIsTrue() throws {
        let json = """
        [
          { "title": "行首", "keys": ["g"] },
          { "title": "行尾", "keys": ["G"] },
          { "title": "小寫複製", "keys": ["⌘", "c"] },
          { "title": "大寫複製", "keys": ["⌘", "C"] },
          { "title": "雙小寫", "keys": ["gg"] },
          { "title": "混合", "keys": ["Gg"] },
          { "title": "字串", "keys": "Cmd+c" },
          { "title": "別名", "keys": ["lcmd", "拖曳", "fn", "f1", "space"] }
        ]
        """

        let parsed = try ShortcutMappingParser.parse(json, caseSensitive: true)
        XCTAssertEqual(parsed[0].keys, ["g"])
        XCTAssertEqual(parsed[1].keys, ["G"])
        XCTAssertEqual(parsed[2].keys, ["⌘", "c"])
        XCTAssertEqual(parsed[3].keys, ["⌘", "C"])
        XCTAssertEqual(parsed[4].keys, ["gg"])
        XCTAssertEqual(parsed[5].keys, ["Gg"])
        XCTAssertEqual(parsed[6].keys, ["⌘", "c"])
        XCTAssertEqual(parsed[7].keys, ["LCmd", "Drag", "Fn", "F1", "Space"])
    }

    @MainActor
    func testManualKeysInputAlwaysPreservesCaseWhileNormalizingAliases() throws {
        XCTAssertEqual(ShortcutMappingParser.parseKeysInput("[\"⌘\", \"c\"]"), ["⌘", "c"])
        XCTAssertEqual(ShortcutMappingParser.parseKeysInput("[\"g\"]"), ["g"])
        XCTAssertEqual(ShortcutMappingParser.parseKeysInput("[\"G\"]"), ["G"])
        XCTAssertEqual(ShortcutMappingParser.parseKeysInput("[\"gg\"]"), ["gg"])
        XCTAssertEqual(ShortcutMappingParser.parseKeysInput("LCtrl, a"), ["LCtrl", "a"])
        XCTAssertEqual(ShortcutMappingParser.parseKeysInput("cmd + c"), ["⌘", "c"])
        XCTAssertEqual(ShortcutMappingParser.parseKeysInput("[\"LCtrl\", \"拖曳\"]"), ["LCtrl", "Drag"])

        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }

        let appID = try store.addApplication(name: "ManualCaseApp", bundleIdentifier: "com.example.manualcase", symbolName: "command")
        let item = ShortcutItem(title: "小寫手動", keys: ["⌘", "C"])
        try store.saveShortcut(item, applicationID: appID)

        let model = ShortcutListModel(store: store, applicationID: appID)
        model.updateShortcutKeys(id: item.id, keys: ShortcutMappingParser.parseKeysInput("[\"⌘\", \"c\"]"))

        let saved = try XCTUnwrap(store.application(id: appID)?.shortcuts.first(where: { $0.id == item.id }))
        XCTAssertEqual(saved.keys, ["⌘", "c"])
    }

    @MainActor
    func testHostedEditorCaseSensitiveCheckboxTogglesSheetSettingAndRecording() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }

        let suite = "DashCues.CaseSensitiveEditor.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let contentNav = SharedContentNavigation(defaults: defaults)

        let appID = try store.addApplication(name: "EditorCaseApp", bundleIdentifier: "com.example.editorcase", symbolName: "terminal")
        try store.setPinned(true, applicationID: appID)
        let sheetID = try XCTUnwrap(store.application(id: appID)?.sheets.first?.id)
        try store.saveShortcut(ShortcutItem(title: "現有項目", keys: ["⌘", "K"]), applicationID: appID, sheetID: sheetID)

        let editorView = EditorView(
            store: store,
            contentNavigation: contentNav,
            editSession: KeyValueEditSession(store: store),
            onHotKeyChanged: { _ in },
            clipboardWriter: { _ in true }
        )
        let hosted = HostedWindow(rootView: editorView)
        defer { hosted.teardown() }
        XCTAssertTrue(hosted.waitUntilEditorReady())

        XCTAssertTrue(HostedWindow.waitUntil {
            guard let anchor = self.findAnchor(in: hosted.window.contentView, identifier: "shortcuts.case-sensitive") else {
                return false
            }
            return self.findButton(overlapping: anchor, in: hosted.window.contentView) != nil
        }, "Editor should show case-sensitive checkbox next to 新增快捷鍵.")

        let checkboxAnchor = try XCTUnwrap(
            findAnchor(in: hosted.window.contentView, identifier: "shortcuts.case-sensitive")
        )
        let checkbox = try XCTUnwrap(findButton(overlapping: checkboxAnchor, in: hosted.window.contentView))
        XCTAssertEqual(checkbox.state, .off)

        clickAnchor(checkboxAnchor, in: hosted.window, preferMouseEvents: true)
        HostedWindow.drain(0.1)

        func currentCaseSensitive() -> Bool? {
            guard let app = store.application(id: appID),
                  let sheet = app.sheets.first(where: { $0.id == sheetID }),
                  case .shortcuts(let sc) = sheet else { return nil }
            return sc.caseSensitiveRecording
        }

        XCTAssertEqual(currentCaseSensitive(), true)
        XCTAssertEqual(checkbox.state, .on)

        // Click 新增快捷鍵, enter keys field with Tab, record lowercase 'a', and commit with Return.
        let addAnchor = try XCTUnwrap(
            findAnchor(in: hosted.window.contentView, identifier: "shortcuts.add")
        )
        clickAnchor(addAnchor, in: hosted.window)
        HostedWindow.drain(0.1)

        hosted.sendKeyDown(keyCode: 48, characters: "\t") // Tab: title -> keys
        hosted.sendKeyDown(keyCode: 0, characters: "a")   // record lowercase 'a'
        hosted.sendKeyDown(keyCode: 36, characters: "\r") // Return: finishEditing & save
        HostedWindow.drain(0.1)

        let savedKeys = store.application(id: appID)?.sheetShortcuts(id: sheetID).map(\.keys) ?? []
        XCTAssertTrue(savedKeys.contains(["a"]), "Expected newly recorded shortcut to preserve lowercase ['a'], got \(savedKeys)")

        // Uncheck restores false
        clickAnchor(checkboxAnchor, in: hosted.window, preferMouseEvents: true)
        HostedWindow.drain(0.1)
        XCTAssertEqual(currentCaseSensitive(), false)
        XCTAssertEqual(checkbox.state, .off)
    }

    @MainActor
    func testHostedShortcutImportSheetCaseSensitiveCheckboxControlsGenerateAndPreviewRecording() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }

        let appID = try store.addApplication(name: "ImportCaseApp", bundleIdentifier: "com.example.importcase", symbolName: "terminal")
        let sheet1ID = try XCTUnwrap(store.application(id: appID)?.sheets.first?.id)
        let sheet2ID = try store.createSheet(kind: .shortcuts, name: "區分大小寫匯入", applicationID: appID)
        let json = """
        [
          {"title": "跳轉", "keys": ["g"]},
          {"title": "複製", "keys": ["⌘", "c"]}
        ]
        """

        // Subcase A: default unchecked uppercases generated keys and preview-row recording;
        // toggling ON and re-clicking 產生 immediately updates preview, then toggling OFF restores uppercase.
        do {
            let (hosted, checkboxAnchor, checkbox, generateAnchor, confirmAnchor) = try openHostedImportSheet(
                store: store, applicationID: appID, targetSheetID: sheet1ID
            )
            defer { hosted.teardown() }
            XCTAssertEqual(checkbox.state, .off)

            try setImportJSON(json, in: hosted.window)
            clickAnchor(generateAnchor, in: hosted.window)
            HostedWindow.drain(0.1)

            // Unchecked preview-row keyboard recording uppercases 'a' -> 'A'
            let rowKeysAnchor = try XCTUnwrap(waitForAnchor(in: hosted.window, prefix: "import.row-keys."))
            clickAnchor(rowKeysAnchor, in: hosted.window)
            HostedWindow.drain(0.05)
            hosted.sendKeyDown(keyCode: 0, characters: "a")
            HostedWindow.drain(0.1)

            // Toggle ON and re-click 產生 in the same sheet -> updates preview immediately to lowercase
            clickAnchor(checkboxAnchor, in: hosted.window, preferMouseEvents: true)
            XCTAssertTrue(HostedWindow.waitUntil(timeout: 1.5) { checkbox.state == .on })
            clickAnchor(generateAnchor, in: hosted.window)
            HostedWindow.drain(0.1)

            // Toggle back OFF and re-click 產生 -> restores uppercase before confirming
            clickAnchor(checkboxAnchor, in: hosted.window, preferMouseEvents: true)
            XCTAssertTrue(HostedWindow.waitUntil(timeout: 1.5) { checkbox.state == .off })
            clickAnchor(generateAnchor, in: hosted.window)
            HostedWindow.drain(0.1)

            clickAnchor(confirmAnchor, in: hosted.window)
            HostedWindow.drain(0.1)

            let savedKeys = store.application(id: appID)?.sheetShortcuts(id: sheet1ID).map(\.keys) ?? []
            XCTAssertEqual(savedKeys, [["G"], ["⌘", "C"]])
        }

        // Subcase B: fresh sheet resets checkbox to unchecked; toggling ON preserves case on generate and preview-row recording
        do {
            let (hosted, checkboxAnchor, checkbox, generateAnchor, confirmAnchor) = try openHostedImportSheet(
                store: store, applicationID: appID, targetSheetID: sheet2ID
            )
            defer { hosted.teardown() }
            XCTAssertEqual(checkbox.state, .off, "Import window checkbox should reset to unchecked each time it opens.")

            clickAnchor(checkboxAnchor, in: hosted.window, preferMouseEvents: true)
            XCTAssertTrue(HostedWindow.waitUntil(timeout: 1.5) { checkbox.state == .on })

            try setImportJSON(json, in: hosted.window)
            clickAnchor(generateAnchor, in: hosted.window)
            HostedWindow.drain(0.1)

            let rowKeysAnchor = try XCTUnwrap(waitForAnchor(in: hosted.window, prefix: "import.row-keys."))
            clickAnchor(rowKeysAnchor, in: hosted.window)
            HostedWindow.drain(0.05)

            hosted.sendKeyDown(keyCode: 0, characters: "a")
            HostedWindow.drain(0.1)

            clickAnchor(confirmAnchor, in: hosted.window)
            HostedWindow.drain(0.1)

            let savedKeys = store.application(id: appID)?.sheetShortcuts(id: sheet2ID).map(\.keys) ?? []
            XCTAssertEqual(savedKeys, [["a"], ["⌘", "c"]])
        }
    }

    @MainActor
    func testHostedStandaloneShortcutListViewShowsCaseSensitiveCheckboxAndManualSheetPreservesCase() throws {
        let (store, _, dir) = try makeStore()
        defer { try? FileManager.default.removeItem(at: dir) }

        let appID = try store.addApplication(name: "StandaloneApp", bundleIdentifier: "com.example.standalone", symbolName: "keyboard")
        let sheetID = try XCTUnwrap(store.application(id: appID)?.sheets.first?.id)
        let item = ShortcutItem(title: "手動項目", keys: ["⌘", "C"])
        try store.saveShortcut(item, applicationID: appID, sheetID: sheetID)

        // Standalone ShortcutListView (showsSearchBar: true) exposes the same checkbox next to 新增快捷鍵
        do {
            let listView = ShortcutListView(
                store: store,
                applicationID: appID,
                sheetID: sheetID,
                showsSearchBar: true,
                onError: { XCTFail("Unexpected error: \($0)") }
            )
            .padding()
            let hosted = HostedWindow(rootView: listView, size: NSSize(width: 720, height: 420))
            defer { hosted.teardown() }

            XCTAssertTrue(HostedWindow.waitUntil {
                guard let anchor = self.findAnchor(in: hosted.window.contentView, identifier: "shortcuts.case-sensitive"),
                      let button = self.findButton(overlapping: anchor, in: hosted.window.contentView) else {
                    return false
                }
                let rect = button.convert(button.bounds, to: nil)
                return rect.width > 0 && rect.minX > 0 && rect.minY > 0
            })
            hosted.window.makeKeyAndOrderFront(nil)
            HostedWindow.drain(0.25)
            let checkboxAnchor = try XCTUnwrap(findAnchor(in: hosted.window.contentView, identifier: "shortcuts.case-sensitive"))
            let checkbox = try XCTUnwrap(findButton(overlapping: checkboxAnchor, in: hosted.window.contentView))
            XCTAssertEqual(checkbox.state, .off)

            clickAnchor(checkboxAnchor, in: hosted.window, preferMouseEvents: true)
            XCTAssertTrue(HostedWindow.waitUntil(timeout: 1.5) { checkbox.state == .on })
            XCTAssertEqual(store.application(id: appID)?.shortcutSheet(id: sheetID)?.caseSensitiveRecording, true)
        }

        // ManualShortcutKeySheet preserves lowercase input regardless of Sheet's caseSensitiveRecording
        do {
            try store.updateShortcutSheetCaseSensitiveRecording(false, sheetID: sheetID, applicationID: appID)
            var savedKeys: [String]?
            let sheet = ManualShortcutKeySheet(item: item) { keys in
                savedKeys = keys
            }
            let hosted = HostedWindow(rootView: sheet, size: NSSize(width: 500, height: 240))
            defer { hosted.teardown() }

            XCTAssertTrue(HostedWindow.waitUntil {
                self.findEditableTextField(in: hosted.window.contentView) != nil
                    && self.findAnchor(in: hosted.window.contentView, identifier: "shortcut.manual-keys-save") != nil
            })
            HostedWindow.drain(0.1)
            let field = try XCTUnwrap(findEditableTextField(in: hosted.window.contentView))
            hosted.window.makeFirstResponder(field)
            HostedWindow.drain(0.05)
            if let editor = field.currentEditor() {
                editor.selectAll(nil)
                editor.insertText("[\"⌘\", \"c\"]")
            } else {
                field.stringValue = "[\"⌘\", \"c\"]"
                NotificationCenter.default.post(name: NSControl.textDidChangeNotification, object: field)
            }
            HostedWindow.drain(0.1)

            let saveAnchor = try XCTUnwrap(findAnchor(in: hosted.window.contentView, identifier: "shortcut.manual-keys-save"))
            clickAnchor(saveAnchor, in: hosted.window)
            HostedWindow.drain(0.1)
            XCTAssertEqual(savedKeys, ["⌘", "c"])
        }
    }

    @MainActor
    private func openHostedImportSheet(
        store: ShortcutStore,
        applicationID: String,
        targetSheetID: String
    ) throws -> (HostedWindow, NSView, NSButton, NSView, NSView) {
        let app = try XCTUnwrap(store.application(id: applicationID))
        let importSheet = ShortcutImportSheet(
            application: app,
            store: store,
            clipboardWriter: { _ in true },
            initialSheetID: targetSheetID,
            onDismiss: {}
        )
        let hosted = HostedWindow(rootView: importSheet, size: NSSize(width: 840, height: 560))
        hosted.window.center()
        hosted.window.makeKeyAndOrderFront(nil)
        var lastRect: NSRect = .zero
        var stableFrames = 0
        XCTAssertTrue(HostedWindow.waitUntil {
            guard let anchor = self.findAnchor(in: hosted.window.contentView, identifier: "import.case-sensitive"),
                  let button = self.findButton(overlapping: anchor, in: hosted.window.contentView) else {
                return false
            }
            let rect = button.convert(button.bounds, to: nil)
            guard rect.width > 0, rect.minX > 0, rect.minY > 0 else { return false }
            if rect == lastRect {
                stableFrames += 1
            } else {
                lastRect = rect
                stableFrames = 0
            }
            return stableFrames >= 3
        }, "Import sheet should show case-sensitive checkbox to the left of 產生.")
        HostedWindow.drain(0.1)

        let checkboxAnchor = try XCTUnwrap(findAnchor(in: hosted.window.contentView, identifier: "import.case-sensitive"))
        let checkbox = try XCTUnwrap(findButton(overlapping: checkboxAnchor, in: hosted.window.contentView))
        let generateAnchor = try XCTUnwrap(findAnchor(in: hosted.window.contentView, identifier: "import.generate-button"))
        let confirmAnchor = try XCTUnwrap(findAnchor(in: hosted.window.contentView, identifier: "import.confirm-button"))
        return (hosted, checkboxAnchor, checkbox, generateAnchor, confirmAnchor)
    }

    @MainActor
    private func setImportJSON(_ json: String, in window: NSWindow) throws {
        let textView = try XCTUnwrap(findTextView(in: window.contentView))
        textView.string = json
        textView.didChangeText()
        HostedWindow.drain(0.1)
    }

    @MainActor
    private func waitForAnchor(in window: NSWindow, prefix: String) -> NSView? {
        HostedWindow.waitUntil {
            self.findAnchor(in: window.contentView, prefix: prefix) != nil
        }
        return findAnchor(in: window.contentView, prefix: prefix)
    }

    @MainActor
    private func findEditableTextField(in root: NSView?) -> NSTextField? {
        guard let root else { return nil }
        if let field = root as? NSTextField, field.isEditable {
            return field
        }
        for subview in root.subviews {
            if let found = findEditableTextField(in: subview) {
                return found
            }
        }
        return nil
    }

    @MainActor
    private func findDefaultActionButton(in root: NSView?) -> NSButton? {
        guard let root else { return nil }
        if let button = root as? NSButton, button.keyEquivalent == "\r" {
            return button
        }
        for subview in root.subviews {
            if let found = findDefaultActionButton(in: subview) {
                return found
            }
        }
        return nil
    }

    @MainActor
    private func findTextView(in root: NSView?) -> NSTextView? {
        guard let root else { return nil }
        if let textView = root as? NSTextView { return textView }
        for subview in root.subviews {
            if let found = findTextView(in: subview) {
                return found
            }
        }
        return nil
    }

    @MainActor
    private func findAnchor(in root: NSView?, identifier: String) -> NSView? {
        guard let root else { return nil }
        if root.accessibilityIdentifier() == identifier { return root }
        for subview in root.subviews {
            if let found = findAnchor(in: subview, identifier: identifier) {
                return found
            }
        }
        return nil
    }

    @MainActor
    private func findAnchor(in root: NSView?, prefix: String) -> NSView? {
        guard let root else { return nil }
        if root.accessibilityIdentifier().hasPrefix(prefix) { return root }
        for subview in root.subviews {
            if let found = findAnchor(in: subview, prefix: prefix) {
                return found
            }
        }
        return nil
    }

    @MainActor
    private func findButton(overlapping anchor: NSView, in root: NSView?) -> NSButton? {
        guard let root else { return nil }
        let anchorRect = anchor.convert(anchor.bounds, to: nil)
        var bestButton: NSButton?
        var bestArea: CGFloat = 0

        func walk(_ view: NSView) {
            if let button = view as? NSButton {
                let buttonRect = button.convert(button.bounds, to: nil)
                let overlap = anchorRect.intersection(buttonRect)
                if !overlap.isNull {
                    let area = overlap.width * overlap.height
                    if area > bestArea {
                        bestArea = area
                        bestButton = button
                    }
                }
            }
            for subview in view.subviews { walk(subview) }
        }
        walk(root)
        return bestButton
    }

    @MainActor
    private func clickAnchor(_ anchor: NSView, in window: NSWindow, preferMouseEvents: Bool = false) {
        let overlappingButton = findButton(overlapping: anchor, in: window.contentView)
        if !preferMouseEvents, let button = overlappingButton {
            button.performClick(nil)
            return
        }
        window.makeKeyAndOrderFront(nil)
        window.layoutIfNeeded()
        let targetView = overlappingButton ?? anchor
        let rect = targetView.convert(targetView.bounds, to: nil)
        let point = NSPoint(x: rect.midX, y: rect.midY)
        let now = ProcessInfo.processInfo.systemUptime
        if let down = NSEvent.mouseEvent(
            with: .leftMouseDown,
            location: point,
            modifierFlags: [],
            timestamp: now,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 1,
            clickCount: 1,
            pressure: 1
        ), let up = NSEvent.mouseEvent(
            with: .leftMouseUp,
            location: point,
            modifierFlags: [],
            timestamp: now,
            windowNumber: window.windowNumber,
            context: nil,
            eventNumber: 1,
            clickCount: 1,
            pressure: 0
        ) {
            NSApp.postEvent(down, atStart: false)
            NSApp.postEvent(up, atStart: false)
            HostedWindow.drain()
        }
    }
}
