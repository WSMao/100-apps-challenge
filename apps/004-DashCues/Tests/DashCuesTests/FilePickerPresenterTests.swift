import AppKit
import XCTest
@testable import DashCuesCore

@MainActor
private final class StubPanelPresenter: FilePanelPresenting {
    var result: URL?
    private(set) var requests: [OpenPanelRequest] = []
    private(set) var windows: [NSWindow?] = []

    func presentOpenPanel(_ request: OpenPanelRequest, from window: NSWindow?, completion: @escaping (URL?) -> Void) {
        requests.append(request)
        windows.append(window)
        completion(result)
    }
}

@MainActor
final class FilePickerPresenterTests: XCTestCase {
    private var directory: URL!
    private var sheetWindow: NSWindow!
    private var stub: StubPanelPresenter!
    private var picker: ApplicationFormPicker!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("dashcues-picker-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        sheetWindow = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 100, height: 100), styleMask: [.titled], backing: .buffered, defer: false)
        stub = StubPanelPresenter()
        let window = sheetWindow
        picker = ApplicationFormPicker(presenter: stub, windowProvider: { window })
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: directory)
    }

    private func writePNG(width: Int, height: Int) throws -> URL {
        let rep = try XCTUnwrap(NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0))
        let url = directory.appendingPathComponent("icon.png")
        try XCTUnwrap(rep.representation(using: .png, properties: [:])).write(to: url)
        return url
    }

    private func makeApp(named name: String, bundleID: String, displayName: String?) throws -> URL {
        let contents = directory.appendingPathComponent("\(name).app/Contents")
        try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
        var plist: [String: Any] = ["CFBundleIdentifier": bundleID]
        if let displayName { plist["CFBundleDisplayName"] = displayName }
        try (plist as NSDictionary).write(to: contents.appendingPathComponent("Info.plist"))
        return directory.appendingPathComponent("\(name).app")
    }

    func testCustomIconPickerOpensFromTheSheetWindowAndAppliesImage() throws {
        stub.result = try writePNG(width: 1024, height: 512)
        var applied: Data?
        picker.pickCustomIcon { applied = $0 }

        XCTAssertTrue(stub.windows.first! === sheetWindow, "Panel must be hosted by the sheet's window.")
        XCTAssertEqual(stub.requests.first?.kind, .image)
        let rep = try XCTUnwrap(NSBitmapImageRep(data: try XCTUnwrap(applied)))
        XCTAssertEqual(rep.pixelsWide, 512)
        XCTAssertEqual(rep.pixelsHigh, 256)
    }

    func testCancelledPickersLeaveTheFormUntouched() {
        stub.result = nil
        var calls = 0
        picker.pickCustomIcon { _ in calls += 1 }
        picker.pickApplication { _ in calls += 1 }
        XCTAssertEqual(calls, 0)
        XCTAssertEqual(stub.requests.count, 2)
    }

    func testApplicationPickerAppliesNameAndBundleIdentifierAndCanReopen() throws {
        let app = try makeApp(named: "Foo", bundleID: "com.example.foo", displayName: "Foo Display")
        stub.result = app
        var picked: [PickedApplication] = []
        picker.pickApplication { picked.append($0) }
        picker.pickApplication { picked.append($0) }

        XCTAssertEqual(picked.count, 2)
        XCTAssertEqual(picked.first, PickedApplication(name: "Foo Display", bundleIdentifier: "com.example.foo"))
        XCTAssertEqual(stub.requests.first?.kind, .application)
        XCTAssertTrue(stub.windows.allSatisfy { $0 === sheetWindow })
    }

    func testApplicationNameFallsBackToFileName() throws {
        stub.result = try makeApp(named: "Bar", bundleID: "com.example.bar", displayName: nil)
        var picked: PickedApplication?
        picker.pickApplication { picked = $0 }
        XCTAssertEqual(picked?.name, "Bar")
    }
}
