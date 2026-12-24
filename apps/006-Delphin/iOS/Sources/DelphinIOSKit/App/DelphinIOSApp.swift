import SwiftUI
import DelphinCore

/// Reusable SwiftUI `Scene` encapsulating the Delphin iOS root interface with zero login screens.
public struct DelphinAppScene: Scene {
    public let environment: DelphinIOSEnvironment

    public init(environment: DelphinIOSEnvironment) {
        self.environment = environment
    }

    public var body: some Scene {
        WindowGroup {
            DelphinIOSRootView(environment: environment)
        }
    }
}

/// Ready-to-use `App` shell type that boots `DelphinIOSEnvironment.live()` (falling back to in-memory
/// if CloudKit/disk initialization fails) and mounts `DelphinAppScene`.
/// Pair with `@main` in the iOS app target (`DelphinIOS`).
public struct DelphinIOSAppShell: App {
    @State private var environment: DelphinIOSEnvironment

    public init() {
        let resolvedEnvironment: DelphinIOSEnvironment
        if let live = try? DelphinIOSEnvironment.live() {
            resolvedEnvironment = live
        } else if let fallback = try? DelphinIOSEnvironment.inMemory() {
            resolvedEnvironment = fallback
        } else {
            fatalError("Failed to bootstrap DelphinIOSEnvironment.")
        }
        _environment = State(initialValue: resolvedEnvironment)
    }

    public var body: some Scene {
        DelphinAppScene(environment: environment)
    }
}
