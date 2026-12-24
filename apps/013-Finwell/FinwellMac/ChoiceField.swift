import SwiftUI

/// 只用鍵盤也能操作的選項欄：Tab 移到欄位、方向鍵換選項。
/// 系統的選單和分段控制項要開啟「鍵盤瀏覽」設定才能用 Tab 移到，所以不用它們。
struct ChoiceField<Value: Hashable>: View {
    let label: String
    @Binding var selection: Value
    let options: [(value: Value, title: String)]
    @FocusState private var focused: Bool

    private var title: String { options.first { $0.value == selection }?.title ?? "" }

    var body: some View {
        LabeledContent(label) {
            HStack {
                Button("上一個", systemImage: "chevron.left") { step(-1) }
                Text(title).frame(minWidth: 120)
                Button("下一個", systemImage: "chevron.right") { step(1) }
            }
            .labelStyle(.iconOnly)
            .buttonStyle(.borderless)
            .focusable(false)
            .padding(.horizontal, 6).padding(.vertical, 3)
            .overlay { RoundedRectangle(cornerRadius: 6).stroke(focused ? Theme.accent : Theme.line, lineWidth: focused ? 2 : 1) }
            .contentShape(Rectangle())
            .focusable(interactions: .edit)
            .focused($focused)
            .focusEffectDisabled()
            .onTapGesture { focused = true }
            .onKeyPress(keys: [.leftArrow, .upArrow]) { _ in step(-1); return .handled }
            .onKeyPress(keys: [.rightArrow, .downArrow, .space]) { _ in step(1); return .handled }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(label)
            .accessibilityValue(title)
            .accessibilityAdjustableAction { step($0 == .decrement ? -1 : 1) }
            .accessibilityIdentifier("choice-\(label)")
        }
    }

    private func step(_ offset: Int) {
        guard !options.isEmpty else { return }
        let current = options.firstIndex { $0.value == selection } ?? 0
        selection = options[(current + offset + options.count) % options.count].value
    }
}
