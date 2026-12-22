import LedgerCore
import SwiftUI

struct EntryView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    private let existing: Record?
    private let template: Template?
    @State private var draft: Record
    @State private var keypad: AmountKeypad
    @State private var warning: String?
    @FocusState private var typing: Bool

    init(kind: RecordKind = .expense, template: Template? = nil, date: Date = .now) {
        existing = nil
        self.template = template
        var record = template?.record ?? Record(kind: kind, amount: 0, date: date, accountID: UUID())
        record.id = UUID()
        // 沿用選取的日期，時間取現在
        let time = Calendar.current.dateComponents([.hour, .minute], from: .now)
        record.date = Calendar.current.date(bySettingHour: time.hour!, minute: time.minute!, second: 0, of: date) ?? date
        _draft = State(initialValue: record)
        _keypad = State(initialValue: AmountKeypad(value: record.amount))
    }

    init(editing record: Record) {
        existing = record
        template = nil
        _draft = State(initialValue: record)
        _keypad = State(initialValue: AmountKeypad(value: record.amount))
    }

    private var categories: [LedgerCore.Category] { model.ledger.categories.filter { $0.kind == draft.kind } }
    private var selectedCategory: LedgerCore.Category? { categories.first { $0.id == draft.categoryID } }

    var body: some View {
        VStack(spacing: 0) {
            topBar
            amountBar
            quickBar
            ScrollView {
                VStack(spacing: 12) {
                    if draft.kind != .transfer { categoryGrid }
                    details
                    actions
                }
                .padding()
            }
            if !typing {
                KeypadView(keypad: $keypad,
                           onSaveAndContinue: existing == nil ? { save(andContinue: true) } : nil,
                           onDone: { save(andContinue: false) })
            }
        }
        .background(Theme.background)
        .onAppear(perform: fillDefaults)
        .onChange(of: draft.kind) { fillDefaults() }
        .alert(warning ?? "", isPresented: Binding(get: { warning != nil }, set: { if !$0 { warning = nil } })) {
            Button("好", role: .cancel) {}
        }
    }

    private var topBar: some View {
        HStack {
            Button { dismiss() } label: { Image(systemName: "xmark").frame(width: 44, height: 44) }
                .accessibilityLabel("關閉")
            Picker("類型", selection: $draft.kind) {
                ForEach(RecordKind.allCases, id: \.self) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)
            Button { save(andContinue: false) } label: { Image(systemName: "checkmark").frame(width: 44, height: 44) }
                .accessibilityLabel("儲存")
        }
        .padding(.horizontal, 8)
        .padding(.top, 8)
    }

    private var amountBar: some View {
        HStack(spacing: 12) {
            CategoryIcon(category: draft.kind == .transfer ? nil : selectedCategory, size: 48)
            Text(draft.kind == .transfer ? "轉帳" : draft.subcategory ?? selectedCategory?.name ?? "")
                .font(.headline)
            Spacer()
            VStack(alignment: .trailing, spacing: 0) {
                Text(keypad.hasOperation ? keypad.expression : " ")
                    .font(.caption).foregroundStyle(.secondary)
                Text(keypad.value?.money ?? "無法除以零")
                    .font(.system(size: 40, weight: .semibold, design: .rounded))
                    .foregroundStyle(Theme.color(for: draft.kind))
                    .lineLimit(1)
                    .minimumScaleFactor(0.4)
                    .accessibilityIdentifier("amount")
            }
        }
        .padding()
        .contentShape(Rectangle())
        .onTapGesture { typing = false }
    }

    private var categoryGrid: some View {
        VStack(spacing: 10) {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 12) {
                ForEach(categories) { category in
                    Button {
                        draft.categoryID = category.id
                        draft.subcategory = nil
                        typing = false
                    } label: {
                        VStack(spacing: 4) {
                            CategoryIcon(category: category, size: 46)
                                .overlay { if draft.categoryID == category.id { Circle().stroke(Color.primary, lineWidth: 2).padding(-3) } }
                            Text(category.name).font(.caption)
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
            if let subcategories = selectedCategory?.subcategories, !subcategories.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        ForEach(subcategories, id: \.self) { name in
                            Button(name) { draft.subcategory = draft.subcategory == name ? nil : name }
                                .font(.subheadline)
                                .padding(.horizontal, 14).padding(.vertical, 7)
                                .background(draft.subcategory == name ? Theme.accent : Theme.background, in: .capsule)
                                .foregroundStyle(draft.subcategory == name ? .white : .primary)
                                .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
        .padding()
        .background(Theme.card, in: .rect(cornerRadius: 16))
    }

    /// 帳戶、日期、專案固定顯示在鍵盤上方，不用捲動就能改。
    private var quickBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                chip { accountPicker($draft.accountID) }
                if draft.kind == .transfer {
                    Image(systemName: "arrow.right").foregroundStyle(.secondary)
                    chip { accountPicker(Binding(get: { draft.toAccountID ?? draft.accountID }, set: { draft.toAccountID = $0 })) }
                }
                DatePicker("日期", selection: $draft.date, displayedComponents: .date).labelsHidden()
                chip {
                    Picker("專案", selection: $draft.projectID) {
                        Text("無專案").tag(UUID?.none)
                        ForEach(model.ledger.projects) { Text($0.name).tag(UUID?.some($0.id)) }
                    }
                    .labelsHidden()
                }
            }
            .padding(.horizontal)
        }
    }

    private func chip(@ViewBuilder content: () -> some View) -> some View {
        content().background(Theme.card, in: .capsule)
    }

    private var details: some View {
        VStack(spacing: 0) {
            row("名稱") { field("名稱", $draft.name) }
            row("商家") { field("商家", $draft.merchant) }
            row("備註") { field("備註", $draft.note) }
        }
        .padding(.horizontal)
        .background(Theme.card, in: .rect(cornerRadius: 16))
    }

    private var actions: some View {
        HStack {
            Button("存成範本", systemImage: "bookmark") { saveTemplate() }
            if let existing {
                Spacer()
                Button("刪除紀錄", systemImage: "trash", role: .destructive) {
                    model.update { $0.removeRecord(existing.id) }
                    dismiss()
                }
            }
        }
        .padding(.horizontal)
    }

    private func row(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        HStack {
            Text(title).foregroundStyle(.secondary)
            Spacer()
            content()
        }
        .frame(minHeight: 46)
    }

    private func field(_ title: String, _ text: Binding<String>) -> some View {
        TextField("輸入\(title)", text: text)
            .multilineTextAlignment(.trailing)
            .focused($typing)
            .submitLabel(.done)
    }

    private func accountPicker(_ selection: Binding<UUID>) -> some View {
        Picker("帳戶", selection: selection) {
            ForEach(model.ledger.accounts) { Text($0.name).tag($0.id) }
        }
        .labelsHidden()
    }

    private func fillDefaults() {
        let accounts = model.ledger.accounts
        if model.account(draft.accountID) == nil, let first = accounts.first { draft.accountID = first.id }
        if draft.kind == .transfer {
            if model.account(draft.toAccountID) == nil {
                draft.toAccountID = accounts.first { $0.id != draft.accountID }?.id
            }
        } else if selectedCategory == nil {
            draft.categoryID = categories.first?.id
            draft.subcategory = nil
        }
    }

    /// 整理成可存檔的紀錄；資料不完整時顯示原因並回傳 nil。
    private func validated() -> Record? {
        guard let amount = keypad.value, amount > 0 else {
            warning = "請輸入大於 0 的金額"
            return nil
        }
        var record = draft
        record.amount = amount
        guard model.account(record.accountID) != nil else {
            warning = "請先新增帳戶"
            return nil
        }
        if record.kind == .transfer {
            guard let target = record.toAccountID, target != record.accountID else {
                warning = "轉出與轉入帳戶不能相同"
                return nil
            }
            record.categoryID = nil
            record.subcategory = nil
        } else {
            record.toAccountID = nil
        }
        return record
    }

    private func save(andContinue: Bool) {
        guard let record = validated() else { return }
        model.update { $0.save(record) }
        if andContinue {
            draft.id = UUID()
            draft.name = ""
            draft.merchant = ""
            draft.note = ""
            keypad = AmountKeypad()
        } else {
            dismiss()
        }
    }

    private func saveTemplate() {
        guard let record = validated() else { return }
        let title = record.name.isEmpty ? record.subcategory ?? selectedCategory?.name ?? record.kind.title : record.name
        model.update { $0.templates.append(Template(title: title, record: record)) }
        warning = "已存成範本「\(title)」，長按中間按鈕即可使用"
    }
}
