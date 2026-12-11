import Foundation

@MainActor
public protocol BackgroundTaskExecuting: AnyObject {
    func beginTask(named name: String, onExpiration: @escaping @MainActor () -> Void) -> Int
    func endTask(_ identifier: Int)
}

@MainActor
public final class NoOpBackgroundTaskExecutor: BackgroundTaskExecuting {
    public init() {}

    public func beginTask(named name: String, onExpiration: @escaping @MainActor () -> Void) -> Int {
        0
    }

    public func endTask(_ identifier: Int) {}
}
