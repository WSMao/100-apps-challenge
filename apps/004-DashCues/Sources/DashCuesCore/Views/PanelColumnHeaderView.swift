import AppKit
import SwiftUI

/// Geometry shared by the Key-Value rows, the pinned header and the column lines. `contentWidth` is the width
/// the ratios apply to; `origin` is its left edge inside the Panel content area.
struct PanelColumnGeometry: Equatable {
    static let origin: CGFloat = 20   // content padding 12 + row padding 8
    static let totalInset: CGFloat = 40
    var contentWidth: CGFloat
    var widths: PanelColumnWidths
    var showsTag: Bool

    var keyWidth: CGFloat { contentWidth * widths.key }
    var tagWidth: CGFloat { contentWidth * (showsTag ? widths.tag : 0) }
    var valueWidth: CGFloat { max(contentWidth - keyWidth - tagWidth, 0) }

    /// x of a column line relative to the left edge of the content width.
    func x(of line: PanelColumnLine) -> CGFloat {
        line == .keyValue ? keyWidth : contentWidth - tagWidth
    }
}

/// Which line is hovered or being dragged, and the badge text while dragging.
struct PanelColumnInteraction: Equatable {
    var hovered: PanelColumnLine?
    var dragging: PanelColumnLine?
    var badge: Int?
    var active: PanelColumnLine? { dragging ?? hovered }
}

/// Pinned KEY | VALUE | 標籤 header with the draggable column handles. Handles are mouse-only: no focus, no key handling.
struct PanelColumnHeaderView: View {
    let labels: [String]
    let lines: [PanelColumnLine]
    let geometry: PanelColumnGeometry
    @Binding var interaction: PanelColumnInteraction
    let onDrag: (PanelColumnLine, CGFloat) -> Void
    let onDragEnd: () -> Void
    let onReset: () -> Void
    @Environment(\.panelTheme) private var theme
    @State private var dragStartX: CGFloat?

    private static let hitWidth: CGFloat = 12
    static let height: CGFloat = 24

    var body: some View {
        let p = theme.palette
        ZStack(alignment: .topLeading) {
            labelRow(p)
            ForEach(lines, id: \.self) { line in handle(line) }
        }
        .frame(height: Self.height)
        .padding(.horizontal, 12)
        .background(Color(hex: p.sheetHeader))
        .overlay(alignment: .bottom) { Rectangle().fill(Color(hex: p.border)).frame(height: 1) }
        .coordinateSpace(name: "panel.columns")
        .accessibilityIdentifier("panel.column-header")
    }

    @ViewBuilder
    private func labelRow(_ p: PanelPalette) -> some View {
        let showsValue = labels.contains("VALUE")
        HStack(spacing: 0) {
            ForEach(labels, id: \.self) { label in
                Text(label)
                    .font(.system(size: 10, weight: .semibold)).tracking(0.8)
                    .foregroundStyle(Color(hex: p.subtext))
                    .padding(.leading, 2)
                    .frame(width: width(of: label, showsValue: showsValue), alignment: .leading)
            }
            if !showsValue { Spacer(minLength: 0) }
        }
        .padding(.horizontal, 8)
        .frame(maxHeight: .infinity)
        .allowsHitTesting(false)
    }

    private func width(of label: String, showsValue: Bool) -> CGFloat? {
        guard showsValue else { return label == "KEY" ? nil : 60 }
        switch label {
        case "KEY": return geometry.keyWidth
        case "VALUE": return geometry.valueWidth
        default: return geometry.tagWidth
        }
    }

    private func handle(_ line: PanelColumnLine) -> some View {
        let p = theme.palette
        return ZStack {
            Color.clear
            if interaction.dragging == line, let percent = interaction.badge {
                Text("\(percent)%")
                    .font(.system(size: 10, weight: .semibold, design: .monospaced))
                    .foregroundStyle(Color(hex: p.accent))
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Color(hex: p.accentBackground), in: RoundedRectangle(cornerRadius: 4))
                    .overlay(RoundedRectangle(cornerRadius: 4).stroke(Color(hex: p.accentBorder), lineWidth: 1))
                    .fixedSize()
                    .offset(y: Self.height)
                    .allowsHitTesting(false)
            }
        }
        .frame(width: Self.hitWidth, height: Self.height)
        .contentShape(Rectangle())
        .offset(x: 8 + geometry.x(of: line) - Self.hitWidth / 2)
        .onHover { inside in
            if inside { NSCursor.resizeLeftRight.push(); interaction.hovered = line }
            else { NSCursor.pop(); if interaction.hovered == line { interaction.hovered = nil } }
        }
        .onTapGesture(count: 2) { onReset() }
        .gesture(
            DragGesture(minimumDistance: 1, coordinateSpace: .named("panel.columns"))
                .onChanged { value in
                    interaction.dragging = line
                    // Pointer x relative to the left edge of the column content width.
                    onDrag(line, value.location.x - PanelColumnGeometry.origin)
                }
                .onEnded { _ in
                    interaction.dragging = nil
                    interaction.badge = nil
                    onDragEnd()
                }
        )
        .accessibilityIdentifier(line == .keyValue ? "panel.column-handle.key" : "panel.column-handle.tag")
    }
}

/// Hairline column lines through the whole content area (not hit-tested; the handles live in the header).
struct PanelColumnLines: View {
    let lines: [PanelColumnLine]
    let geometry: PanelColumnGeometry
    let interaction: PanelColumnInteraction
    @Environment(\.panelTheme) private var theme

    var body: some View {
        let p = theme.palette
        ZStack(alignment: .topLeading) {
            ForEach(lines, id: \.self) { line in
                let active = interaction.active == line
                Rectangle()
                    .fill(Color(hex: active ? p.accent : p.rowLine))
                    .frame(width: active ? 2 : 1)
                    .offset(x: PanelColumnGeometry.origin + geometry.x(of: line) - (active ? 1 : 0.5))
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
