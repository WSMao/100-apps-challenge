import LedgerCore
import SwiftUI

struct AccountsView: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false
    @State private var refused = false
    @State private var collapsed: Set<AccountKind> = []
    @State private var updatingRate: String?
    @State private var newRate = ""

    var body: some View {
        NavigationStack {
            List {
                VStack(alignment: .leading, spacing: 4) {
                    Text("淨資產").font(.subheadline).foregroundStyle(.secondary)
                    let net = model.netWorth
                    Text(net.total.money).font(.system(size: 36, weight: .bold, design: .rounded))
                        .accessibilityIdentifier("netWorth")
                    if let warning = net.missingWarning {
                        Label(warning, systemImage: "exclamationmark.triangle")
                            .font(.caption).foregroundStyle(Theme.expense)
                    }
                    // 有外幣帳戶或款項的幣別都可以手動更新匯率。
                    ForEach(net.rates.map(\.currency) + net.missing, id: \.self) { currency in
                        let latest = net.rates.first { $0.currency == currency }
                        Button {
                            newRate = latest.map { "\($0.rate)" } ?? ""
                            updatingRate = currency
                        } label: {
                            Label(latest.map { "匯率 \($0.title)" } ?? "輸入 \(currency) 匯率", systemImage: "pencil")
                                .font(.caption)
                        }
                        .buttonStyle(.borderless)
                        .accessibilityIdentifier("rate-\(currency)")
                        if latest != nil, model.staleCurrencies.contains(currency) {
                            Text("\(currency) 匯率更新失敗，沿用上面這個").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    if model.ledger.holdings().contains(where: { $0.shares > 0 }) {
                        Text("股票以持股成本計入").font(.caption).foregroundStyle(.secondary)
                    }
                }
                .listRowBackground(Theme.card)

                NavigationLink {
                    HoldingsView()
                } label: {
                    HStack(spacing: 12) {
                        IconCircle(symbol: "chart.line.uptrend.xyaxis", color: Theme.accent)
                        Text("股票持股")
                        Spacer()
                        Text(model.ledger.holdingsCost.money)
                            .font(.system(.body, design: .rounded, weight: .semibold))
                    }
                }
                .accessibilityIdentifier("holdingsLink")
                .listRowBackground(Theme.card)

                LoansLink()

                ForEach(AccountKind.allCases, id: \.self) { kind in
                    let accounts = model.ledger.accounts.filter { $0.kind == kind }
                    if !accounts.isEmpty {
                        Section {
                            ForEach(collapsed.contains(kind) ? [] : accounts) { account in
                                NavigationLink {
                                    RecordListView(title: account.name, tradeAccountID: account.id) { $0.accountID == account.id || $0.toAccountID == account.id }
                                } label: {
                                    row(account)
                                }
                                .swipeActions {
                                    Button("刪除", role: .destructive) {
                                        model.update { refused = !$0.removeAccount(account.id) }
                                    }
                                }
                            }
                        } header: {
                            Button {
                                collapsed.formSymmetricDifference([kind])
                            } label: {
                                Label(kind.title, systemImage: collapsed.contains(kind) ? "plus" : "minus")
                            }
                            .foregroundStyle(.secondary)
                        }
                        .listRowBackground(Theme.card)
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("帳戶")
            .toolbar { Button("新增帳戶", systemImage: "plus") { adding = true } }
            .sheet(isPresented: $adding) { AccountForm() }
            .alert("更新 \(updatingRate ?? "") 匯率", isPresented: Binding(get: { updatingRate != nil }, set: { if !$0 { updatingRate = nil } }),
                   presenting: updatingRate) { currency in
                TextField("1 \(currency) 等於多少台幣", text: $newRate).keyboardType(.decimalPad)
                Button("取消", role: .cancel) {}
                Button("更新") {
                    if let rate = AmountKeypad(typing: newRate)?.value, rate > 0 { model.updateRate(currency, to: rate) }
                }
            }
            .alert("這個帳戶還有紀錄、股票買賣、週期收支或分期，無法刪除", isPresented: $refused) {
                Button("好", role: .cancel) {}
            }
        }
    }

    private func row(_ account: Account) -> some View {
        HStack(spacing: 12) {
            IconCircle(symbol: account.kind.symbol, color: account.kind.color)
            VStack(alignment: .leading, spacing: 2) {
                Text(account.name)
                if let cycle = account.billingCycle(containing: .now) {
                    let spent = model.ledger.spending(on: account.id, in: cycle)
                    Text("本期 \(spent.money(in: account.currency)) · \(cycle.statementDate.formatted(.dateTime.month().day())) 結帳 · \(cycle.dueDate.formatted(.dateTime.month().day())) 繳款")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            Spacer()
            let balance = model.ledger.balance(of: account.id)
            Text(balance.money(in: account.currency))
                .font(.system(.body, design: .rounded, weight: .semibold))
                .foregroundStyle(balance < 0 ? Theme.expense : .primary)
        }
    }
}

struct AccountForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var kind = AccountKind.cash
    @State private var balanceText = ""
    @State private var currency = Ledger.homeCurrency
    /// nil 代表沒改過，帶入已知匯率。
    @State private var typedRate: String?
    @State private var statementDay = 5
    @State private var dueDay = 20

    var body: some View {
        NavigationStack {
            Form {
                TextField("帳戶名稱", text: $name)
                Picker("類型", selection: $kind) {
                    ForEach(AccountKind.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                Picker("幣別", selection: $currency) {
                    ForEach(Ledger.supportedCurrencies, id: \.self) { Text($0).tag($0) }
                }
                .accessibilityIdentifier("accountCurrency")
                .onChange(of: currency) { typedRate = nil }
                LabeledContent("初始餘額") {
                    TextField("0", text: $balanceText)
                        .keyboardType(.numbersAndPunctuation)
                        .multilineTextAlignment(.trailing)
                        .accessibilityIdentifier("openingBalance")
                }
                if isForeign {
                    Section {
                        LabeledContent("匯率") {
                            TextField("1 \(currency) 等於多少台幣", text: Binding(get: { rateText }, set: { typedRate = $0 }))
                                .keyboardType(.decimalPad)
                                .multilineTextAlignment(.trailing)
                                .accessibilityIdentifier("openingRate")
                        }
                    } footer: {
                        if typedRate == nil, let suggestion { Text("帶入 \(suggestion.title)") }
                    }
                }
                if kind == .creditCard {
                    Stepper("結帳日：每月 \(statementDay) 日", value: $statementDay, in: 1...31)
                    Stepper("繳款日：每月 \(dueDay) 日", value: $dueDay, in: 1...31)
                }
            }
            .navigationTitle("新增帳戶")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("儲存") {
                        let isCard = kind == .creditCard
                        let account = Account(name: name.trimmingCharacters(in: .whitespaces), kind: kind, initialBalance: balance ?? 0,
                                              statementDay: isCard ? statementDay : nil, dueDay: isCard ? dueDay : nil,
                                              currencyCode: currency, openingRate: rate,
                                              // 帶入的匯率沿用它原本的日期。
                                              openingRateDate: typedRate == nil ? suggestion?.date ?? .now : .now)
                        model.update { $0.accounts.append(account) }
                        dismiss()
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty || balance == nil || (isForeign && rate == nil))
                }
            }
        }
    }

    /// 可以是負的；留空是 0。
    private var balance: Decimal? {
        balanceText.isEmpty ? 0 : Reconciliation.statementAmount(typing: balanceText)
    }
    private var isForeign: Bool { currency != Ledger.homeCurrency }
    private var suggestion: ExchangeRate? { model.ledger.latestRate(of: currency, quotes: model.quotes) }
    private var rateText: String { typedRate ?? suggestion.map { "\($0.rate)" } ?? "" }
    private var rate: Decimal? {
        AmountKeypad(typing: rateText)?.value.flatMap { $0 > 0 ? $0 : nil }
    }
}
