import AppKit
import CoreGraphics
import Foundation
import Testing
@testable import DelphinMacKit

@Suite("DelphinAppContainer OCR Wiring & OCROverlayWindowController")
@MainActor
struct DelphinAppContainerOCRIntegrationTests {

    @Test("DelphinAppContainer uses unified CloudKit private database container and store name")
    func containerUsesUnifiedCloudKitPrivateContainer() {
        let config = DelphinAppContainer.makeProductionModelConfiguration()
        #expect(config.name == "DelphinCloudStore")
        #expect(config.isStoredInMemoryOnly == false)
        #expect(config.cloudKitContainerIdentifier == "iCloud.com.wsmao.delphin")
    }

    @Test("DelphinAppContainer wires onTriggerRegionOCR automatically on initialization")
    func containerWiresRegionOCRTrigger() {
        let suiteName = "com.wsmao.delphin.container.ocr.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let container = DelphinAppContainer(inMemory: true, userDefaults: defaults)

        #expect(container.onTriggerRegionOCR != nil)
    }

    @Test("OCROverlayWindowController creates borderless transparent screen-saver-level overlay panels")
    func configuresOverlayPanelForMultiMonitorSelection() {
        let secondaryMonitorFrame = CGRect(x: -1440, y: 0, width: 1440, height: 900)
        let panel = OCROverlayWindowController.makeOverlayPanel(frame: secondaryMonitorFrame)

        #expect(panel.styleMask.contains(.borderless))
        #expect(panel.isOpaque == false)
        #expect(panel.level == .screenSaver)
        #expect(panel.frame == secondaryMonitorFrame)
    }

    @Test("OCROverlayWindowController creates a keyable floating movable reader panel for OCR text selection")
    func configuresKeyableFloatingReaderPanel() {
        let readerFrame = CGRect(x: 200, y: 240, width: 520, height: 320)
        let panel = OCROverlayWindowController.makeResultReaderPanel(frame: readerFrame)

        #expect(panel.level == .floating)
        #expect(panel.canBecomeKey == true)
        #expect(panel.becomesKeyOnlyIfNeeded == false)
        #expect(panel.isMovableByWindowBackground == true)
        #expect(panel.isOpaque == false)
        #expect(panel.frame == readerFrame)
    }
}
