import LedgerCore
import SwiftUI

/// 電話式排列的計算鍵盤，上方列出最近用過的金額。
struct KeypadView: View {
    @Binding var keypad: AmountKeypad
    let recent: [Decimal]
    let onSaveAndContinue: (() -> Void)?
    let onDone: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            if !recent.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(recent, id: \.self) { amount in
                            Button(amount.money) { keypad = AmountKeypad(value: amount) }
                                .font(.system(.footnote, design: .rounded))
                                .padding(.horizontal, 12).padding(.vertical, 6)
                                .background(Theme.line, in: .rect(cornerRadius: 8))
                                .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 8).padding(.vertical, 6)
                }
            }
            Grid(horizontalSpacing: 1, verticalSpacing: 1) {
                GridRow {
                    key("÷", .operation(.divide))
                    key("×", .operation(.multiply))
                    key("−", .operation(.subtract))
                    key("+", .operation(.add))
                }
                GridRow { digit(1); digit(2); digit(3); key("⌫", .delete) }
                GridRow { digit(4); digit(5); digit(6); key("C", .clear) }
                GridRow { digit(7); digit(8); digit(9); key("=", .equals) }
                GridRow {
                    key(".", .decimalPoint)
                    digit(0)
                    key("00", .doubleZero)
                    doneKey
                }
            }
            .background(Theme.line)
        }
        .background(Theme.background)
    }

    private func digit(_ value: Int) -> some View { key("\(value)", .digit(value)) }

    private func key(_ label: String, _ key: AmountKeypad.Key) -> some View {
        Button { keypad.press(key) } label: { face(Text(label)) }
            .buttonStyle(.plain)
            .accessibilityIdentifier("key-\(label)")
    }

    /// 點一下完成；長按完成並接著記下一筆。
    private var doneKey: some View {
        face(Image(systemName: "checkmark"))
            .foregroundStyle(Theme.accent)
            .onTapGesture(perform: onDone)
            .onLongPressGesture { (onSaveAndContinue ?? onDone)() }
            .accessibilityElement()
            .accessibilityLabel("完成")
            .accessibilityAddTraits(.isButton)
            .accessibilityIdentifier("saveButton")
    }

    private func face(_ content: some View) -> some View {
        content
            .font(.system(.title2, design: .rounded))
            .frame(maxWidth: .infinity, minHeight: 42)
            .background(Theme.background)
            .contentShape(Rectangle())
    }
}
