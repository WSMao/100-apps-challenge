import CoreKit
import SwiftUI

struct SettingsView: View {
    @ObservedObject var model: VritingiOSAppModel
    @State private var customModelID: String = ""

    private let suggestedModels = [
        UserPreferences.defaultModelID,
        "gemini-3.5-flash-lite"
    ]

    var body: some View {
        NavigationStack {
            Form {
                Section("AI Output Preferences") {
                    Picker("Target Output Language", selection: Binding(
                        get: { model.preferences.targetLanguage },
                        set: { model.updateTargetLanguage($0) }
                    )) {
                        ForEach(TargetLanguage.allCases) { language in
                            Text(language.displayName).tag(language)
                        }
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Gemini Model ID")
                            .font(.subheadline)
                        TextField("gemini-4-hydrogen", text: $customModelID)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .onSubmit {
                                model.updateModelID(customModelID)
                            }
                        HStack(spacing: 8) {
                            ForEach(suggestedModels, id: \.self) { candidate in
                                Button(candidate) {
                                    customModelID = candidate
                                    model.updateModelID(candidate)
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.mini)
                            }
                        }
                    }
                }

                Section("Delivery & Pasteboard") {
                    Toggle("Mirror Structured Output to Pasteboard", isOn: Binding(
                        get: { model.preferences.mirrorOutputToPasteboard },
                        set: { model.updateMirrorOutputToPasteboard($0) }
                    ))
                    Text("Keeps a fallback copy on the iOS clipboard after every completed Dictation Session.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                Section("Permissions & Keyboard Setup") {
                    PermissionsOnboardingView(model: model)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                }

                Section("API Configuration") {
                    HStack {
                        Text("Build-Time GEMINI_API_KEY")
                        Spacer()
                        Text(model.isAPIKeyConfigured ? "Configured" : "Missing")
                            .foregroundStyle(model.isAPIKeyConfigured ? .green : .orange)
                            .font(.subheadline.weight(.medium))
                    }
                }
            }
            .navigationTitle("Settings")
            .onAppear {
                customModelID = model.preferences.modelID
                model.refreshPermissions()
            }
            .onChange(of: model.preferences.modelID) { _, newValue in
                customModelID = newValue
            }
            .onDisappear {
                if !customModelID.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    model.updateModelID(customModelID)
                }
            }
        }
    }
}
