import Combine
import SwiftUI

/// State and keyboard handling of the /sort and /view overlays. While open it is modal: every key is
/// consumed here (↑↓ move, Space/Enter toggle, ←→ adjust, Esc closes).
@MainActor
final class PanelOverlayController: ObservableObject {
    @Published private(set) var kind: PanelOverlayKind?
    @Published private(set) var highlight = 0
    let settings: PanelSettingsStore

    init(settings: PanelSettingsStore) { self.settings = settings }

    var isOpen: Bool { kind != nil }
    var rows: [PanelSettingRow] { kind?.rows ?? [] }

    func open(_ kind: PanelOverlayKind) {
        self.kind = kind
        highlight = 0
    }

    func close() { kind = nil }

    func activate(_ row: PanelSettingRow) {
        if let index = rows.firstIndex(of: row) { highlight = index }
        settings.update { row.activate(&$0) }
    }

    /// Returns true when the key was consumed (always, while the overlay is open).
    func handle(keyCode: UInt16) -> Bool {
        guard isOpen else { return false }
        let rows = self.rows
        switch keyCode {
        case PanelKey.escape: close()
        case PanelKey.downArrow: highlight = min(highlight + 1, rows.count - 1)
        case PanelKey.upArrow: highlight = max(highlight - 1, 0)
        case PanelKey.space, PanelKey.returnKey, PanelKey.keypadEnter:
            if rows.indices.contains(highlight) { activate(rows[highlight]) }
        case PanelKey.leftArrow, PanelKey.rightArrow:
            if rows.indices.contains(highlight) {
                let delta = keyCode == PanelKey.rightArrow ? 1 : -1
                settings.update { rows[highlight].adjust(&$0, by: delta) }
            }
        default: break
        }
        return true
    }
}

struct PanelSettingsOverlayView: View {
    @ObservedObject var overlay: PanelOverlayController
    @ObservedObject var settingsStore: PanelSettingsStore

    var body: some View {
        if let kind = overlay.kind {
            ZStack {
                Color.black.opacity(0.15)
                    .contentShape(Rectangle())
                    .onTapGesture { overlay.close() }
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text("/\(kind.commandName) · \(kind.title)").font(.headline)
                        Spacer()
                        Button { overlay.close() } label: { Image(systemName: "xmark.circle.fill") }
                            .buttonStyle(.plain)
                            .foregroundStyle(.secondary)
                            .accessibilityIdentifier("panel.overlay.close")
                    }
                    .padding(.bottom, 4)
                    ForEach(Array(overlay.rows.enumerated()), id: \.element) { index, row in
                        rowView(row, highlighted: index == overlay.highlight)
                    }
                    Text("↑↓ 移動 · 空白鍵/Enter 切換 · ←→ 調整 · Esc 關閉")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .padding(.top, 6)
                }
                .padding(14)
                .frame(width: 340)
                .background(Color(nsColor: .windowBackgroundColor), in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color(nsColor: .separatorColor)))
                .shadow(radius: 12)
                .accessibilityIdentifier("panel.overlay.\(kind.commandName)")
            }
        }
    }

    private func rowView(_ row: PanelSettingRow, highlighted: Bool) -> some View {
        let settings = settingsStore.settings
        return Button {
            overlay.activate(row)
        } label: {
            HStack(spacing: 8) {
                if row.isCheckbox {
                    Image(systemName: row.isOn(settings) ? "checkmark.square.fill" : "square")
                        .foregroundStyle(row.isOn(settings) ? Color.accentColor : .secondary)
                }
                Text(row.title)
                Spacer(minLength: 0)
                if !row.isCheckbox {
                    Text(row.valueText(settings)).foregroundStyle(.secondary)
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .background(highlighted ? Color.accentColor.opacity(0.18) : .clear, in: RoundedRectangle(cornerRadius: 6))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("panel.setting.\(row.rawValue)")
        .accessibilityValue(row.isCheckbox ? (row.isOn(settings) ? "已勾選" : "未勾選") : row.valueText(settings))
    }
}
