import LedgerCore
import SwiftUI

enum SidebarItem: String, CaseIterable, Identifiable {
    case records, accounts, reconcile, projects, reports

    var id: Self { self }

    var title: String {
        switch self {
        case .records: "紀錄"
        case .accounts: "帳戶"
        case .reconcile: "對帳"
        case .projects: "專案"
        case .reports: "報表"
        }
    }

    var symbol: String {
        switch self {
        case .records: "list.bullet"
        case .accounts: "creditcard"
        case .reconcile: "checkmark.circle"
        case .projects: "folder"
        case .reports: "chart.xyaxis.line"
        }
    }
}

struct MacRootView: View {
    @Environment(AppModel.self) private var model
    @Binding var showsEntry: Bool
    @State private var selection: SidebarItem? = .records

    var body: some View {
        @Bindable var model = model
        NavigationSplitView {
            List(SidebarItem.allCases, selection: $selection) { item in
                Label(item.title, systemImage: item.symbol)
                    .accessibilityIdentifier("sidebar-\(item.rawValue)")
            }
            .navigationSplitViewColumnWidth(min: 160, ideal: 190)
        } detail: {
            let item = selection ?? .records
            Group {
                switch item {
                case .records: MacRecordsView()
                case .accounts: MacAccountsView()
                case .reconcile: MacReconcileView()
                case .projects: MacProjectsView()
                case .reports: MacReportsView()
                }
            }
            .navigationTitle(item.title)
            .toolbar {
                Button("記一筆", systemImage: "plus") { showsEntry = true }
                    .help("記一筆 (⌘N)")
            }
        }
        .sheet(isPresented: $showsEntry) { MacEntryView() }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            model.postDueRecords()
            Task { await model.refreshRates() }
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
    }
}
