import SwiftUI

/// The command list shown below the search field in command mode.
struct SlashCommandListView: View {
    @ObservedObject var model: MenuPanelModel

    var body: some View {
        let commands = model.commandMatches
        ScrollView {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(Array(commands.enumerated()), id: \.element) { index, command in
                    Button {
                        model.runCommand(command)
                    } label: {
                        HStack(spacing: 10) {
                            Image(systemName: command.symbolName).frame(width: 22)
                            Text("/\(command.name)").font(.body.monospaced().weight(.medium))
                            Text(command.title).foregroundStyle(.secondary)
                            Spacer(minLength: 0)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .background(
                            index == model.commandHighlight ? Color.accentColor.opacity(0.18) : .clear,
                            in: RoundedRectangle(cornerRadius: 6)
                        )
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("panel.command.\(command.name)")
                }
                if commands.isEmpty {
                    Text("沒有符合的指令").foregroundStyle(.secondary).padding(12)
                }
            }
            .padding(12)
        }
        .accessibilityIdentifier("panel.command-list")
    }
}

/// `/apps`: the Apps in a larger, multi-column grid for fast picking.
struct AppsPickerView: View {
    @ObservedObject var model: MenuPanelModel
    private let minimumCellWidth: CGFloat = 190
    private let spacing: CGFloat = 8

    var body: some View {
        let apps = model.pickerApplications
        GeometryReader { proxy in
            let columns = max(Int((proxy.size.width - 24 + spacing) / (minimumCellWidth + spacing)), 1)
            ScrollViewReader { scroller in
                ScrollView {
                    if apps.isEmpty {
                        Text(model.filter.appID != nil ? "已選擇 App,沒有可選項" : "沒有符合的 App")
                            .foregroundStyle(.secondary)
                            .padding(16)
                            .accessibilityIdentifier("panel.apps-picker.empty")
                    } else {
                        LazyVGrid(
                            columns: Array(repeating: GridItem(.flexible(), spacing: spacing), count: columns),
                            alignment: .leading, spacing: spacing
                        ) {
                            ForEach(apps) { app in
                                cell(app).id(app.id)
                            }
                        }
                        .padding(12)
                    }
                }
                .onChange(of: model.pickerHighlightID) { id in
                    if let id { scroller.scrollTo(id) }
                }
            }
            .onAppear { model.pickerColumns = columns }
            .onChange(of: columns) { model.pickerColumns = $0 }
        }
        .accessibilityIdentifier("panel.apps-picker")
    }

    private func cell(_ app: ShortcutApplication) -> some View {
        Button {
            model.selectApp(app.id)
        } label: {
            HStack(spacing: 10) {
                ApplicationIconView(application: app, size: 28)
                Text(app.name).font(.body).lineLimit(1)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(
                model.pickerHighlightID == app.id ? Color.accentColor.opacity(0.18) : Color(nsColor: .controlBackgroundColor),
                in: RoundedRectangle(cornerRadius: 8)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("panel.apps-picker.\(app.id)")
    }
}
