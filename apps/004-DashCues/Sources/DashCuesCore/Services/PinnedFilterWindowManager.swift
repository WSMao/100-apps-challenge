import AppKit
import Combine
import SwiftUI

/// Floating, read-only windows for pinned filters. Keyed by the filter value: pinning the same
/// filter again focuses the existing window; closing the window unpins. Not persisted.
@MainActor
final class PinnedFilterWindowManager: NSObject, ObservableObject, NSWindowDelegate {
    enum Outcome: Equatable { case created, focused, refused }

    private var windows: [PinnedFilter: PinnedFilterPanel] = [:]
    @Published private(set) var pinnedFilters = Set<PinnedFilter>()
    private let store: ShortcutStore
    private let settings: PanelSettingsStore
    private let clipboardWriter: (String) -> Bool
    private var titleObservation: AnyCancellable?

    init(store: ShortcutStore, settings: PanelSettingsStore? = nil, clipboardWriter: @escaping (String) -> Bool = SystemClipboardWriter.write) {
        self.store = store
        self.settings = settings ?? PanelSettingsStore(defaults: nil)
        self.clipboardWriter = clipboardWriter
        super.init()
        // Titles follow renames of Apps and Sheets.
        titleObservation = store.objectWillChange
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in self?.refreshTitles() }
    }

    func isPinned(_ filter: PinnedFilter) -> Bool { windows[filter] != nil }

    func window(for filter: PinnedFilter) -> NSPanel? { windows[filter] }

    @discardableResult
    func pin(chips: [FilterChip]) -> Outcome {
        guard let filter = PinnedFilter(chips: chips) else { return .refused }
        return pin(filter)
    }

    @discardableResult
    func pin(_ filter: PinnedFilter) -> Outcome {
        if let existing = windows[filter] {
            existing.makeKeyAndOrderFront(nil)
            return .focused
        }
        let model = PinnedFilterModel(filter: filter, store: store, settings: settings, clipboardWriter: clipboardWriter)
        let panel = PinnedFilterPanel(
            contentRect: NSRect(x: 0, y: 0, width: 420, height: 480),
            styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false
        )
        panel.model = model
        panel.title = model.title
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.isMovableByWindowBackground = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.isReleasedWhenClosed = false
        panel.delegate = self
        panel.contentViewController = NSHostingController(rootView: PinnedFilterView(store: store, model: model))
        windows[filter] = panel
        pinnedFilters.insert(filter)
        panel.centerInVisibleFrame()
        NSApp.activate(ignoringOtherApps: true)
        panel.makeKeyAndOrderFront(nil)
        return .created
    }

    func close(_ filter: PinnedFilter) { windows[filter]?.close() }

    func windowWillClose(_ notification: Notification) {
        guard let closed = notification.object as? NSWindow,
              let filter = windows.first(where: { $0.value === closed })?.key else { return }
        windows.removeValue(forKey: filter)
        pinnedFilters.remove(filter)
    }

    private func refreshTitles() {
        for (filter, panel) in windows {
            let title = filter.title(applications: store.applications)
            if panel.title != title { panel.title = title }
        }
    }
}
