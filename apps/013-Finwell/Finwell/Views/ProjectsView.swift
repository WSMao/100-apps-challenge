import LedgerCore
import SwiftUI

struct ProjectsView: View {
    @Environment(AppModel.self) private var model
    @State private var month = Date.now
    @State private var adding = false
    @State private var name = ""
    @State private var budget = ""

    var body: some View {
        NavigationStack {
            List {
                MonthSwitcher(month: $month).frame(maxWidth: .infinity).listRowBackground(Color.clear).listRowSeparator(.hidden)
                ForEach(model.ledger.projects) { project in
                    NavigationLink {
                        RecordListView(title: project.name) {
                            $0.projectID == project.id && Calendar.current.isDate($0.date, equalTo: month, toGranularity: .month)
                        }
                    } label: {
                        row(project)
                    }
                    .listRowBackground(Theme.card)
                    .swipeActions {
                        Button("刪除", role: .destructive) {
                            model.update { ledger in
                                ledger.projects.removeAll { $0.id == project.id }
                                for index in ledger.records.indices where ledger.records[index].projectID == project.id {
                                    ledger.records[index].projectID = nil
                                }
                            }
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("專案")
            .toolbar { Button("新增專案", systemImage: "plus") { adding = true } }
            .alert("新增專案", isPresented: $adding) {
                TextField("名稱", text: $name)
                TextField("每月預算（可留白）", text: $budget).keyboardType(.numberPad)
                Button("取消", role: .cancel) { reset() }
                Button("新增") {
                    let project = Project(name: name, monthlyBudget: AmountKeypad(typing: budget)?.value.flatMap { $0 > 0 ? $0 : nil })
                    if !name.isEmpty { model.update { $0.projects.append(project) } }
                    reset()
                }
            }
        }
    }

    private func reset() {
        name = ""
        budget = ""
    }

    private func row(_ project: Project) -> some View {
        let spent = model.ledger.spending(inProject: project.id, monthOf: month)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                IconCircle(symbol: "folder.fill", color: Theme.accent)
                Text(project.name)
                Spacer()
                Text(spent.money).font(.system(.title3, design: .rounded, weight: .semibold))
            }
            if let limit = project.monthlyBudget, limit > 0 {
                let ratio = NSDecimalNumber(decimal: spent / limit).doubleValue
                ProgressView(value: min(ratio, 1)).tint(ratio > 1 ? Theme.expense : Theme.accent)
                Text(spent > limit ? "超支 \((spent - limit).money)" : "剩餘 \((limit - spent).money) / 預算 \(limit.money)")
                    .font(.caption)
                    .foregroundStyle(spent > limit ? Theme.expense : .secondary)
            }
        }
        .padding(.vertical, 6)
    }
}
