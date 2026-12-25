import LedgerCore
import SwiftUI

enum AppTab: String {
    case accounts, projects, home, reports, settings
}

struct EntryRequest: Identifiable {
    let id = UUID()
    var kind: RecordKind = .expense
    var template: Template?
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @State private var tab = AppTab.home
    @State private var selectedDay = Date.now
    @State private var entry: EntryRequest?
    @State private var showsTemplates = false
    #if DEBUG
    @State private var debugDetail: Record?
    #endif

    var body: some View {
        @Bindable var model = model
        Group {
            switch tab {
            case .accounts: AccountsView()
            case .projects: ProjectsView()
            case .home: HomeView(selectedDay: $selectedDay)
            case .reports: ReportsView()
            case .settings: SettingsView()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .safeAreaInset(edge: .bottom, spacing: 0) { tabBar }
        .fullScreenCover(item: $entry) { request in
            EntryView(kind: request.kind, template: request.template, date: selectedDay)
        }
        .sheet(isPresented: $showsTemplates) { QuickTemplatesView(date: selectedDay) }
        .onChange(of: scenePhase) {
            if scenePhase == .active {
                model.postDueRecords()
                Task { await model.refreshRates() }
            }
        }
        .task { await model.refreshRates() }
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged).receive(on: RunLoop.main)) { _ in
            model.postDueRecords()
        }
        .alert("注意", isPresented: Binding(get: { model.errorMessage != nil }, set: { if !$0 { model.errorMessage = nil } })) {
            Button("好", role: .cancel) {}
        } message: {
            Text(model.errorMessage ?? "")
        }
        #if DEBUG
        .onAppear {
            switch DebugOptions.screen {
            case "entry": entry = EntryRequest()
            case "transfer": entry = EntryRequest(kind: .transfer)
            case "templates": showsTemplates = true
            case "detail": debugDetail = model.ledger.records.first
            case let screen?: tab = AppTab(rawValue: screen) ?? .home
            case nil: break
            }
        }
        .sheet(item: $debugDetail) { RecordDetailView(recordID: $0.id) }
        #endif
    }

    private var tabBar: some View {
        HStack {
            tabButton(.accounts, "帳戶", "creditcard")
            tabButton(.projects, "專案", "folder")
            addButton
            tabButton(.reports, "報表", "chart.xyaxis.line")
            tabButton(.settings, "設定", "slider.horizontal.3")
        }
        .padding(.top, 6)
        .background(Theme.background)
    }

    private func tabButton(_ target: AppTab, _ title: String, _ symbol: String) -> some View {
        Button { tab = target } label: {
            Image(systemName: symbol)
                .font(.system(size: 21, weight: .light))
                .foregroundStyle(tab == target ? Theme.accent : .secondary)
                .frame(maxWidth: .infinity, minHeight: 48)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
    }

    /// 在首頁時點按記一筆，在其他分頁點按回首頁；長按開快捷選單。
    private var addButton: some View {
        Menu {
            Button("轉帳", systemImage: "arrow.left.arrow.right") { entry = EntryRequest(kind: .transfer) }
            Button("收入", systemImage: "arrow.down.circle") { entry = EntryRequest(kind: .income) }
            Button("範本快捷", systemImage: "star") { showsTemplates = true }
        } label: {
            Image(systemName: tab == .home ? "plus" : "house")
                .font(.system(size: 26, weight: .light))
                .foregroundStyle(.primary)
                .frame(width: 64, height: 64)
                .background(Theme.card, in: .circle)
                .overlay { Circle().stroke(Theme.accent.opacity(0.45), lineWidth: 2) }
        } primaryAction: {
            if tab == .home { entry = EntryRequest() } else { tab = .home }
        }
        .frame(maxWidth: .infinity)
        .accessibilityLabel(tab == .home ? "記一筆" : "回首頁")
        .accessibilityIdentifier("addButton")
    }
}

/// 範本卡片牆：點卡片帶入記帳畫面，點右下角勾勾直接記一筆。
struct QuickTemplatesView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let date: Date
    @State private var query = ""
    @State private var editing: Template?
    @State private var added: String?
    @State private var refusal: String?

    var body: some View {
        NavigationStack {
            let templates = model.ledger.templates.filter { query.isEmpty || $0.title.localizedCaseInsensitiveContains(query) }
            ScrollView {
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
                    ForEach(templates) { card($0) }
                }
                .padding()
            }
            .background(Theme.background)
            .overlay {
                if templates.isEmpty {
                    ContentUnavailableView("沒有範本", systemImage: "star", description: Text("記帳時點名稱欄位右側的 ☆ 建立"))
                }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "請輸入範本名稱")
            .navigationTitle("範本快捷")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("關閉", systemImage: "xmark") { dismiss() }
                }
            }
            .fullScreenCover(item: $editing) { EntryView(template: $0, date: date) }
            .refusalAlert($refusal)
            .alert(added.map { "已新增「\($0)」" } ?? "", isPresented: Binding(get: { added != nil }, set: { if !$0 { added = nil } })) {
                Button("好", role: .cancel) {}
            }
        }
    }

    private func card(_ template: Template) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Button { editing = template } label: {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .top) {
                        CategoryIcon(category: model.category(template.record.categoryID), size: 38)
                        Spacer()
                        Text(model.account(template.record.accountID)?.name ?? "")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    Text(template.title).font(.subheadline)
                    Text(template.record.amountText)
                        .font(.system(.title3, design: .rounded, weight: .semibold))
                        .foregroundStyle(Theme.color(for: template.record.kind))
                }
            }
            .buttonStyle(.plain)
            HStack {
                Spacer()
                Button {
                    do {
                        let record = try model.ledger.copy(of: template.record, on: .onDay(date), quotes: model.quotes)
                        model.update { $0.save(record) }
                        added = template.title
                    } catch {
                        refusal = error.localizedDescription
                    }
                } label: {
                    Image(systemName: "checkmark.circle.fill").font(.title2)
                }
                .accessibilityLabel("直接新增\(template.title)")
            }
        }
        .padding(12)
        .background(Theme.card, in: .rect(cornerRadius: 14))
    }
}

extension Date {
    /// 指定日期配上現在的時分。
    static func onDay(_ day: Date) -> Date {
        let time = Calendar.current.dateComponents([.hour, .minute], from: .now)
        return Calendar.current.date(bySettingHour: time.hour!, minute: time.minute!, second: 0, of: day) ?? day
    }
}
