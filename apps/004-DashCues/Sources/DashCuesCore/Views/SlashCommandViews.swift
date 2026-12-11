import SwiftUI

/// The command list shown below the search field in command mode.
struct SlashCommandListView: View {
    @ObservedObject var model: MenuPanelModel
    @Environment(\.panelTheme) private var theme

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
                                .foregroundStyle(Color(hex: theme.palette.blue))
                            Text("/\(command.name)").font(.body.monospaced().weight(.medium))
                                .foregroundStyle(Color(hex: theme.palette.accent))
                            Text(command.title).foregroundStyle(Color(hex: theme.palette.subtext))
                            Spacer(minLength: 0)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .background(
                            index == model.commandHighlight ? Color(hex: theme.palette.appHeader) : .clear,
                            in: RoundedRectangle(cornerRadius: 6)
                        )
                        .overlay(RoundedRectangle(cornerRadius: 6).stroke(
                            index == model.commandHighlight ? Color(hex: theme.palette.appBorder) : .clear, lineWidth: 1))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("panel.command.\(command.name)")
                }
                if commands.isEmpty {
                    Text("沒有符合的指令").foregroundStyle(Color(hex: theme.palette.subtext)).padding(12)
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
    @Environment(\.panelTheme) private var theme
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
                            .foregroundStyle(Color(hex: theme.palette.subtext))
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
                Text(app.name).font(.body).lineLimit(1).foregroundStyle(Color(hex: theme.palette.text))
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(
                Color(hex: model.pickerHighlightID == app.id ? theme.palette.appHeader : theme.palette.inner),
                in: RoundedRectangle(cornerRadius: 8)
            )
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(
                Color(hex: model.pickerHighlightID == app.id ? theme.palette.appBorder : theme.palette.border), lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("panel.apps-picker.\(app.id)")
    }
}
