import CoreFoundation
import Foundation

@MainActor
public final class DarwinNotificationCenter: CrossProcessNotifying {
    private let notificationName: String
    private var handler: (@MainActor () -> Void)?
    private var isRegistered = false

    public init(notificationName: String = VritingAppGroup.darwinNotificationName) {
        self.notificationName = notificationName
    }

    deinit {
        if isRegistered {
            let center = CFNotificationCenterGetDarwinNotifyCenter()
            CFNotificationCenterRemoveObserver(
                center,
                Unmanaged.passUnretained(self).toOpaque(),
                CFNotificationName(notificationName as CFString),
                nil
            )
        }
    }

    public func postNotification() {
        let center = CFNotificationCenterGetDarwinNotifyCenter()
        CFNotificationCenterPostNotification(
            center,
            CFNotificationName(notificationName as CFString),
            nil,
            nil,
            true
        )
    }

    public func startObserving(_ handler: @escaping @MainActor () -> Void) {
        self.handler = handler
        guard !isRegistered else { return }

        let center = CFNotificationCenterGetDarwinNotifyCenter()
        let observer = Unmanaged.passUnretained(self).toOpaque()
        CFNotificationCenterAddObserver(
            center,
            observer,
            { _, observer, _, _, _ in
                guard let observer else { return }
                let instance = Unmanaged<DarwinNotificationCenter>.fromOpaque(observer).takeUnretainedValue()
                Task { @MainActor [weak instance] in
                    instance?.handler?()
                }
            },
            notificationName as CFString,
            nil,
            .deliverImmediately
        )
        isRegistered = true
    }

    public func stopObserving() {
        handler = nil
        guard isRegistered else { return }
        let center = CFNotificationCenterGetDarwinNotifyCenter()
        CFNotificationCenterRemoveObserver(
            center,
            Unmanaged.passUnretained(self).toOpaque(),
            CFNotificationName(notificationName as CFString),
            nil
        )
        isRegistered = false
    }
}
