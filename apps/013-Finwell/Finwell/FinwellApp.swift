import SwiftUI

@main
struct FinwellApp: App {
    @State private var launch = AppModel.launch()
    @AppStorage("appearance") private var appearance = Appearance.system

    var body: some Scene {
        WindowGroup {
            Group {
                switch launch {
                case .ready(let model): RootView().environment(model)
                case .unreadable(let reason): UnreadableLedgerView(reason: reason)
                }
            }
                .preferredColorScheme(appearance.colorScheme)
                .tint(Theme.accent)
        }
    }
}

enum Appearance: String, CaseIterable {
    case system, light, dark

    var title: String {
        switch self {
        case .system: "跟隨系統"
        case .light: "淺色"
        case .dark: "深色"
        }
    }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}
