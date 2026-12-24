import Foundation

/// 一筆動到帳戶錢的紀錄、股票買賣或現金股利。餘額和對帳都從這裡算。
struct AccountMovement {
    enum Source {
        case record(Record), trade(StockTrade), dividend(StockAction)
    }

    let id: UUID
    let date: Date
    /// 帳戶幣別，存入為正。
    let amount: Decimal
    let source: Source
}

extension Ledger {
    func movements(of accountID: UUID) -> [AccountMovement] {
        var movements: [AccountMovement] = []
        for record in records {
            var flow: Decimal?
            if record.accountID == accountID { flow = record.kind == .income ? record.amount : -record.amount }
            if record.kind == .transfer, record.toAccountID == accountID { flow = (flow ?? 0) + (record.toAmount ?? record.amount) }
            guard let flow else { continue }
            movements.append(.init(id: record.id, date: record.date, amount: flow, source: .record(record)))
        }
        for trade in trades where trade.accountID == accountID {
            movements.append(.init(id: trade.id, date: trade.date, amount: trade.cashFlow, source: .trade(trade)))
        }
        for action in stockActions where action.accountID == accountID {
            movements.append(.init(id: action.id, date: action.date, amount: action.cashFlow, source: .dividend(action)))
        }
        return movements
    }
}
