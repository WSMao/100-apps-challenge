import LedgerCore
import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @AppStorage("appearance") private var appearance = Appearance.system
    @State private var exporting = false

    var body: some View {
        NavigationStack {
            List {
                Section("外觀") {
                    Picker("主題", selection: $appearance) {
                        ForEach(Appearance.allCases, id: \.self) { Text($0.title).tag($0) }
                    }
                }
                .listRowBackground(Theme.card)
                Section("管理") {
                    NavigationLink("類別") { CategoriesView() }
                    NavigationLink("記帳範本") { TemplatesView() }
                    NavigationLink("週期與分期") { SchedulesView() }
                }
                .listRowBackground(Theme.card)
                Section {
                    Button("匯出 CSV", systemImage: "square.and.arrow.up") { exporting = true }
                        .accessibilityIdentifier("exportCSV")
                } header: {
                    Text("備份")
                } footer: {
                    Text("把整本帳存成一個檔案。檔案沒有加密，請自行保管。")
                }
                .listRowBackground(Theme.card)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("設定")
            .ledgerExporter(isPresented: $exporting)
        }
    }
}

struct TemplatesView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        List {
            ForEach(model.ledger.templates) { template in
                LabeledContent(template.title, value: template.record.amount.money)
            }
            .onDelete { offsets in model.update { $0.templates.remove(atOffsets: offsets) } }
        }
        .overlay {
            if model.ledger.templates.isEmpty {
                ContentUnavailableView("還沒有範本", systemImage: "bookmark", description: Text("記帳畫面中點「存成範本」"))
            }
        }
        .navigationTitle("記帳範本")
    }
}

struct CategoriesView: View {
    @Environment(AppModel.self) private var model
    @State private var adding: RecordKind?
    @State private var name = ""

    var body: some View {
        List {
            ForEach([RecordKind.expense, .income], id: \.self) { kind in
                Section(kind.title) {
                    ForEach(model.ledger.categories.filter { $0.kind == kind }) { category in
                        NavigationLink {
                            SubcategoriesView(categoryID: category.id)
                        } label: {
                            HStack {
                                CategoryIcon(category: category, size: 32)
                                Text(category.name)
                            }
                        }
                    }
                    Button("新增\(kind.title)類別", systemImage: "plus") { adding = kind }
                }
            }
        }
        .navigationTitle("類別")
        .alert("新增類別", isPresented: Binding(get: { adding != nil }, set: { if !$0 { adding = nil } })) {
            TextField("名稱", text: $name)
            Button("取消", role: .cancel) { name = "" }
            Button("新增") {
                if let kind = adding, !name.isEmpty {
                    let category = LedgerCore.Category(kind: kind, name: name, symbol: "tag.fill", color: 0x6C7A89)
                    model.update { $0.categories.append(category) }
                }
                name = ""
            }
        }
    }
}

struct SubcategoriesView: View {
    @Environment(AppModel.self) private var model
    let categoryID: UUID
    @State private var adding = false
    @State private var name = ""

    var body: some View {
        let category = model.category(categoryID)
        List {
            ForEach(category?.subcategories ?? [], id: \.self) { Text($0) }
                .onDelete { offsets in change { $0.remove(atOffsets: offsets) } }
                .onMove { source, target in change { $0.move(fromOffsets: source, toOffset: target) } }
            Button("新增子類別", systemImage: "plus") { adding = true }
        }
        .navigationTitle(category?.name ?? "")
        .toolbar { EditButton() }
        .alert("新增子類別", isPresented: $adding) {
            TextField("名稱", text: $name)
            Button("取消", role: .cancel) { name = "" }
            Button("新增") {
                let new = name
                if !new.isEmpty { change { if !$0.contains(new) { $0.append(new) } } }
                name = ""
            }
        }
    }

    private func change(_ edit: (inout [String]) -> Void) {
        model.update { ledger in
            guard let index = ledger.categories.firstIndex(where: { $0.id == categoryID }) else { return }
            edit(&ledger.categories[index].subcategories)
        }
    }
}
