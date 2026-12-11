import Foundation

public enum VritingDeepLink: Equatable, Sendable {
    case dictate(presetID: UUID?, source: String?)

    public static func dictateURL(presetID: UUID? = nil, source: String? = "keyboard") -> URL {
        var components = URLComponents()
        components.scheme = VritingAppGroup.urlScheme
        components.host = "dictate"

        var items: [URLQueryItem] = []
        if let presetID {
            items.append(URLQueryItem(name: "preset", value: presetID.uuidString))
        }
        if let source, !source.isEmpty {
            items.append(URLQueryItem(name: "source", value: source))
        }
        if !items.isEmpty {
            components.queryItems = items
        }

        return components.url ?? URL(string: "\(VritingAppGroup.urlScheme)://dictate")!
    }

    public static func parse(_ url: URL) -> VritingDeepLink? {
        guard let scheme = url.scheme?.lowercased(), scheme == VritingAppGroup.urlScheme else {
            return nil
        }

        let hostAction = url.host?.lowercased()
        let pathAction = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/")).lowercased()
        guard hostAction == "dictate" || (hostAction == nil && pathAction == "dictate") else {
            return nil
        }

        let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        let queryItems = components?.queryItems ?? []

        let rawPreset = queryItems.first(where: { $0.name == "preset" })?.value?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let presetID = rawPreset.flatMap(UUID.init(uuidString:))

        let rawSource = queryItems.first(where: { $0.name == "source" })?.value?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let source = (rawSource?.isEmpty == false) ? rawSource : nil

        return .dictate(presetID: presetID, source: source)
    }
}
