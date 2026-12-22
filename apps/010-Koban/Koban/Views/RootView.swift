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
    @State private var tab = AppTab.home
    @State private var selectedDay = Date.now
    @State private var entry: EntryRequest?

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
        .sheet(item: $entry) { request in
            EntryView(kind: request.kind, template: request.template, date: selectedDay)
        }
        .alert("注意", isPresented: Binding(get: { model.errorMessage != nil }, set: { if !$0 { model.errorMessage = nil } })) {
            Button("好", role: .cancel) {}
        } message: {
            Text(model.errorMessage ?? "")
        }
        #if DEBUG
        .onAppear {
            guard let screen = DebugOptions.screen else { return }
            if screen == "entry" { entry = EntryRequest() } else { tab = AppTab(rawValue: screen) ?? .home }
        }
        #endif
    }

    private var tabBar: some View {
        HStack(alignment: .bottom) {
            tabButton(.accounts, "帳戶", "creditcard.fill")
            tabButton(.projects, "專案", "folder.fill")
            addButton
            tabButton(.reports, "報表", "chart.pie.fill")
            tabButton(.settings, "設定", "gearshape.fill")
        }
        .padding(.top, 6)
        .background(.bar)
    }

    private func tabButton(_ target: AppTab, _ title: String, _ symbol: String) -> some View {
        Button { tab = target } label: {
            VStack(spacing: 3) {
                Image(systemName: symbol).font(.system(size: 20))
                Text(title).font(.caption2)
            }
            .foregroundStyle(tab == target ? Theme.accent : .secondary)
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.plain)
    }

    /// 在首頁時點按記一筆，在其他分頁點按回首頁；長按開快捷選單。
    private var addButton: some View {
        Menu {
            ForEach(model.ledger.templates) { template in
                Button(template.title, systemImage: "bookmark") {
                    entry = EntryRequest(kind: template.record.kind, template: template)
                }
            }
            Divider()
            Button("轉帳", systemImage: "arrow.left.arrow.right") { entry = EntryRequest(kind: .transfer) }
            Button("收入", systemImage: "plus.circle") { entry = EntryRequest(kind: .income) }
            Button("支出", systemImage: "minus.circle") { entry = EntryRequest(kind: .expense) }
        } label: {
            Image(systemName: tab == .home ? "plus" : "calendar")
                .font(.system(size: 26, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: 60, height: 60)
                .background(Theme.accent, in: .circle)
                .shadow(color: Theme.accent.opacity(0.4), radius: 8, y: 3)
        } primaryAction: {
            if tab == .home { entry = EntryRequest() } else { tab = .home }
        }
        .frame(maxWidth: .infinity)
        .accessibilityLabel(tab == .home ? "記一筆" : "回首頁")
        .accessibilityIdentifier("addButton")
    }
}
