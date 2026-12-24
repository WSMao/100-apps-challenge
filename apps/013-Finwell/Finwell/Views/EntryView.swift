import LedgerCore
import SwiftUI

struct EntryView: View {
    private enum Field { case counterparty, name, merchant, note, rate, received }

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    private let existing: Record?
    @State private var draft: Record
    @State private var keypad: AmountKeypad
    @State private var choosingCategory: Bool
    @State private var showsKeypad: Bool
    @State private var warning: String?
    @State private var exchange: ExchangeInput
    /// 收回或償還時，預選這個幣別的帳戶。
    private var settlingCurrency: String?
    @FocusState private var focus: Field?

    init(kind: RecordKind = .expense, template: Template? = nil, date: Date = .now) {
        existing = nil
        var record = template?.record ?? Record(kind: kind, amount: 0, date: date, accountID: UUID())
        record.id = UUID()
        record.date = .onDay(date)
        _draft = State(initialValue: record)
        _keypad = State(initialValue: AmountKeypad(value: record.amount))
        _choosingCategory = State(initialValue: template == nil)
        _showsKeypad = State(initialValue: true)
        _exchange = State(initialValue: ExchangeInput())
    }

    /// 從應收應付清單收回或償還：預先填好對象與未結金額，可改成部分金額。
    init(settling loan: Loan, amount: Decimal, currency: String = Ledger.homeCurrency) {
        existing = nil
        settlingCurrency = currency
        _exchange = State(initialValue: ExchangeInput())
        _draft = State(initialValue: Record(loan: loan, amount: amount, date: .now, accountID: UUID()))
        _keypad = State(initialValue: AmountKeypad(value: amount))
        _choosingCategory = State(initialValue: false)
        _showsKeypad = State(initialValue: true)
    }

    init(editing record: Record) {
        existing = record
        _exchange = State(initialValue: ExchangeInput(editing: record))
        _draft = State(initialValue: record)
        _keypad = State(initialValue: AmountKeypad(value: record.amount))
        _choosingCategory = State(initialValue: false)
        _showsKeypad = State(initialValue: false)
    }

    private var categories: [LedgerCore.Category] { model.ledger.categories.filter { $0.kind == draft.kind } }
    private var selectedCategory: LedgerCore.Category? { categories.first { $0.id == draft.categoryID } }

    var body: some View {
        VStack(spacing: 0) {
            topBar
            if existing == nil { kindTabs }
            ScrollView {
                VStack(spacing: 10) {
                    if draft.loan != nil {
                        loanFields
                    } else if draft.kind == .transfer {
                        transferAccounts
                    } else if choosingCategory {
                        categoryGrid
                    } else {
                        chosenCategory
                    }
                    form
                }
                .padding(12)
            }
            .scrollDismissesKeyboard(.interactively)
            if showsKeypad && focus == nil {
                KeypadView(keypad: $keypad,
                           recent: model.ledger.recentAmounts(draft.kind, currency: currency, limit: 10),
                           onSaveAndContinue: existing == nil ? { save(andContinue: true) } : nil,
                           onDone: { save(andContinue: false) })
            }
        }
        .background(Theme.background)
        .onAppear {
            if let settlingCurrency, let account = model.ledger.accounts.first(where: { $0.currency == settlingCurrency }) {
                draft.accountID = account.id
            }
            fillDefaults()
        }
        // 換了幣別，手填的匯率與轉入金額就不適用了。
        .onChange(of: [ExchangeInput.fields(for: draft, in: model.ledger).source,
                       ExchangeInput.fields(for: draft, in: model.ledger).target]) { old, _ in
            if old.first != nil { exchange = ExchangeInput() }
        }
        .onChange(of: draft.kind) {
            choosingCategory = true
            fillDefaults()
        }
        .onChange(of: draft.loan == nil) {
            choosingCategory = true
            fillDefaults()
        }
        .alert(warning ?? "", isPresented: Binding(get: { warning != nil }, set: { if !$0 { warning = nil } })) {
            Button("好", role: .cancel) {}
        }
    }

    private var topBar: some View {
        ZStack {
            Text(existing == nil ? "新增記錄" : "編輯記錄").font(.headline)
            HStack {
                Button { dismiss() } label: { Image(systemName: "xmark").frame(width: 44, height: 44) }
                    .accessibilityLabel("關閉")
                Spacer()
                Button { save(andContinue: false) } label: { Image(systemName: "checkmark").frame(width: 44, height: 44) }
                    .accessibilityLabel("儲存")
            }
            .font(.title3.weight(.light))
            .foregroundStyle(.primary)
        }
        .padding(.horizontal, 8)
    }

    private var kindTabs: some View {
        HStack(spacing: 0) {
            ForEach(RecordKind.allCases, id: \.self) { kind in
                tab(kind.title, selected: draft.loan == nil && draft.kind == kind) {
                    draft.loan = nil
                    draft.kind = kind
                }
            }
            tab("借還", selected: draft.loan != nil) {
                guard draft.loan == nil else { return }
                draft.loan = Loan(action: .advance, counterparty: "")
                draft.kind = .expense
            }
        }
        .overlay(alignment: .bottom) { Rectangle().fill(Theme.line).frame(height: 0.5) }
    }

    private func tab(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Text(title).foregroundStyle(selected ? .primary : .secondary)
                Rectangle().fill(selected ? Theme.accent : .clear).frame(height: 2)
            }
            .frame(maxWidth: .infinity, minHeight: 36, alignment: .bottom)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // MARK: - 代墊借還

    private var loanFields: some View {
        let action = Binding(get: { draft.loan?.action ?? .advance }, set: {
            draft.loan?.action = $0
            draft.kind = $0.kind
        })
        let counterparty = Binding(get: { draft.loan?.counterparty ?? "" }, set: { draft.loan?.counterparty = $0 })
        let known = model.ledger.counterparties
        return VStack(spacing: 8) {
            Picker("動作", selection: action) {
                ForEach(LoanAction.allCases, id: \.self) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)
            box {
                TextField("對象", text: counterparty).focused($focus, equals: .counterparty)
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("counterparty")
                if !known.isEmpty {
                    Menu {
                        ForEach(known, id: \.self) { name in Button(name) { counterparty.wrappedValue = name } }
                    } label: {
                        Image(systemName: "person.2")
                    }
                    .accessibilityLabel("選擇對象")
                }
            }
            if action.wrappedValue.settles != nil {
                let left = model.ledger.outstanding(action.wrappedValue, with: counterparty.wrappedValue, currency: currency,
                                                    excluding: draft.id)
                Text("未結 \(left.money(in: currency))").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    // MARK: - 類別

    private var categoryGrid: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 8) {
            ForEach(categories) { category in
                Button {
                    draft.categoryID = category.id
                    draft.subcategory = nil
                    focus = nil
                    choosingCategory = false
                    showsKeypad = true
                } label: {
                    VStack(spacing: 4) {
                        CategoryIcon(category: category, size: 42)
                        Text(category.name).font(.caption).foregroundStyle(.secondary)
                    }
                }
                .buttonStyle(.plain)
            }
        }
        
    }

    /// 選好類別後收合成一顆圖示，點一下重新選；右側是子類別。
    private var chosenCategory: some View {
        HStack(alignment: .top, spacing: 12) {
            Button { choosingCategory = true } label: {
                VStack(spacing: 4) {
                    CategoryIcon(category: selectedCategory, size: 56)
                    Text(draft.subcategory ?? selectedCategory?.name ?? "").font(.caption)
                }
                .frame(minWidth: 64)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("更換類別")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    ForEach(selectedCategory?.subcategories ?? [], id: \.self) { name in
                        Button(name) { draft.subcategory = draft.subcategory == name ? nil : name }
                            .font(.subheadline)
                            .padding(.horizontal, 14).padding(.vertical, 7)
                            .background(draft.subcategory == name ? Theme.accent : Theme.card, in: .capsule)
                            .foregroundStyle(draft.subcategory == name ? .white : .primary)
                            .buttonStyle(.plain)
                    }
                }
                .frame(height: 56)
            }
        }
    }

    // MARK: - 轉帳

    private var transferAccounts: some View {
        let target = Binding(get: { draft.toAccountID ?? draft.accountID }, set: { draft.toAccountID = $0 })
        return HStack(alignment: .top) {
            accountCircle("轉出帳戶", $draft.accountID)
            Button {
                guard let to = draft.toAccountID else { return }
                draft.toAccountID = draft.accountID
                draft.accountID = to
            } label: {
                Image(systemName: "arrow.left.arrow.right")
                    .frame(width: 36, height: 36)
                    .overlay { Circle().stroke(Theme.line) }
            }
            .padding(.top, 26)
            .accessibilityLabel("對調帳戶")
            accountCircle("轉入帳戶", target)
        }
        .padding(.vertical, 8)
    }

    private func accountCircle(_ label: String, _ selection: Binding<UUID>) -> some View {
        Menu {
            Picker(label, selection: selection) {
                ForEach(model.ledger.accounts) { Text($0.name).tag($0.id) }
            }
        } label: {
            VStack(spacing: 8) {
                let account = model.account(selection.wrappedValue)
                IconCircle(symbol: account?.kind.symbol ?? "questionmark", color: account?.kind.color ?? .gray, size: 88)
                Text(account?.name ?? "選擇帳戶").foregroundStyle(.primary)
                Text(label).font(.caption).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity)
        }
    }

    // MARK: - 欄位

    private var form: some View {
        VStack(spacing: 8) {
            Button {
                focus = nil
                showsKeypad = true
            } label: {
                box(highlighted: showsKeypad && focus == nil) {
                    if keypad.hasOperation {
                        Text(keypad.expression).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Text(keypad.expression.isEmpty ? "金額" : keypad.value?.money(in: currency) ?? "無法除以零")
                        .font(.system(.title2, design: .rounded))
                        .foregroundStyle(keypad.expression.isEmpty ? .secondary : Theme.color(for: draft.kind))
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                        .accessibilityIdentifier("amount")
                }
            }
            .buttonStyle(.plain)

            exchangeFields

            HStack(spacing: 8) {
                if draft.kind != .transfer {
                    menuBox("帳戶", model.account(draft.accountID)?.name ?? "帳戶", selection: $draft.accountID) {
                        ForEach(model.ledger.accounts) { Text($0.name).tag($0.id) }
                    }
                }
                menuBox("專案", model.ledger.projects.first { $0.id == draft.projectID }?.name ?? "無專案", selection: $draft.projectID) {
                    Text("無專案").tag(UUID?.none)
                    ForEach(model.ledger.projects) { Text($0.name).tag(UUID?.some($0.id)) }
                }
            }
            box {
                TextField("名稱", text: $draft.name).focused($focus, equals: .name)
                    .multilineTextAlignment(.trailing)
                Button { saveTemplate() } label: { Image(systemName: "star") }
                    .accessibilityLabel("存成範本")
            }

            box {
                TextField("商家", text: $draft.merchant).focused($focus, equals: .merchant)
                    .multilineTextAlignment(.center)
            }
            HStack(spacing: 8) {
                box { DatePicker("日期", selection: $draft.date, displayedComponents: .date).labelsHidden().frame(maxWidth: .infinity) }
                box { DatePicker("時間", selection: $draft.date, displayedComponents: .hourAndMinute).labelsHidden().frame(maxWidth: .infinity) }
            }
            TextField("備註", text: $draft.note, axis: .vertical)
                .focused($focus, equals: .note)
                .lineLimit(3...6)
                .padding(12)
                .overlay { RoundedRectangle(cornerRadius: 12).stroke(Theme.line) }
        }
    }

    private var currency: String { model.ledger.currency(of: draft.accountID) }

    @ViewBuilder private var exchangeFields: some View {
        let fields = ExchangeInput.fields(for: draft, in: model.ledger)
        if fields.needsReceived {
            box {
                Text("轉入 \(fields.target)").foregroundStyle(.secondary)
                TextField("實際收到的金額", text: Binding(
                    get: { exchange.receivedText(for: draft, amount: keypad.value, in: model.ledger, quotes: model.quotes) },
                    set: { exchange.typedReceived = $0 }))
                    .keyboardType(.decimalPad)
                    .focused($focus, equals: .received)
                    .multilineTextAlignment(.trailing)
                    .accessibilityIdentifier("receivedAmount")
            }
        }
        if fields.needsRate {
            box {
                Text("匯率").foregroundStyle(.secondary)
                TextField("1 \(fields.source) 等於多少台幣", text: Binding(
                    get: { exchange.rateText(for: draft, in: model.ledger, quotes: model.quotes) },
                    set: { exchange.typedRate = $0 }))
                    .keyboardType(.decimalPad)
                    .focused($focus, equals: .rate)
                    .multilineTextAlignment(.trailing)
                    .accessibilityIdentifier("rate")
            }
            if exchange.typedRate == nil, let suggestion = exchange.suggestion(for: draft, in: model.ledger, quotes: model.quotes) {
                Text("帶入 \(suggestion.title)").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func box(highlighted: Bool = false, @ViewBuilder content: () -> some View) -> some View {
        HStack { content() }
            .padding(.horizontal, 12)
            .frame(maxWidth: .infinity, minHeight: 46)
            .contentShape(Rectangle())
            .overlay { RoundedRectangle(cornerRadius: 12).stroke(highlighted ? Theme.accent : Theme.line) }
    }

    private func menuBox<Value: Hashable>(_ label: String, _ title: String, selection: Binding<Value>,
                                          @ViewBuilder options: () -> some View) -> some View {
        Menu {
            Picker(label, selection: selection, content: options)
        } label: {
            box { Text(title).foregroundStyle(.primary).frame(maxWidth: .infinity) }
        }
        .accessibilityLabel("\(label)：\(title)")
    }

    // MARK: - 儲存

    private func fillDefaults() {
        draft = model.ledger.withDefaults(draft)
    }

    /// 整理成可存檔的紀錄；資料不完整時顯示原因並回傳 nil。
    private func validated() -> Record? {
        do {
            let filled = exchange.applied(to: draft, amount: keypad.value, in: model.ledger, quotes: model.quotes)
            return try model.ledger.validated(filled, amount: keypad.value)
        } catch {
            warning = error.localizedDescription
            return nil
        }
    }

    private func save(andContinue: Bool) {
        guard let record = validated() else { return }
        model.update { $0.save(record) }
        if andContinue {
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            draft.id = UUID()
            draft.name = ""
            draft.merchant = ""
            draft.note = ""
            keypad = AmountKeypad()
            exchange = ExchangeInput()
            choosingCategory = true
        } else {
            dismiss()
        }
    }

    private func saveTemplate() {
        guard let record = validated() else { return }
        let title = record.loan != nil ? record.title(category: nil)
            : record.name.isEmpty ? record.subcategory ?? selectedCategory?.name ?? record.kind.title : record.name
        model.update { $0.templates.append(Template(title: title, record: record)) }
        warning = "已存成範本「\(title)」，長按中間按鈕即可使用"
    }
}

extension AccountKind {
    var symbol: String {
        switch self {
        case .cash: "banknote"
        case .bank: "building.columns"
        case .eWallet: "iphone"
        case .creditCard: "creditcard"
        }
    }

    var color: Color {
        switch self {
        case .cash: Color(hex: 0xC99A4B)
        case .bank: Color(hex: 0x4F8FBF)
        case .eWallet: Color(hex: 0x5FA98C)
        case .creditCard: Color(hex: 0xB36A8C)
        }
    }
}
