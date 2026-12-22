import Foundation

/// 記帳畫面的金額計算鍵盤：逐鍵輸入算式，乘除優先。
public struct AmountKeypad: Equatable, Sendable {
    public enum Operation: String, CaseIterable, Sendable {
        case add = "+", subtract = "−", multiply = "×", divide = "÷"
    }

    public enum Key: Equatable, Sendable {
        case digit(Int), doubleZero, decimalPoint, operation(Operation), delete, clear, equals
    }

    private static let maxDigits = 12
    public private(set) var expression = ""

    public init() {}

    public init(value: Decimal) {
        expression = value == 0 ? "" : Self.format(value)
    }

    public var hasOperation: Bool { expression.contains { Operation(rawValue: String($0)) != nil } }

    public mutating func press(_ key: Key) {
        switch key {
        case .digit(let digit):
            let number = currentNumber
            guard number.filter(\.isNumber).count < Self.maxDigits else { return }
            if number == "0" { expression.removeLast() }
            expression.append(String(digit))
        case .doubleZero:
            press(.digit(0))
            press(.digit(0))
        case .decimalPoint:
            guard !currentNumber.contains(".") else { return }
            if currentNumber.isEmpty { expression.append("0") }
            expression.append(".")
        case .operation(let operation):
            guard !expression.isEmpty else { return }
            if endsWithOperator || expression.hasSuffix(".") { expression.removeLast() }
            expression.append(operation.rawValue)
        case .delete:
            if !expression.isEmpty { expression.removeLast() }
        case .clear:
            expression = ""
        case .equals:
            if let value { self = AmountKeypad(value: value) }
        }
    }

    /// 目前算式的結果；除以零時為 nil。
    public var value: Decimal? {
        var terms: [Decimal] = []
        var pending: Operation = .add
        var number = ""

        func commit() -> Bool {
            guard let operand = Decimal(string: number, locale: Locale(identifier: "en_US_POSIX")) else { return true }
            switch pending {
            case .add: terms.append(operand)
            case .subtract: terms.append(-operand)
            case .multiply: terms[terms.count - 1] *= operand
            case .divide:
                if operand == 0 { return false }
                terms[terms.count - 1] /= operand
            }
            number = ""
            return true
        }

        for character in expression {
            if let operation = Operation(rawValue: String(character)) {
                // 開頭的負號（例如計算結果為負）視為該數字的一部分
                if number.isEmpty && terms.isEmpty && operation == .subtract { number = "-"; continue }
                guard commit() else { return nil }
                pending = operation
            } else if character == "-" {
                number = "-"
            } else {
                number.append(character)
            }
        }
        guard commit() else { return nil }
        return terms.reduce(0, +)
    }

    private var endsWithOperator: Bool {
        expression.last.map { Operation(rawValue: String($0)) != nil } ?? false
    }

    private var currentNumber: String {
        String(expression.reversed().prefix { $0.isNumber || $0 == "." }.reversed())
    }

    private static func format(_ value: Decimal) -> String {
        var source = value
        var rounded = Decimal()
        NSDecimalRound(&rounded, &source, 2, .plain)
        return NSDecimalNumber(decimal: rounded).stringValue
    }
}
