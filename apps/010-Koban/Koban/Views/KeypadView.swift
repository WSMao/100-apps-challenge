import LedgerCore
import SwiftUI

struct KeypadView: View {
    @Binding var keypad: AmountKeypad
    let onSaveAndContinue: (() -> Void)?
    let onDone: () -> Void

    var body: some View {
        Grid(horizontalSpacing: 6, verticalSpacing: 6) {
            GridRow {
                key("C", .clear)
                key("÷", .operation(.divide))
                key("×", .operation(.multiply))
                key("⌫", .delete)
            }
            GridRow { digit(7); digit(8); digit(9); key("−", .operation(.subtract)) }
            GridRow { digit(4); digit(5); digit(6); key("+", .operation(.add)) }
            GridRow { digit(1); digit(2); digit(3); key("=", .equals) }
            GridRow {
                if let onSaveAndContinue {
                    button("再記", "saveAndContinue", fill: Theme.card, action: onSaveAndContinue)
                } else {
                    Color.clear.gridCellUnsizedAxes([.horizontal, .vertical])
                }
                digit(0)
                key(".", .decimalPoint)
                button("完成", "saveButton", fill: Theme.accent, action: onDone)
            }
        }
        .padding(8)
    }

    private func digit(_ value: Int) -> some View { key("\(value)", .digit(value)) }

    private func key(_ label: String, _ key: AmountKeypad.Key) -> some View {
        button(label, "key-\(label)", fill: Theme.card) { keypad.press(key) }
    }

    private func button(_ label: String, _ identifier: String, fill: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(label)
                .font(.system(.title2, design: .rounded, weight: .medium))
                .foregroundStyle(fill == Theme.accent ? .white : .primary)
                .frame(maxWidth: .infinity, minHeight: 46)
                .background(fill, in: .rect(cornerRadius: 10))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(identifier)
    }
}
