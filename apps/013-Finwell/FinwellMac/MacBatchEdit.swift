import LedgerCore
import SwiftUI

extension AppModel {
    /// 套用批次操作並登記到 `undoManager`，⌘Z 復原、⇧⌘Z 重做。回傳改到的筆數。
    func apply(_ edit: RecordBatchEdit, to ids: Set<Record.ID>, undoManager: UndoManager?) -> Int {
        var revision = RecordRevision()
        update { revision = $0.apply(edit, to: ids) }
        registerUndo(of: revision, named: edit.actionName, in: undoManager)
        return revision.count
    }

    /// 復原也走 `update` 存檔，和一般修改一樣會同步。
    private func registerUndo(of revision: RecordRevision, named name: String, in undoManager: UndoManager?) {
        guard revision.count > 0, let undoManager else { return }
        undoManager.registerUndo(withTarget: self) { [weak undoManager] model in
            MainActor.assumeIsolated {
                var inverse = RecordRevision()
                model.update { inverse = $0.revert(revision) }
                model.registerUndo(of: inverse, named: name, in: undoManager)
            }
        }
        undoManager.setActionName(name)
    }
}

extension RecordBatchEdit {
    /// 「編輯」選單上復原與重做後面的字。
    var actionName: String {
        switch self {
        case .delete: "批次刪除"
        case .category: "批次修改類別"
        case .account: "批次修改帳戶"
        case .project: "批次修改專案"
        }
    }

    /// 做完後顯示的結果。
    func summary(changed: Int, selected: Int) -> String {
        let verb = self == .delete ? "刪除" : "修改"
        guard changed > 0 else { return "沒有可\(verb)的紀錄" }
        let skipped = selected > changed ? "，\(selected - changed) 筆未變更" : ""
        return "已\(verb) \(changed) 筆\(skipped)（⌘Z 復原）"
    }
}

/// 批次操作的選項，工具列與右鍵選單共用。
struct MacBatchActions: View {
    @Environment(AppModel.self) private var model
    let ids: Set<Record.ID>
    let perform: (RecordBatchEdit, Set<Record.ID>) -> Void

    var body: some View {
        let kinds = Set(model.ledger.records.filter { ids.contains($0.id) }.map(\.kind))
        // 代墊借還沒有類別。
        let categorized = Set(model.ledger.records.filter { ids.contains($0.id) && $0.loan == nil }.map(\.kind))
        Menu("修改類別") {
            ForEach([RecordKind.expense, .income].filter(categorized.contains), id: \.self) { kind in
                Section(kind.title) {
                    ForEach(model.ledger.categories.filter { $0.kind == kind }) { category in
                        Button(category.name) { perform(.category(category.id), ids) }
                    }
                }
            }
        }
        // 轉帳沒有類別，帳戶有兩個，都不能批次改。
        .disabled(categorized.isSubset(of: [.transfer]))
        .accessibilityIdentifier("batch-category")
        Menu("修改帳戶") {
            ForEach(model.ledger.accounts) { account in
                Button(account.name) { perform(.account(account.id), ids) }
            }
        }
        .disabled(kinds.isSubset(of: [.transfer]))
        .accessibilityIdentifier("batch-account")
        Menu("修改專案") {
            Button("無專案") { perform(.project(nil), ids) }
            ForEach(model.ledger.projects) { project in
                Button(project.name) { perform(.project(project.id), ids) }
            }
        }
        .accessibilityIdentifier("batch-project")
        Button("刪除", role: .destructive) { perform(.delete, ids) }
            .accessibilityIdentifier("batch-delete")
    }
}
