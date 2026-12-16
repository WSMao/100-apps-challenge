import CoreGraphics
import SwiftUI

/// Full-screen drag-to-select overlay rendered on each connected display for local region-screenshot OCR.
public struct RegionSelectionOverlayView: View {
    private let screenFrame: CGRect
    private let onRegionSelected: @MainActor (CGRect) -> Void
    private let onCancel: @MainActor () -> Void

    @State private var dragStart: CGPoint?
    @State private var dragCurrent: CGPoint?

    public init(
        screenFrame: CGRect,
        onRegionSelected: @escaping @MainActor (CGRect) -> Void,
        onCancel: @escaping @MainActor () -> Void
    ) {
        self.screenFrame = screenFrame
        self.onRegionSelected = onRegionSelected
        self.onCancel = onCancel
    }

    private var currentLocalSelection: CGRect? {
        guard let start = dragStart, let current = dragCurrent else { return nil }
        let x = min(start.x, current.x)
        let y = min(start.y, current.y)
        let width = abs(current.x - start.x)
        let height = abs(current.y - start.y)
        return CGRect(x: x, y: y, width: width, height: height)
    }

    public var body: some View {
        ZStack(alignment: .top) {
            // Dimmed backdrop with optional cutout for the active selection
            Canvas { context, size in
                let fullRect = CGRect(origin: .zero, size: size)
                context.fill(Path(fullRect), with: .color(.black.opacity(0.28)))

                if let selection = currentLocalSelection, selection.width > 1, selection.height > 1 {
                    context.blendMode = .clear
                    context.fill(Path(selection), with: .color(.black))
                    context.blendMode = .normal
                    context.stroke(
                        Path(selection),
                        with: .color(.accentColor),
                        lineWidth: 2
                    )
                }
            }
            .allowsHitTesting(false)

            // Top instructional pill
            HStack(spacing: 8) {
                Image(systemName: "viewfinder")
                Text("拖曳框選英文文字區域進行本地 OCR")
                    .fontWeight(.medium)
                Text("·")
                    .foregroundStyle(.secondary)
                Text("Esc 取消")
                    .foregroundStyle(.secondary)
            }
            .font(.callout)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(.ultraThinMaterial, in: Capsule())
            .overlay(Capsule().strokeBorder(.white.opacity(0.25), lineWidth: 1))
            .padding(.top, 28)
            .allowsHitTesting(false)

            // Live dimension badge near selection
            if let selection = currentLocalSelection, selection.width >= 8, selection.height >= 8 {
                Text("\(Int(selection.width)) × \(Int(selection.height))")
                    .font(.caption.monospacedDigit())
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(.black.opacity(0.72), in: Capsule())
                    .foregroundStyle(.white)
                    .position(
                        x: min(max(selection.midX, 50), screenFrame.width - 50),
                        y: max(selection.minY - 16, 16)
                    )
                    .allowsHitTesting(false)
            }
        }
        .frame(width: screenFrame.width, height: screenFrame.height)
        .contentShape(Rectangle())
        .gesture(
            DragGesture(minimumDistance: 2, coordinateSpace: .local)
                .onChanged { value in
                    if dragStart == nil {
                        dragStart = value.startLocation
                    }
                    dragCurrent = value.location
                }
                .onEnded { value in
                    let start = dragStart ?? value.startLocation
                    let end = value.location
                    let localRect = CGRect(
                        x: min(start.x, end.x),
                        y: min(start.y, end.y),
                        width: abs(end.x - start.x),
                        height: abs(end.y - start.y)
                    )
                    dragStart = nil
                    dragCurrent = nil

                    let screenRect = Self.appKitScreenRect(
                        fromLocalTopLeftRect: localRect,
                        inScreenFrame: screenFrame
                    )
                    onRegionSelected(screenRect)
                }
        )
        .onExitCommand {
            onCancel()
        }
    }

    /// Converts a top-left-origin SwiftUI rect inside a screen overlay into AppKit bottom-left global screen coordinates.
    public static func appKitScreenRect(
        fromLocalTopLeftRect localRect: CGRect,
        inScreenFrame screenFrame: CGRect
    ) -> CGRect {
        let standardized = localRect.standardized
        return CGRect(
            x: screenFrame.minX + standardized.minX,
            y: screenFrame.maxY - standardized.maxY,
            width: standardized.width,
            height: standardized.height
        )
    }
}

/// Clear guidance card shown when macOS Screen Recording permission has not been granted yet.
public struct ScreenRecordingPermissionGuidanceView: View {
    private let onOpenSystemSettings: @MainActor () -> Void
    private let onDismiss: @MainActor () -> Void

    public init(
        onOpenSystemSettings: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        self.onOpenSystemSettings = onOpenSystemSettings
        self.onDismiss = onDismiss
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Image(systemName: "lock.shield.fill")
                    .font(.title2)
                    .foregroundStyle(.orange)
                Text("需要「螢幕錄製」權限")
                    .font(.headline)
            }

            Text("Delphin 區域截圖 OCR 全程透過 Apple Vision 在本機離線辨識，絕不上傳截圖。請在「系統設定 → 隱私權與安全性 → 螢幕錄製」中允許 Delphin，完成後即可使用。")
                .font(.callout)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)

            HStack {
                Spacer()
                Button("稍後再說") {
                    onDismiss()
                }
                .keyboardShortcut(.cancelAction)

                Button("開啟系統設定") {
                    onOpenSystemSettings()
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(18)
        .frame(width: 380)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(.white.opacity(0.2), lineWidth: 1)
        )
        .shadow(radius: 16, y: 6)
    }
}
