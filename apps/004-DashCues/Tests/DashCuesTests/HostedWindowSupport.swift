import AppKit
import SwiftUI
import XCTest
@testable import DashCuesCore

/// Shared harness for tests that host SwiftUI views in a real NSWindow.
///
/// `teardown()` must run (use `defer`) so that SwiftUI sees `onDisappear` and the dashboard's
/// local key monitor is removed. Merely ordering the window out leaves the monitor live, and a
/// stale monitor then consumes keys for a previous test's store and navigation state.
@MainActor
final class HostedWindow {
    let window: NSWindow

    init<Content: View>(rootView: Content, size: NSSize = NSSize(width: 900, height: 600)) {
        window = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                          styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentViewController = NSHostingController(rootView: rootView)
        window.makeKeyAndOrderFront(nil)
        window.setFrame(NSRect(origin: .zero, size: size), display: true)
    }

    func teardown() {
        window.makeFirstResponder(nil)
        window.contentViewController = nil
        window.orderOut(nil)
        window.close()
        HostedWindow.drain()
    }

    /// Runs the main run loop (and delivers queued events) once.
    static func drain(_ seconds: TimeInterval = 0.02) {
        while let event = NSApp.nextEvent(matching: .any, until: nil, inMode: .default, dequeue: true) {
            NSApp.sendEvent(event)
        }
        RunLoop.main.run(mode: .default, before: Date().addingTimeInterval(seconds))
    }

    /// Polls `condition` while pumping the run loop; returns whether it became true within `timeout`.
    @discardableResult
    static func waitUntil(timeout: TimeInterval = 3, _ condition: () -> Bool) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if condition() { return true }
            drain(0.01)
        }
        return condition()
    }

    /// A hosted `DashboardView` accepts keys once it installed its key monitor and moved focus to the
    /// sidebar list; keys sent earlier are routed before that async focus change and get lost.
    func waitUntilDashboardReady(timeout: TimeInterval = 5) -> Bool {
        HostedWindow.waitUntil(timeout: timeout) {
            DashboardKeyMonitor.liveCount >= 1 && window.firstResponder is NSTableView
        }
    }

    func sendKeyDown(keyCode: UInt16, characters: String = "", modifiers: NSEvent.ModifierFlags = []) {
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: modifiers,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
            characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: keyCode
        ) else { return }
        NSApp.postEvent(event, atStart: false)
        HostedWindow.drain()
    }
}
