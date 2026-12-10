import AppKit
import VritingMacApp

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = VritingAppDelegate()
    app.delegate = delegate
    app.run()
}
