import LedgerCore
import SwiftUI

extension View {
    /// 存不進去時告訴使用者原因。
    func refusalAlert(_ reason: Binding<String?>) -> some View {
        alert(reason.wrappedValue ?? "", isPresented: Binding(get: { reason.wrappedValue != nil },
                                                              set: { if !$0 { reason.wrappedValue = nil } })) {
            Button("好", role: .cancel) {}
        }
    }
}

struct CategoryIcon: View {
    var category: LedgerCore.Category?
    var size: CGFloat = 40

    var body: some View {
        Circle()
            .fill(category.map { Color(hex: $0.color) } ?? Color.gray)
            .frame(width: size, height: size)
            .overlay {
                Image(systemName: category?.symbol ?? "arrow.left.arrow.right")
                    .font(.system(size: size * 0.42, weight: .semibold))
                    .foregroundStyle(.white)
            }
            .accessibilityHidden(true)
    }
}

struct IconCircle: View {
    let symbol: String
    let color: Color
    var size: CGFloat = 40

    var body: some View {
        Circle()
            .fill(color)
            .frame(width: size, height: size)
            .overlay {
                Image(systemName: symbol)
                    .font(.system(size: size * 0.42, weight: .medium))
                    .foregroundStyle(.white)
            }
            .accessibilityHidden(true)
    }
}

struct Pill: View {
    let text: String
    let color: Color

    var body: some View {
        Text(text)
            .font(.caption2)
            .lineLimit(1)
            .padding(.horizontal, 8).padding(.vertical, 2)
            .overlay { Capsule().stroke(color.opacity(0.7)) }
    }
}

struct RecordRow: View {
    @Environment(AppModel.self) private var model
    let record: Record

    var body: some View {
        let category = model.category(record.categoryID)
        HStack(spacing: 12) {
            if record.loan == nil {
                CategoryIcon(category: record.kind == .transfer ? nil : category)
            } else {
                IconCircle(symbol: "person.2.fill", color: Theme.accent)
            }
            VStack(alignment: .leading, spacing: 4) {
                Text(record.title(category: category))
                if !subtitle.isEmpty {
                    Text(subtitle).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 4) {
                Text(record.amountText)
                    .font(.system(.body, design: .rounded, weight: .medium))
                    .foregroundStyle(Theme.color(for: record))
                HStack(spacing: 4) {
                    if let project = model.ledger.projects.first(where: { $0.id == record.projectID }) {
                        Pill(text: project.name, color: .pink)
                    }
                    Pill(text: model.account(record.accountID)?.name ?? "", color: Theme.accent)
                }
            }
        }
        .padding(.vertical, 2)
        .contentShape(Rectangle())
    }

    private var subtitle: String {
        if record.kind == .transfer { return "→ " + (model.account(record.toAccountID)?.name ?? "") }
        return [record.merchant, record.note].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

/// 點一下開明細卡片、左滑刪除的紀錄列。
struct EditableRecordRow: View {
    @Environment(AppModel.self) private var model
    let record: Record
    @State private var showsDetail = false

    var body: some View {
        Button { showsDetail = true } label: { RecordRow(record: record) }
            .buttonStyle(.plain)
            .accessibilityIdentifier("recordRow")
            .swipeActions {
                Button("刪除", role: .destructive) { model.update { $0.removeRecord(record.id) } }
            }
            .listRowBackground(Theme.card)
            .sheet(isPresented: $showsDetail) { RecordDetailView(recordID: record.id) }
    }
}

/// 類別色的明細卡片，上方是刪除、複製、編輯。
struct RecordDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let recordID: UUID
    @State private var editing = false
    @State private var confirmsDelete = false
    /// 複製被拒絕的原因。
    @State private var refusal: String?

    var body: some View {
        if let record = model.ledger.records.first(where: { $0.id == recordID }) {
            content(record)
                .refusalAlert($refusal)
                .fullScreenCover(isPresented: $editing) { EntryView(editing: record) }
        }
    }

    private func content(_ record: Record) -> some View {
        let category = record.kind == .transfer ? nil : model.category(record.categoryID)
        let color = category.map { Color(hex: $0.color) } ?? Color(hex: 0x8A6A4A)
        return VStack(spacing: 0) {
            VStack(spacing: 0) {
                HStack(spacing: 4) {
                    tool("xmark", "關閉") { dismiss() }
                    Spacer()
                    tool("trash", "刪除紀錄") { confirmsDelete = true }
                    tool("doc.on.doc", "複製") {
                        do {
                            let copy = try model.ledger.copy(of: record, on: .now, quotes: model.quotes)
                            model.update { $0.save(copy) }
                            dismiss()
                        } catch {
                            refusal = error.localizedDescription
                        }
                    }
                    tool("square.and.pencil", "編輯") { editing = true }
                }
                Spacer()
                Image(systemName: record.loan != nil ? "person.2.fill" : category?.symbol ?? "arrow.left.arrow.right")
                    .font(.system(size: 52, weight: .light))
                    .frame(width: 130, height: 130)
                    .overlay { Circle().stroke(.white, lineWidth: 2) }
                Text(record.loan?.action.title ?? category?.name ?? "轉帳").font(.title3).padding(.top, 16)
                Spacer()
            }
            .padding(12)
            .foregroundStyle(.white)
            .background(LinearGradient(colors: [color.opacity(0.85), color], startPoint: .topLeading, endPoint: .bottomTrailing))

            VStack(spacing: 12) {
                HStack {
                    Text(record.title(category: category)).font(.title3)
                    Spacer()
                    Text((record.kind == .expense ? "−" : record.kind == .income ? "+" : "") + record.amountText)
                        .font(.system(.title2, design: .rounded, weight: .medium))
                }
                Divider()
                LazyVGrid(columns: [GridItem(.flexible(), alignment: .leading), GridItem(.flexible(), alignment: .leading)],
                          alignment: .leading, spacing: 10) {
                    info("creditcard", model.account(record.accountID)?.name)
                    if record.kind == .transfer {
                        info("arrow.right.circle", model.account(record.toAccountID)?.name)
                    } else {
                        info("tag", model.ledger.projects.first { $0.id == record.projectID }?.name)
                    }
                    if let loan = record.loan {
                        info("person", loan.counterparty)
                    }
                    if let rate = record.rate {
                        info("arrow.triangle.2.circlepath", "匯率 \(rate.rateText)")
                    }
                    if let received = record.toAmount {
                        info("arrow.down.circle", "轉入 \(received.money(in: model.ledger.currency(of: record.toAccountID)))")
                    }
                    info("storefront", record.merchant)
                    info("calendar", record.date.slashTitle)
                    info("clock", record.date.formatted(date: .omitted, time: .shortened))
                }
                if !record.note.isEmpty {
                    Text(record.note).font(.callout).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .padding(20)
            .background(Theme.card)
        }
        .background(Theme.card)
        .presentationDetents([.large])
        .alert("刪除這筆紀錄？", isPresented: $confirmsDelete) {
            Button("刪除", role: .destructive) {
                dismiss()
                model.update { $0.removeRecord(record.id) }
            }
            Button("取消", role: .cancel) {}
        }
    }

    private func tool(_ symbol: String, _ label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.title3).fontWeight(.light).frame(width: 44, height: 44)
        }
        .accessibilityLabel(label)
    }

    private func info(_ symbol: String, _ text: String?) -> some View {
        Label(text.flatMap { $0.isEmpty ? nil : $0 } ?? "---", systemImage: symbol).font(.subheadline)
    }
}

struct RecordListView: View {
    @Environment(AppModel.self) private var model
    let title: String
    /// 帳戶頁另外列出用這個帳戶收付的股票買賣與現金股利。
    var tradeAccountID: UUID?
    let filter: (Record) -> Bool

    var body: some View {
        let records = model.ledger.records.filter(filter).sorted { $0.date > $1.date }
        let trades = model.ledger.trades.filter { $0.accountID == tradeAccountID }.sorted { $0.date > $1.date }
        let dividends = model.ledger.stockActions
            .filter { $0.accountID != nil && $0.accountID == tradeAccountID }.sorted { $0.date > $1.date }
        List {
            ForEach(records) { EditableRecordRow(record: $0) }
            if !trades.isEmpty {
                Section("股票買賣") {
                    ForEach(trades) { TradeRow(trade: $0) }
                }
                .listRowBackground(Theme.card)
            }
            if !dividends.isEmpty {
                Section("現金股利") {
                    ForEach(dividends) { StockActionRow(action: $0) }
                }
                .listRowBackground(Theme.card)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .overlay { if records.isEmpty && trades.isEmpty && dividends.isEmpty { ContentUnavailableView("沒有紀錄", systemImage: "tray") } }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct MonthSwitcher: View {
    @Binding var month: Date

    var body: some View {
        HStack(spacing: 16) {
            Button { shift(-1) } label: { Image(systemName: "chevron.left") }
                .accessibilityLabel("上個月")
            Text(month.monthTitle).font(.headline).frame(minWidth: 120)
            Button { shift(1) } label: { Image(systemName: "chevron.right") }
                .accessibilityLabel("下個月")
        }
        .buttonStyle(.plain)
    }

    private func shift(_ value: Int) {
        month = Calendar.current.date(byAdding: .month, value: value, to: month)!
    }
}

struct SummaryStrip: View {
    let totals: Totals

    var body: some View {
        VStack(spacing: 6) {
            HStack {
                item("支出", totals.expense, Theme.expense)
                item("收入", totals.income, Theme.income)
                item("結餘", totals.net, .primary)
            }
            if totals.unconverted > 0 {
                Text("有 \(totals.unconverted) 筆外幣紀錄缺匯率，未計入").font(.caption).foregroundStyle(Theme.expense)
            }
        }
        .padding(.vertical, 12)
        .background(Theme.card, in: .rect(cornerRadius: 16))
    }

    private func item(_ title: String, _ value: Decimal, _ color: Color) -> some View {
        VStack(spacing: 2) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Text(value.money)
                .font(.system(.headline, design: .rounded))
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity)
    }
}
