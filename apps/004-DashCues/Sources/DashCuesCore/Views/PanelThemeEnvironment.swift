import AppKit
import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255
        )
    }
}

private struct PanelThemeKey: EnvironmentKey {
    static let defaultValue = PanelTheme.resolve(.system, systemIsDark: false)
}

extension EnvironmentValues {
    var panelTheme: PanelTheme {
        get { self[PanelThemeKey.self] }
        set { self[PanelThemeKey.self] = newValue }
    }
}

/// Resolves the panel theme from the stored setting and the effective macOS appearance, injects it, and
/// pins the hosting window's appearance so system controls (text field, scrollbars) match the theme.
private struct PanelThemedModifier: ViewModifier {
    @ObservedObject var settings: PanelSettingsStore
    @Environment(\.colorScheme) private var colorScheme

    func body(content: Content) -> some View {
        let setting = settings.settings.theme
        let theme = PanelTheme.resolve(setting, systemIsDark: colorScheme == .dark)
        content
            .environment(\.panelTheme, theme)
            .environment(\.colorScheme, theme.isDark ? .dark : .light)
            .foregroundStyle(Color(hex: theme.palette.text))
            .background(WindowAppearance(setting: setting))
    }
}

private struct WindowAppearance: NSViewRepresentable {
    let setting: PanelThemeSetting

    private var appearance: NSAppearance? {
        switch setting {
        case .system: return nil
        case .light: return NSAppearance(named: .aqua)
        case .dark: return NSAppearance(named: .darkAqua)
        }
    }

    func makeNSView(context: Context) -> NSView { NSView() }

    func updateNSView(_ view: NSView, context: Context) {
        let appearance = appearance
        DispatchQueue.main.async { view.window?.appearance = appearance }
    }
}

extension View {
    func panelThemed(_ settings: PanelSettingsStore) -> some View {
        modifier(PanelThemedModifier(settings: settings))
    }
}

/// The App header logo: the App's icon, or the green `APP` tag when it has no logo.
@MainActor
enum AppLogo {
    static func hasLogo(_ app: ShortcutApplication) -> Bool {
        let custom = app.customIconData.flatMap { ApplicationIconProvider.customIcon(data: $0, pointSize: 22) } != nil
        let installed = ApplicationIconProvider.icon(bundleIdentifier: app.bundleIdentifier) != nil
        return AppLogoRule.hasLogo(customIconDecodes: custom, installedIconAvailable: installed, symbolName: app.symbolName)
    }
}

struct AppTag: View {
    @Environment(\.panelTheme) private var theme

    var body: some View {
        let p = theme.palette
        Text("APP")
            .font(.system(size: 10, weight: .bold))
            .tracking(1)
            .foregroundStyle(Color(hex: p.accent))
            .padding(.horizontal, 6)
            .padding(.vertical, 1)
            .overlay(RoundedRectangle(cornerRadius: 4).stroke(Color(hex: p.accentBorder), lineWidth: 1))
    }
}

/// Logo of an App, or the `APP` tag when it has none.
struct AppLogoOrTag: View {
    let application: ShortcutApplication?
    var size: CGFloat = 22

    var body: some View {
        if let application, AppLogo.hasLogo(application) {
            ApplicationIconView(application: application, size: size)
        } else {
            AppTag()
        }
    }
}

/// A shortcut key drawn as a keycap: rounded border with a thicker bottom edge.
struct Keycap: View {
    let text: String
    var size: CGFloat = 12
    @Environment(\.panelTheme) private var theme

    var body: some View {
        let p = theme.palette
        Text(text)
            .font(.system(size: size, design: .monospaced))
            .foregroundStyle(Color(hex: p.text))
            .frame(minWidth: 22)
            .padding(.horizontal, 7)
            .padding(.vertical, 2)
            .background(Color(hex: p.keycapBackground), in: RoundedRectangle(cornerRadius: 5))
            .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color(hex: p.keycapBorder), lineWidth: 1))
            .overlay(alignment: .bottom) {
                Rectangle().fill(Color(hex: p.keycapBorder)).frame(height: 1).padding(.horizontal, 2)
            }
    }
}

/// Small bordered tag such as a Sheet's kind label.
struct KindTag: View {
    let text: String
    @Environment(\.panelTheme) private var theme

    var body: some View {
        let p = theme.palette
        Text(text)
            .font(.system(size: 11))
            .foregroundStyle(Color(hex: p.blue))
            .padding(.horizontal, 7)
            .padding(.vertical, 1)
            .overlay(RoundedRectangle(cornerRadius: 4).stroke(Color(hex: p.blueBorder), lineWidth: 1))
    }
}

/// Key | Value row layout: the key column takes one third, the value two thirds.
struct KeyValueColumns: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 300
        let widths = columnWidths(width)
        let height = zip(subviews, widths).map { $0.sizeThatFits(ProposedViewSize(width: $1, height: nil)).height }.max() ?? 0
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        for (subview, width) in zip(subviews, columnWidths(bounds.width)) {
            subview.place(at: CGPoint(x: x, y: bounds.minY), anchor: .topLeading, proposal: ProposedViewSize(width: width, height: bounds.height))
            x += width
        }
    }

    private func columnWidths(_ total: CGFloat) -> [CGFloat] { [total / 3, total * 2 / 3] }
}
