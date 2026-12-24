import AppKit
import SwiftUI
import DelphinMacKit

/// AppKit delegate that keeps Delphin resident in the Menu Bar even after the Main Window is closed.
@MainActor
final class DelphinAppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }
}

@main
struct DelphinMacApp: App {
    @NSApplicationDelegateAdaptor(DelphinAppDelegate.self) private var appDelegate
    @Environment(\.openWindow) private var openWindow

    @State private var container: DelphinAppContainer

    init() {
        let appContainer = DelphinAppContainer()
        appContainer.startGlobalCapture()
        _container = State(initialValue: appContainer)
    }

    var body: some Scene {
        MenuBarExtra {
            MenuBarContentView(
                container: container,
                onOpenMainWindow: {
                    NSApp.setActivationPolicy(.regular)
                    openWindow(id: "main")
                    NSApp.activate(ignoringOtherApps: true)
                },
                onQuit: {
                    NSApp.terminate(nil)
                }
            )
        } label: {
            Image(nsImage: DelphinMenuBarIcon.makeTemplateImage(pointSize: 18))
                .accessibilityLabel("Delphin")
        }
        .menuBarExtraStyle(.window)

        Window("Delphin", id: "main") {
            MainWindowView(container: container)
                .onDisappear {
                    NSApp.setActivationPolicy(.accessory)
                }
        }
        .defaultSize(width: 960, height: 640)
    }
}
