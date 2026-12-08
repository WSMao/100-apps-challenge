import AppKit

/// Installs and removes the dashboard's local keyDown monitor and counts the live ones, so a
/// monitor that outlives its window (and keeps consuming keys for stale state) is detectable.
@MainActor
enum DashboardKeyMonitor {
    private(set) static var liveCount = 0

    static func install(_ handler: @escaping (NSEvent) -> NSEvent?) -> Any? {
        guard let monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown, handler: handler) else { return nil }
        liveCount += 1
        return monitor
    }

    static func remove(_ monitor: Any) {
        NSEvent.removeMonitor(monitor)
        liveCount -= 1
    }
}
