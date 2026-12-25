import SwiftUI

@main
struct FinwellMacApp: App {
    @State private var launch = AppModel.launch()
    @State private var showsEntry = false
    @State private var exporting = false

    private var isReady: Bool {
        if case .ready = launch { true } else { false }
    }

    var body: some Scene {
        // 單一視窗：帳本只有一本，⌘N 留給「記一筆」。
        Window("Finwell", id: "main") {
            Group {
                switch launch {
                case .ready(let model): MacRootView(showsEntry: $showsEntry).ledgerExporter(isPresented: $exporting).environment(model)
                case .unreadable(let reason): UnreadableLedgerView(reason: reason)
                }
            }
            .tint(Theme.accent)
            .frame(minWidth: 760, minHeight: 480)
        }
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("記一筆") { showsEntry = true }
                    .keyboardShortcut("n")
                    .disabled(!isReady)
            }
            CommandGroup(replacing: .importExport) {
                Button("匯出 CSV…") { exporting = true }
                    .keyboardShortcut("e", modifiers: [.command, .shift])
                    .disabled(!isReady)
            }
        }
    }
}
