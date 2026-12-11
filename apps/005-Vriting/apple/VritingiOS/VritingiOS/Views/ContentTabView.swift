import CoreKit
import SwiftUI

struct ContentTabView: View {
    @ObservedObject var model: VritingiOSAppModel

    var body: some View {
        TabView {
            DictationHomeView(model: model)
                .tabItem {
                    Label("Dictate", systemImage: "mic.fill")
                }

            HistoryListView(model: model)
                .tabItem {
                    Label("History", systemImage: "clock.arrow.circlepath")
                }

            PromptPresetsView(model: model)
                .tabItem {
                    Label("Prompts", systemImage: "sparkles")
                }

            SettingsView(model: model)
                .tabItem {
                    Label("Settings", systemImage: "gear")
                }
        }
        .sheet(isPresented: Binding(
            get: { model.isHUDPresented },
            set: { presented in
                if !presented {
                    model.dismissHUD()
                }
            }
        )) {
            DictationHUDView(model: model)
                .presentationDetents([.medium, .large])
        }
        .alert("Vriting Notice", isPresented: Binding(
            get: { model.lastErrorMessage != nil },
            set: { isPresented in
                if !isPresented {
                    model.lastErrorMessage = nil
                }
            }
        )) {
            Button("OK", role: .cancel) {
                model.lastErrorMessage = nil
            }
        } message: {
            Text(model.lastErrorMessage ?? "")
        }
    }
}
