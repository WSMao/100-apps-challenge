import XCTest
@testable import DashCuesCore

/// #230: the Swift model says `items` (CodingKey `items = "entries"`), but the stored JSON (data file and backups) keeps the
/// key `"entries"` so data written by older versions loads unchanged.
final class StoredItemsKeyTests: XCTestCase {
    func testKeyValueCheatsheetStoresItemsUnderLegacyEntriesKey() throws {
        let sheet = KeyValueCheatsheet(name: "S", items: [KeyValueItem(id: "i1", key: "k", value: "v", tags: ["Git"])])
        let json = try XCTUnwrap(String(data: JSONEncoder().encode(sheet), encoding: .utf8))
        XCTAssertTrue(json.contains("\"entries\""))
        XCTAssertFalse(json.contains("\"items\""))
    }

    func testAppSheetStoresKeyValueItemsUnderLegacyEntriesKey() throws {
        let sheet = AppSheet.keyValue(KeyValueCheatsheet(name: "S", items: [KeyValueItem(id: "i1", key: "k", value: "v")]))
        let json = try XCTUnwrap(String(data: JSONEncoder().encode(sheet), encoding: .utf8))
        XCTAssertTrue(json.contains("\"entries\""))
        XCTAssertFalse(json.contains("\"items\""))
    }

    func testLegacyEntriesKeyDecodesAndRoundTripsIdentically() throws {
        let legacy = Data(#"{"id":"s","name":"Old","entries":[{"id":"i1","key":"k","value":"v","tags":["Git"]}]}"#.utf8)
        let decoded = try JSONDecoder().decode(KeyValueCheatsheet.self, from: legacy)
        XCTAssertEqual(decoded.items.map(\.id), ["i1"])
        XCTAssertEqual(decoded.items.first?.key, "k")
        XCTAssertEqual(decoded.items.first?.value, "v")
        XCTAssertEqual(decoded.items.first?.tags, ["Git"])
        let reencoded = try JSONDecoder().decode(KeyValueCheatsheet.self, from: JSONEncoder().encode(decoded))
        XCTAssertEqual(reencoded, decoded)

        let sheetJSON = Data(#"{"type":"keyValue","id":"s","name":"Old","entries":[{"id":"i1","key":"k","value":"v"}]}"#.utf8)
        guard case .keyValue(let sheet) = try JSONDecoder().decode(AppSheet.self, from: sheetJSON) else { return XCTFail("kind") }
        XCTAssertEqual(sheet.items.map(\.key), ["k"])
    }
}
