import SwiftUI
import DelphinIOSKit

#if os(iOS)
/// `@main` SwiftUI App entry point for the Delphin iOS application.
@main
struct DelphinIOSApp: App {
    @State private var environment: DelphinIOSEnvironment

    init() {
        let resolved: DelphinIOSEnvironment
        if let live = try? DelphinIOSEnvironment.live() {
            resolved = live
        } else if let fallback = try? DelphinIOSEnvironment.inMemory() {
            resolved = fallback
        } else {
            fatalError("Failed to initialize DelphinIOSEnvironment.")
        }
        _environment = State(initialValue: resolved)
    }

    var body: some Scene {
        DelphinAppScene(environment: environment)
    }
}
#else
@main
struct DelphinIOSPreviewHost: App {
    @State private var environment: DelphinIOSEnvironment

    init() {
        let fallback = (try? DelphinIOSEnvironment.inMemory()) ?? {
            fatalError("Failed to initialize preview DelphinIOSEnvironment.")
        }()
        _environment = State(initialValue: fallback)
    }

    var body: some Scene {
        DelphinAppScene(environment: environment)
    }
}
#endif
