import Carbon
import Foundation

/// Registers the global macOS screenshot OCR hotkey (`⌥⇧O`) via Carbon `RegisterEventHotKey`
/// so users can invoke region OCR from any foreground application without needing Accessibility permissions.
@MainActor
public final class OCRGlobalShortcutMonitor {
    private static let signature: OSType = 0x444C504F // 'DLPO'
    private static let hotKeyIDValue: UInt32 = 1

    private var hotKeyRef: EventHotKeyRef?
    private var eventHandlerRef: EventHandlerRef?
    private let onTrigger: @MainActor () -> Void

    public init(onTrigger: @escaping @MainActor () -> Void) {
        self.onTrigger = onTrigger
    }

    public func start() {
        guard hotKeyRef == nil else { return }

        var eventSpec = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard),
            eventKind: UInt32(kEventHotKeyPressed)
        )

        let userData = Unmanaged.passUnretained(self).toOpaque()
        let installStatus = InstallEventHandler(
            GetApplicationEventTarget(),
            { _, event, userData in
                guard let event, let userData else { return noErr }
                var incomingID = EventHotKeyID()
                let status = GetEventParameter(
                    event,
                    EventParamName(kEventParamDirectObject),
                    EventParamType(typeEventHotKeyID),
                    nil,
                    MemoryLayout<EventHotKeyID>.size,
                    nil,
                    &incomingID
                )
                guard status == noErr,
                      incomingID.signature == OCRGlobalShortcutMonitor.signature,
                      incomingID.id == OCRGlobalShortcutMonitor.hotKeyIDValue else {
                    return noErr
                }

                let monitor = Unmanaged<OCRGlobalShortcutMonitor>.fromOpaque(userData).takeUnretainedValue()
                Task { @MainActor in
                    monitor.onTrigger()
                }
                return noErr
            },
            1,
            &eventSpec,
            userData,
            &eventHandlerRef
        )

        guard installStatus == noErr else { return }

        let hotKeyID = EventHotKeyID(signature: Self.signature, id: Self.hotKeyIDValue)
        let modifiers = UInt32(optionKey | shiftKey)
        let keyCode = UInt32(kVK_ANSI_O)
        RegisterEventHotKey(
            keyCode,
            modifiers,
            hotKeyID,
            GetApplicationEventTarget(),
            0,
            &hotKeyRef
        )
    }

    public func stop() {
        if let hotKeyRef {
            UnregisterEventHotKey(hotKeyRef)
            self.hotKeyRef = nil
        }
        if let eventHandlerRef {
            RemoveEventHandler(eventHandlerRef)
            self.eventHandlerRef = nil
        }
    }
}
