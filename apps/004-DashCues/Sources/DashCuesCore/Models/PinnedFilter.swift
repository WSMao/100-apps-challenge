import Foundation

/// A pinned window's filter: the panel's chips at the moment of pinning. Windows are keyed by this
/// value and re-filter live from the store (nothing but the chips is remembered).
/// A "pinned App" is just an app-chip-only filter.
struct PinnedFilter: Hashable {
    let chips: [FilterChip]

    /// Pinning needs at least one chip.
    static func canPin(chips: [FilterChip]) -> Bool { !chips.isEmpty }

    init?(chips: [FilterChip]) {
        guard Self.canPin(chips: chips) else { return nil }
        self.chips = chips.map {
            if case .keyword(let text) = $0 { return .keyword(text.trimmingCharacters(in: .whitespacesAndNewlines)) }
            return $0
        }
    }

    init(applicationID: String) { chips = [.app(applicationID)] }

    /// `Git › 常用指令 › "worktree"`.
    func title(applications: [ShortcutApplication]) -> String {
        let app = chips.lazy.compactMap { chip -> ShortcutApplication? in
            if case .app(let id) = chip { return applications.first { $0.id == id } }
            return nil
        }.first
        return chips.map { chip -> String in
            switch chip {
            case .app(let id): return app?.name ?? id
            case .sheet(let id):
                return (app?.sheets ?? applications.flatMap(\.sheets)).first { $0.id == id }?.name ?? id
            case .keyword(let text): return "\"\(text)\""
            }
        }.joined(separator: " › ")
    }

    /// Recomputed from the current data on every call.
    func results(applications: [ShortcutApplication]) -> PanelSearchResults {
        PanelResultGenerator.scopedResults(chips: chips, applications: applications, requiresKeyword: false)
    }
}
