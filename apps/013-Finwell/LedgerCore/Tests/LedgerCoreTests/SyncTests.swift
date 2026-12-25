import XCTest
import LedgerCore

/// 假的雲端端點：每個項目一筆，只接受「看過目前版本」的寫入，和 iCloud 一樣把衝突交給客戶端處理。
private final class FakeCloud: LedgerCloud, @unchecked Sendable {
    struct Offline: Error {}

    private var rows: [LedgerItem.ID: (item: LedgerItem, revision: Int)] = [:]
    private var revision = 0
    var isOffline = false
    /// 下一次寫入前先執行一次，模擬另一台裝置剛好搶先。
    var beforeNextSave: (() async throws -> Void)?

    private func revision(of token: Data?) -> Int { token.flatMap { Int(String(decoding: $0, as: UTF8.self)) } ?? 0 }

    func changes(since token: Data?) async throws -> CloudChanges {
        if isOffline { throw Offline() }
        let seen = revision(of: token)
        // 故意用和寫入無關的順序交付，合併結果不可依賴抵達順序。
        let items = rows.values.filter { $0.revision > seen }.sorted { $0.revision > $1.revision }.map(\.item)
        return CloudChanges(items: items, token: Data(String(revision).utf8))
    }

    func save(_ items: [LedgerItem], since token: Data?) async throws -> Set<LedgerItem.ID> {
        if isOffline { throw Offline() }
        if let hook = beforeNextSave {
            beforeNextSave = nil
            try await hook()
        }
        var rejected: Set<LedgerItem.ID> = []
        for item in items {
            if let row = rows[item.id], row.revision > revision(of: token), row.item != item {
                rejected.insert(item.id)
                continue
            }
            revision += 1
            rows[item.id] = (item, revision)
        }
        return rejected
    }
}

@MainActor
private final class Device {
    let store: LedgerStore
    let stateURL: URL
    let replica: SyncReplica
    let cloud: FakeCloud
    /// 和 App 一樣持有一份記憶體帳本，同步改到時換掉。
    private(set) var ledger: Ledger

    init(_ cloud: FakeCloud) {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        store = LedgerStore(url: folder.appendingPathComponent("ledger.json"))
        stateURL = folder.appendingPathComponent("sync.json")
        replica = SyncReplica(store: store, stateURL: stateURL)
        self.cloud = cloud
        ledger = Ledger()
        replica.onChange = { [unowned self] in self.ledger = $0 }
    }

    /// 剛裝好 App 的裝置。
    static func firstLaunch(_ cloud: FakeCloud) throws -> Device {
        let device = Device(cloud)
        device.ledger = try device.store.loadOrStart()
        return device
    }

    func edit(at time: TimeInterval, _ change: (inout Ledger) -> Void) throws {
        change(&ledger)
        try store.save(ledger, at: Date(timeIntervalSinceReferenceDate: time))
    }

    func sync() async throws { try await replica.sync(with: cloud) }
}

@MainActor
final class SyncTests: XCTestCase {
    private let cash = Account(name: "現金", kind: .cash, initialBalance: 1000)
    private let cloud = FakeCloud()

    private func expense(_ amount: Decimal, on account: Account? = nil) -> Record {
        Record(kind: .expense, amount: amount, date: Date(timeIntervalSinceReferenceDate: 500), accountID: (account ?? cash).id)
    }

    /// 兩台裝置，起點是同一本已同步、只有現金帳戶的帳本。
    private func pair() async throws -> (Device, Device) {
        let phone = Device(cloud), mac = Device(cloud)
        try phone.edit(at: 1) { $0.accounts = [cash] }
        try await phone.sync()
        try await mac.sync()
        return (phone, mac)
    }

    func testRecordsAddedOnEitherDeviceAreBothKept() async throws {
        let (phone, mac) = try await pair()
        try phone.edit(at: 10) { $0.save(expense(30)) }
        try mac.edit(at: 11) { $0.save(expense(70)) }

        try await phone.sync()
        try await mac.sync()
        try await phone.sync()

        for device in [phone, mac] {
            XCTAssertEqual(Set(device.ledger.records.map(\.amount)), [30, 70])
            XCTAssertEqual(device.ledger.balance(of: cash.id), 900)
            XCTAssertEqual(try device.store.load(), device.ledger)
        }
    }

    func testATickAndALaterEditOfTheSameRecordBothSurvive() async throws {
        let (phone, mac) = try await pair()
        var lunch = expense(30)
        try phone.edit(at: 10) { $0.save(lunch) }
        try await phone.sync()
        try await mac.sync()

        try mac.edit(at: 20) { $0.setReconciled(true, entry: lunch.id, account: cash.id) }
        lunch.amount = 35
        try phone.edit(at: 30) { $0.save(lunch) }
        try await mac.sync()
        try await phone.sync()
        try await mac.sync()

        for device in [phone, mac] {
            XCTAssertEqual(device.ledger.records.map(\.amount), [35])
            XCTAssertEqual(device.ledger.reconciliations, [ReconciliationMark(entryID: lunch.id, accountID: cash.id)])
            XCTAssertEqual(try device.store.load(), device.ledger)
        }
    }

    func testUntickingElsewhereLaterWinsAndTickingTwiceIsOneMark() async throws {
        let (phone, mac) = try await pair()
        let lunch = expense(30)
        try phone.edit(at: 10) { $0.save(lunch) }
        try await phone.sync()
        try await mac.sync()

        try phone.edit(at: 20) { $0.setReconciled(true, entry: lunch.id, account: cash.id) }
        try mac.edit(at: 21) { $0.setReconciled(true, entry: lunch.id, account: cash.id) }
        try await phone.sync()
        try await mac.sync()
        try await phone.sync()
        XCTAssertEqual(phone.ledger.reconciliations.count, 1)
        XCTAssertEqual(mac.ledger.reconciliations.count, 1)

        try mac.edit(at: 30) { $0.setReconciled(false, entry: lunch.id, account: cash.id) }
        try await mac.sync()
        try await phone.sync()
        XCTAssertEqual(phone.ledger.reconciliations, [])
    }

    func testADeletedRecordDisappearsElsewhereAndStaysDeleted() async throws {
        let (phone, mac) = try await pair()
        let lunch = expense(30)
        try phone.edit(at: 10) { $0.save(lunch) }
        try await phone.sync()
        try await mac.sync()

        try mac.edit(at: 20) { $0.removeRecord(lunch.id) }
        try await mac.sync()
        try await phone.sync()
        try await mac.sync()

        XCTAssertEqual(phone.ledger.records, [])
        XCTAssertEqual(mac.ledger.records, [])
    }

    func testTheLaterModificationWinsWhicheverDeviceSyncsFirst() async throws {
        for phoneFirst in [true, false] {
            let cloud = FakeCloud()
            let phone = Device(cloud), mac = Device(cloud)
            var lunch = expense(30)
            try phone.edit(at: 1) { $0 = Ledger(accounts: [cash], records: [lunch]) }
            try await phone.sync()
            try await mac.sync()

            lunch.amount = 40
            try phone.edit(at: 10) { $0.save(lunch) }
            lunch.amount = 55
            try mac.edit(at: 20) { $0.save(lunch) }
            for device in phoneFirst ? [phone, mac, phone] : [mac, phone, mac] { try await device.sync() }

            XCTAssertEqual(phone.ledger.records.map(\.amount), [55], "phoneFirst: \(phoneFirst)")
            XCTAssertEqual(mac.ledger.records.map(\.amount), [55], "phoneFirst: \(phoneFirst)")
        }
    }

    func testChangesMadeOfflineAreUploadedAfterReconnecting() async throws {
        let (phone, mac) = try await pair()
        cloud.isOffline = true
        try phone.edit(at: 10) { $0.save(expense(30)) }
        do {
            try await phone.sync()
            XCTFail("離線時同步應該失敗")
        } catch is FakeCloud.Offline {}
        XCTAssertEqual(phone.ledger.records.map(\.amount), [30])

        cloud.isOffline = false
        // 重開 App：同步狀態從磁碟讀回來，待上傳的項目不會忘記。
        let reopened = SyncReplica(store: phone.store, stateURL: phone.stateURL)
        XCTAssertEqual(try reopened.pendingItems().map(\.id.kind), [.record])
        try await reopened.sync(with: cloud)
        try await mac.sync()
        XCTAssertEqual(mac.ledger.records.map(\.amount), [30])
        XCTAssertEqual(try reopened.pendingItems(), [])
    }

    func testAnUploadBeatenByAnotherDeviceMergesAndRetries() async throws {
        let (phone, mac) = try await pair()
        var renamed = cash
        renamed.name = "皮夾"
        try phone.edit(at: 30) { $0.accounts = [renamed] }
        renamed.name = "零錢包"
        try mac.edit(at: 20) { $0.accounts = [renamed] }
        cloud.beforeNextSave = { try await mac.sync() }

        try await phone.sync()
        try await mac.sync()

        XCTAssertEqual(phone.ledger.accounts.map(\.name), ["皮夾"])
        XCTAssertEqual(mac.ledger.accounts.map(\.name), ["皮夾"])
    }

    func testAnEditMadeAfterSeeingAVersionFromAFasterClockStillWins() async throws {
        let (phone, mac) = try await pair()
        var renamed = cash
        renamed.name = "快時鐘改的"
        try mac.edit(at: 9000) { $0.accounts = [renamed] }
        try await mac.sync()
        try await phone.sync()

        renamed.name = "之後改的"
        try phone.edit(at: 100) { $0.accounts = [renamed] }
        try await phone.sync()
        try await mac.sync()

        XCTAssertEqual(mac.ledger.accounts.map(\.name), ["之後改的"])
        XCTAssertEqual(phone.ledger.accounts.map(\.name), ["之後改的"])
    }

    func testTwoFreshDevicesDoNotDuplicateTheDefaults() async throws {
        let phone = try Device.firstLaunch(cloud), mac = try Device.firstLaunch(cloud)
        try phone.edit(at: 10) { $0.save(expense(30, on: $0.accounts[0])) }
        try mac.edit(at: 20) { $0.save(expense(70, on: $0.accounts[0])) }

        try await phone.sync()
        try await mac.sync()
        try await phone.sync()

        for device in [phone, mac] {
            XCTAssertEqual(device.ledger.accounts.map(\.name), ["現金", "銀行帳戶", "信用卡"])
            XCTAssertEqual(device.ledger.categories.count, 12)
            XCTAssertEqual(device.ledger.projects.map(\.name), ["生活開銷", "旅行"])
            XCTAssertEqual(device.ledger.balance(of: device.ledger.accounts[0].id), -100)
        }
    }

    /// 後裝好的裝置，原封不動的預設值不是「較新的修改」。
    func testAFreshDeviceDoesNotOverwriteCustomizedDefaults() async throws {
        let phone = try Device.firstLaunch(cloud)
        try phone.edit(at: 10) {
            $0.accounts[0].name = "皮夾"
            $0.accounts[0].initialBalance = 500
            $0.projects.removeAll { $0.name == "旅行" }
        }
        try await phone.sync()

        let mac = try Device.firstLaunch(cloud)
        try mac.edit(at: 9000) { $0.save(expense(30, on: $0.accounts[1])) }
        try await mac.sync()
        try await phone.sync()

        for device in [phone, mac] {
            XCTAssertEqual(device.ledger.accounts.map(\.name), ["皮夾", "銀行帳戶", "信用卡"])
            XCTAssertEqual(device.ledger.accounts[0].initialBalance, 500)
            XCTAssertEqual(device.ledger.projects.map(\.name), ["生活開銷"])
        }
    }

    func testAnAccountDeletedOnOneDeviceSurvivesWhenTheOtherAddedARecordToIt() async throws {
        let bank = Account(name: "銀行", kind: .bank, initialBalance: 5000)
        for (deleterFirst, transfer) in [(true, false), (false, false), (true, true), (false, true)] {
            let cloud = FakeCloud()
            let phone = Device(cloud), mac = Device(cloud)
            try phone.edit(at: 1) { $0.accounts = [bank, cash] }
            try await phone.sync()
            try await mac.sync()

            try phone.edit(at: 20) { XCTAssertTrue($0.removeAccount(cash.id)) }
            var record = expense(30)
            if transfer {
                record = Record(kind: .transfer, amount: 30, date: record.date, accountID: bank.id, toAccountID: cash.id)
            }
            // 記帳時間比刪除早，仍然要保住帳戶。
            try mac.edit(at: 10) { $0.save(record) }
            let order = deleterFirst ? [phone, mac, phone, mac] : [mac, phone, mac, phone]
            for device in order { try await device.sync() }

            let context = "deleterFirst: \(deleterFirst), transfer: \(transfer)"
            for device in [phone, mac] {
                XCTAssertEqual(Set(device.ledger.accounts), [bank, cash], context)
                XCTAssertEqual(device.ledger.records, [record], context)
                XCTAssertEqual(try device.replica.pendingItems(), [], context)
            }
        }
    }

    func testAnAccountDeletedOnOneDeviceSurvivesWhenTheOtherLentFromIt() async throws {
        let (phone, mac) = try await pair()
        try phone.edit(at: 20) { XCTAssertTrue($0.removeAccount(cash.id)) }
        try mac.edit(at: 10) {
            $0.save(Record(loan: Loan(action: .advance, counterparty: "小明"), amount: 30, date: .now, accountID: cash.id))
        }
        for device in [phone, mac, phone] { try await device.sync() }
        XCTAssertEqual(phone.ledger.accounts, [cash])
        XCTAssertEqual(phone.ledger.netWorth, 1000)
        XCTAssertEqual(phone.ledger, mac.ledger)
    }

    func testAnAccountDeletedWithNoRecordsStaysDeleted() async throws {
        let (phone, mac) = try await pair()
        try phone.edit(at: 20) { XCTAssertTrue($0.removeAccount(cash.id)) }
        for device in [phone, mac, phone] { try await device.sync() }
        XCTAssertEqual(mac.ledger.accounts, [])
        XCTAssertEqual(phone.ledger.accounts, [])
    }

    func testBothDevicesListItemsInTheOrderTheyWereCreated() async throws {
        let (phone, mac) = try await pair()
        func account(_ name: String) -> Account { Account(name: name, kind: .bank) }
        try phone.edit(at: 30) { $0.accounts.append(account("丙")) }
        try mac.edit(at: 20) { $0.accounts += [account("甲"), account("乙")] }
        for device in [phone, mac, phone] { try await device.sync() }
        // 之後改名不換位置。
        try mac.edit(at: 40) { $0.accounts[1].name = "甲改名" }
        for device in [mac, phone] { try await device.sync() }

        XCTAssertEqual(phone.ledger.accounts.map(\.name), ["現金", "甲改名", "乙", "丙"])
        XCTAssertEqual(mac.ledger.accounts.map(\.name), ["現金", "甲改名", "乙", "丙"])
    }

    func testARevivedAccountKeepsItsPlace() async throws {
        let phone = try Device.firstLaunch(cloud), mac = try Device.firstLaunch(cloud)
        for device in [phone, mac] { try await device.sync() }
        let first = phone.ledger.accounts[0]
        try phone.edit(at: 20) { XCTAssertTrue($0.removeAccount(first.id)) }
        try mac.edit(at: 10) { $0.save(expense(30, on: first)) }
        for device in [phone, mac, phone, mac] { try await device.sync() }

        XCTAssertEqual(phone.ledger.accounts.map(\.name), ["現金", "銀行帳戶", "信用卡"])
        XCTAssertEqual(mac.ledger.accounts.map(\.name), ["現金", "銀行帳戶", "信用卡"])
    }

    func testModificationsAtTheSameInstantStillConverge() async throws {
        for (deletes, phoneFirst) in [(false, true), (false, false), (true, true), (true, false)] {
            let cloud = FakeCloud()
            let phone = Device(cloud), mac = Device(cloud)
            var lunch = expense(30)
            try phone.edit(at: 1) { $0 = Ledger(accounts: [cash], records: [lunch]) }
            for device in [phone, mac] { try await device.sync() }

            try phone.edit(at: 10) {
                if deletes { $0.removeRecord(lunch.id) } else { lunch.amount = 40; $0.save(lunch) }
            }
            lunch.amount = 55
            try mac.edit(at: 10) { $0.save(lunch) }
            for device in phoneFirst ? [phone, mac, phone] : [mac, phone, mac] { try await device.sync() }

            let context = "deletes: \(deletes), phoneFirst: \(phoneFirst)"
            XCTAssertEqual(phone.ledger, mac.ledger, context)
            if deletes { XCTAssertEqual(phone.ledger.records, [], context) }
        }
    }

    private func trade(_ side: TradeSide, _ shares: Decimal, day: Double) -> StockTrade {
        StockTrade(side: side, symbol: "2330", shares: shares, price: 10,
                   date: Date(timeIntervalSinceReferenceDate: day * 86_400), accountID: cash.id)
    }

    func testAnAccountDeletedOnOneDeviceSurvivesWhenTheOtherTradedWithIt() async throws {
        for deleterFirst in [true, false] {
            let cloud = FakeCloud()
            let phone = Device(cloud), mac = Device(cloud)
            try phone.edit(at: 1) { $0.accounts = [cash] }
            try await phone.sync()
            try await mac.sync()

            try phone.edit(at: 20) { XCTAssertTrue($0.removeAccount(cash.id)) }
            try mac.edit(at: 10) { try! $0.saveTrade(trade(.buy, 10, day: 1)) }
            for device in deleterFirst ? [phone, mac, phone, mac] : [mac, phone, mac, phone] { try await device.sync() }

            for device in [phone, mac] {
                XCTAssertEqual(device.ledger.accounts, [cash], "deleterFirst: \(deleterFirst)")
                XCTAssertEqual(device.ledger.balance(of: cash.id), 900, "deleterFirst: \(deleterFirst)")
            }
        }
    }

    func testAnAccountDeletedOnOneDeviceSurvivesWhenTheOtherReceivedADividendInIt() async throws {
        let (phone, mac) = try await pair()
        let dividends = Account(name: "股利戶", kind: .bank)
        try phone.edit(at: 1) { $0.accounts.append(dividends) }
        try phone.edit(at: 2) { try! $0.saveTrade(trade(.buy, 10, day: 0)) }
        for device in [phone, mac] { try await device.sync() }

        try phone.edit(at: 20) { XCTAssertTrue($0.removeAccount(dividends.id)) }
        try mac.edit(at: 10) {
            try! $0.saveStockAction(StockAction(symbol: "2330", date: Date(timeIntervalSinceReferenceDate: 86_400),
                detail: .cashDividend(amount: 80, withholdingTax: nil, accountID: dividends.id)))
        }
        for device in [phone, mac, phone] { try await device.sync() }

        for device in [phone, mac] {
            XCTAssertTrue(device.ledger.accounts.contains(dividends))
            XCTAssertEqual(device.ledger.balance(of: dividends.id), 80)
        }
    }

    /// 兩台離線各自賣出同一批股票：兩筆都保留、持股不為負，刪掉一筆後恢復正常。
    func testSalesOfTheSameSharesOnTwoDevicesAreKeptAndReportedAsOversold() async throws {
        let (phone, mac) = try await pair()
        try phone.edit(at: 10) { try! $0.saveTrade(trade(.buy, 100, day: 1)) }
        for device in [phone, mac] { try await device.sync() }
        let first = trade(.sell, 100, day: 2), second = trade(.sell, 60, day: 3)
        try phone.edit(at: 20) { try! $0.saveTrade(first) }
        try mac.edit(at: 30) { try! $0.saveTrade(second) }
        for device in [phone, mac, phone] { try await device.sync() }

        XCTAssertEqual(phone.ledger, mac.ledger)
        let holding = try XCTUnwrap(phone.ledger.holdings().first)
        XCTAssertEqual(holding.shares, 0)
        XCTAssertEqual(holding.oversoldShares, 60)
        XCTAssertEqual(holding.realizedProfit, 0)

        // 不相干的買賣照常記，修正用的刪除也可以。
        try phone.edit(at: 40) { try! $0.saveTrade(trade(.buy, 5, day: 4)) }
        try phone.edit(at: 50) { try! $0.removeTrade(second.id) }
        XCTAssertEqual(phone.ledger.holdings().first?.oversoldShares, 0)
        XCTAssertEqual(phone.ledger.holdings().first?.shares, 5)
    }

    /// Mac 批次刪除、刪除已同步到手機之後才復原：復原是一次較新的修改，蓋過刪除標記。
    func testAnUndoneBatchDeleteComesBackOnBothDevices() async throws {
        for macFirst in [true, false] {
            let cloud = FakeCloud()
            let phone = Device(cloud), mac = Device(cloud)
            let lunch = expense(30), taxi = expense(70)
            try phone.edit(at: 1) { $0 = Ledger(accounts: [cash], records: [lunch, taxi]) }
            for device in [phone, mac] { try await device.sync() }

            var revision = RecordRevision()
            // 刪除的裝置時鐘快很多，復原仍要算比較新。
            try mac.edit(at: 9000) { revision = $0.apply(.delete, to: [lunch.id, taxi.id]) }
            for device in [mac, phone] { try await device.sync() }
            XCTAssertEqual(phone.ledger.records, [])

            try mac.edit(at: 100) { $0.revert(revision) }
            for device in macFirst ? [mac, phone, mac] : [phone, mac, phone] { try await device.sync() }

            for device in [phone, mac] {
                XCTAssertEqual(Set(device.ledger.records), [lunch, taxi], "macFirst: \(macFirst)")
                XCTAssertEqual(try device.replica.pendingItems(), [], "macFirst: \(macFirst)")
            }
        }
    }

    func testAnUndoneBatchEditSyncsAndKeepsTheOtherDevicesLaterEdit() async throws {
        let (phone, mac) = try await pair()
        let lunch = expense(30), taxi = expense(70)
        let trip = Project(name: "旅行")
        try phone.edit(at: 5) { $0.projects = [trip]; $0.records = [lunch, taxi] }
        for device in [phone, mac] { try await device.sync() }

        var revision = RecordRevision()
        try mac.edit(at: 10) { revision = $0.apply(.project(trip.id), to: [lunch.id, taxi.id]) }
        for device in [mac, phone] { try await device.sync() }
        try phone.edit(at: 20) { $0.records[0].note = "手機補的" }
        for device in [phone, mac] { try await device.sync() }

        try mac.edit(at: 30) { $0.revert(revision) }
        for device in [mac, phone] { try await device.sync() }

        for device in [phone, mac] {
            XCTAssertEqual(device.ledger.records.map(\.projectID), [nil, nil])
            XCTAssertEqual(device.ledger.records.map(\.note), ["手機補的", ""])
        }
    }

    func testUndoingADeleteRestoresAnAccountTheOtherDeviceHasSinceDeleted() async throws {
        let (phone, mac) = try await pair()
        let lunch = expense(30)
        try phone.edit(at: 5) { $0.save(lunch) }
        for device in [phone, mac] { try await device.sync() }

        var revision = RecordRevision()
        try mac.edit(at: 10) { revision = $0.apply(.delete, to: [lunch.id]) }
        for device in [mac, phone] { try await device.sync() }
        try phone.edit(at: 20) { XCTAssertTrue($0.removeAccount(cash.id)) }
        for device in [phone, mac] { try await device.sync() }

        try mac.edit(at: 30) { $0.revert(revision) }
        XCTAssertEqual(mac.ledger.accounts, [cash])
        for device in [mac, phone] { try await device.sync() }

        for device in [phone, mac] {
            XCTAssertEqual(device.ledger.accounts, [cash])
            XCTAssertEqual(device.ledger.records, [lunch])
        }
    }

    /// 排程入帳的紀錄刪掉再復原：不可被另一台的自動入帳或刪除標記蓋掉，也不可多一筆。
    func testAnUndoneDeleteOfAScheduledRecordComesBackOnce() async throws {
        let (phone, mac) = try await pair()
        let now = Date(timeIntervalSinceReferenceDate: 500)
        let schedule = Schedule(record: expense(30), frequency: .monthly, start: Day(now))
        try phone.edit(at: 5) {
            $0.saveSchedule(schedule, on: now)
            $0.postDueRecords(on: now, deleted: [])
        }
        for device in [phone, mac] { try await device.sync() }
        let posted = mac.ledger.records
        XCTAssertEqual(posted.count, 1)

        var revision = RecordRevision()
        try mac.edit(at: 10) { revision = $0.apply(.delete, to: [posted[0].id]) }
        for device in [mac, phone] { try await device.sync() }
        try mac.edit(at: 20) { $0.revert(revision) }
        for device in [mac, phone] { try await device.sync() }

        for device in [phone, mac] {
            let deleted = try device.store.deletedRecordIDs()
            try device.edit(at: 30) { $0.postDueRecords(on: now, deleted: deleted) }
            XCTAssertEqual(device.ledger.records, posted)
        }
    }

    /// 加入順位欄位之前存的第 2 版檔案。這段不可改。
    func testAVersion2FileWithoutOrderKeepsItsListOrderWhenMerged() async throws {
        let phone = Device(cloud)
        let items = ["33333333-3333-3333-3333-333333333333", "11111111-1111-1111-1111-111111111111"].map {
            #"{"kind":"account","id":"\#($0)","modifiedAt":5,"value":{"id":"\#($0)","name":"\#($0.prefix(1))","kind":"cash","initialBalance":0}}"#
        }
        try FileManager.default.createDirectory(at: phone.store.url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(#"{"version":2,"items":[\#(items.joined(separator: ","))]}"#.utf8).write(to: phone.store.url)

        let mac = Device(cloud)
        try mac.edit(at: 10) { $0.accounts = [cash] }
        for device in [mac, phone, mac] { try await device.sync() }

        XCTAssertEqual(phone.ledger.accounts.map(\.name), ["3", "1", "現金"])
        XCTAssertEqual(mac.ledger.accounts.map(\.name), ["3", "1", "現金"])
    }
}
