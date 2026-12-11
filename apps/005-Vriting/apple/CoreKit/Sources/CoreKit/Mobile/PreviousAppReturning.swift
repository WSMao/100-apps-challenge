import Foundation

@MainActor
public protocol PreviousAppReturning: AnyObject {
    @discardableResult
    func returnToPreviousApp() -> Bool
}

@MainActor
public final class NoOpPreviousAppReturner: PreviousAppReturning {
    public init() {}

    @discardableResult
    public func returnToPreviousApp() -> Bool {
        false
    }
}
