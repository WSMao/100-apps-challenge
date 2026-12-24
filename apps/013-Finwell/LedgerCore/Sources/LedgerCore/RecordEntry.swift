import Foundation

/// 記帳表單送出時缺了什麼。
public enum RecordProblem: LocalizedError, Equatable, Sendable {
    case amount, account, sameTransferAccount, counterparty
    /// 外幣缺匯率、跨幣別轉帳缺轉入金額。
    case rate, toAmount
    /// 收回或償還超過未結金額；附上最多可填的數字。
    case exceedsOutstanding(Decimal)

    public var errorDescription: String? {
        switch self {
        case .amount: "請輸入大於 0 的金額"
        case .account: "請先新增帳戶"
        case .sameTransferAccount: "轉出與轉入帳戶不能相同"
        case .counterparty: "請填寫對象"
        case .rate: "請輸入大於 0 的匯率"
        case .toAmount: "請輸入大於 0 的轉入金額"
        case .exceedsOutstanding(let limit): "超過未結金額，最多 \(limit.formatted(.number.precision(.fractionLength(0...2))))"
        }
    }
}

/// 記帳表單的共用規則，iPhone 與 Mac 一致。
extension Ledger {
    /// 補上表單一開始（或切換類型後）應有的帳戶與類別。
    public func withDefaults(_ record: Record) -> Record {
        var record = record
        if !accounts.contains(where: { $0.id == record.accountID }), let first = accounts.first {
            record.accountID = first.id
        }
        if record.loan != nil { return record }
        if record.kind == .transfer {
            if !accounts.contains(where: { $0.id == record.toAccountID }) {
                record.toAccountID = accounts.first { $0.id != record.accountID }?.id
            }
        } else if !categories.contains(where: { $0.id == record.categoryID && $0.kind == record.kind }) {
            record.categoryID = categories.first { $0.kind == record.kind }?.id
            record.subcategory = nil
        }
        return record
    }

    /// 整理成可存檔的紀錄；資料不完整時丟出 `RecordProblem`。
    public func validated(_ record: Record, amount: Decimal?) throws -> Record {
        guard let amount, amount > 0 else { throw RecordProblem.amount }
        guard accounts.contains(where: { $0.id == record.accountID }) else { throw RecordProblem.account }
        var record = record
        record.amount = amount
        record = try withCurrency(record)
        if record.loan != nil { return try validatedLoan(record) }
        if record.kind == .transfer {
            guard let target = record.toAccountID, target != record.accountID else { throw RecordProblem.sameTransferAccount }
            record.categoryID = nil
            record.subcategory = nil
        } else {
            record.toAccountID = nil
        }
        return record
    }
}

extension Record {
    /// 清單上顯示的名稱。
    public func title(category: Category?) -> String {
        if !name.isEmpty { return name }
        if let loan { return "\(loan.action.title)：\(loan.counterparty)" }
        if kind == .transfer { return "轉帳" }
        return subcategory ?? category?.name ?? "未分類"
    }
}
