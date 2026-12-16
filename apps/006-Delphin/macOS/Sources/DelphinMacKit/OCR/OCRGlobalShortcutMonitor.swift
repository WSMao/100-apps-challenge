import Carbon
import Foundation

/// Carbon virtual key code + modifier mask pair for registering a global OCR hotkey.
public struct OCRHotKeyDescriptor: Equatable, Hashable, Sendable {
    public let keyCode: UInt32
    public let modifiers: UInt32

    public init(keyCode: UInt32, modifiers: UInt32) {
        self.keyCode = keyCode
        self.modifiers = modifiers
    }
}

/// Injectable registration seam for Carbon global hotkeys, allowing unit tests to verify
/// custom shortcut parsing, registration, and re-registration without OS hotkey collisions.
@MainActor
public protocol OCRHotKeyRegistering: AnyObject {
    @discardableResult
    func register(
        hotKey: OCRHotKeyDescriptor,
        onTrigger: @escaping @MainActor () -> Void
    ) -> Bool

    func unregister()
}

/// Live Carbon `RegisterEventHotKey` implementation.
@MainActor
public final class CarbonOCRHotKeyRegistrar: OCRHotKeyRegistering {
    private static let signature: OSType = 0x444C504F // 'DLPO'
    private static let hotKeyIDValue: UInt32 = 1

    private var hotKeyRef: EventHotKeyRef?
    private var eventHandlerRef: EventHandlerRef?
    private var onTrigger: (@MainActor () -> Void)?

    public init() {}

    @discardableResult
    public func register(
        hotKey: OCRHotKeyDescriptor,
        onTrigger: @escaping @MainActor () -> Void
    ) -> Bool {
        unregister()
        self.onTrigger = onTrigger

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
                      incomingID.signature == CarbonOCRHotKeyRegistrar.signature,
                      incomingID.id == CarbonOCRHotKeyRegistrar.hotKeyIDValue else {
                    return noErr
                }

                let registrar = Unmanaged<CarbonOCRHotKeyRegistrar>.fromOpaque(userData).takeUnretainedValue()
                Task { @MainActor in
                    registrar.onTrigger?()
                }
                return noErr
            },
            1,
            &eventSpec,
            userData,
            &eventHandlerRef
        )

        guard installStatus == noErr else {
            self.onTrigger = nil
            return false
        }

        let hotKeyID = EventHotKeyID(signature: Self.signature, id: Self.hotKeyIDValue)
        let registerStatus = RegisterEventHotKey(
            hotKey.keyCode,
            hotKey.modifiers,
            hotKeyID,
            GetApplicationEventTarget(),
            0,
            &hotKeyRef
        )
        if registerStatus != noErr {
            unregister()
            return false
        }
        return true
    }

    public func unregister() {
        if let hotKeyRef {
            UnregisterEventHotKey(hotKeyRef)
            self.hotKeyRef = nil
        }
        if let eventHandlerRef {
            RemoveEventHandler(eventHandlerRef)
            self.eventHandlerRef = nil
        }
        onTrigger = nil
    }
}

/// Registers the global macOS screenshot OCR hotkey parsed from `DelphinSettingsStore.ocrShortcut`
/// (falling back to `⌥⇧O` only when parsing fails) and automatically re-registers when the setting changes.
@MainActor
public final class OCRGlobalShortcutMonitor {
    public static let defaultHotKey = OCRHotKeyDescriptor(
        keyCode: UInt32(kVK_ANSI_O),
        modifiers: UInt32(optionKey | shiftKey)
    )

    private weak var settingsStore: DelphinSettingsStore?
    private let registrar: any OCRHotKeyRegistering
    private let onTrigger: @MainActor () -> Void
    private var isStarted: Bool = false
    public private(set) var activeHotKey: OCRHotKeyDescriptor?

    public init(
        settingsStore: DelphinSettingsStore? = nil,
        registrar: (any OCRHotKeyRegistering)? = nil,
        onTrigger: @escaping @MainActor () -> Void
    ) {
        self.settingsStore = settingsStore
        self.registrar = registrar ?? CarbonOCRHotKeyRegistrar()
        self.onTrigger = onTrigger
    }

    /// Parses a human-readable shortcut string using `GlobalShortcutParser` and converts it to
    /// a Carbon virtual key code + modifier mask, falling back to `⌥⇧O` if parsing fails.
    public static func resolveHotKey(from rawShortcut: String) -> OCRHotKeyDescriptor {
        guard let parsed = GlobalShortcutParser.parse(rawShortcut),
              let keyCode = carbonKeyCode(for: parsed.key) else {
            return defaultHotKey
        }
        let modifiers = carbonModifiers(for: parsed.modifiers)
        guard modifiers != 0 else {
            return defaultHotKey
        }
        return OCRHotKeyDescriptor(keyCode: keyCode, modifiers: modifiers)
    }

    public func start() {
        guard !isStarted else { return }
        isStarted = true

        settingsStore?.onOCRShortcutChanged = { [weak self] newShortcut in
            self?.updateShortcut(newShortcut)
        }

        let rawShortcut = settingsStore?.ocrShortcut ?? DelphinSettingsStore.defaultOCRShortcut
        registerResolvedHotKey(from: rawShortcut)
    }

    /// Re-registers the global hotkey with a newly configured shortcut string.
    public func updateShortcut(_ rawShortcut: String) {
        guard isStarted else { return }
        registrar.unregister()
        registerResolvedHotKey(from: rawShortcut)
    }

    public func stop() {
        guard isStarted else { return }
        isStarted = false
        settingsStore?.onOCRShortcutChanged = nil
        registrar.unregister()
        activeHotKey = nil
    }

    private func registerResolvedHotKey(from rawShortcut: String) {
        let descriptor = Self.resolveHotKey(from: rawShortcut)
        if registrar.register(hotKey: descriptor, onTrigger: onTrigger) {
            activeHotKey = descriptor
        } else {
            activeHotKey = nil
        }
    }

    private static func carbonModifiers(for modifiers: ShortcutModifiers) -> UInt32 {
        var result: UInt32 = 0
        if modifiers.contains(.command) { result |= UInt32(cmdKey) }
        if modifiers.contains(.option) { result |= UInt32(optionKey) }
        if modifiers.contains(.control) { result |= UInt32(controlKey) }
        if modifiers.contains(.shift) { result |= UInt32(shiftKey) }
        return result
    }

    private static func carbonKeyCode(for key: String) -> UInt32? {
        switch key.lowercased() {
        case "a": return UInt32(kVK_ANSI_A)
        case "b": return UInt32(kVK_ANSI_B)
        case "c": return UInt32(kVK_ANSI_C)
        case "d": return UInt32(kVK_ANSI_D)
        case "e": return UInt32(kVK_ANSI_E)
        case "f": return UInt32(kVK_ANSI_F)
        case "g": return UInt32(kVK_ANSI_G)
        case "h": return UInt32(kVK_ANSI_H)
        case "i": return UInt32(kVK_ANSI_I)
        case "j": return UInt32(kVK_ANSI_J)
        case "k": return UInt32(kVK_ANSI_K)
        case "l": return UInt32(kVK_ANSI_L)
        case "m": return UInt32(kVK_ANSI_M)
        case "n": return UInt32(kVK_ANSI_N)
        case "o": return UInt32(kVK_ANSI_O)
        case "p": return UInt32(kVK_ANSI_P)
        case "q": return UInt32(kVK_ANSI_Q)
        case "r": return UInt32(kVK_ANSI_R)
        case "s": return UInt32(kVK_ANSI_S)
        case "t": return UInt32(kVK_ANSI_T)
        case "u": return UInt32(kVK_ANSI_U)
        case "v": return UInt32(kVK_ANSI_V)
        case "w": return UInt32(kVK_ANSI_W)
        case "x": return UInt32(kVK_ANSI_X)
        case "y": return UInt32(kVK_ANSI_Y)
        case "z": return UInt32(kVK_ANSI_Z)
        case "0": return UInt32(kVK_ANSI_0)
        case "1": return UInt32(kVK_ANSI_1)
        case "2": return UInt32(kVK_ANSI_2)
        case "3": return UInt32(kVK_ANSI_3)
        case "4": return UInt32(kVK_ANSI_4)
        case "5": return UInt32(kVK_ANSI_5)
        case "6": return UInt32(kVK_ANSI_6)
        case "7": return UInt32(kVK_ANSI_7)
        case "8": return UInt32(kVK_ANSI_8)
        case "9": return UInt32(kVK_ANSI_9)
        default: return nil
        }
    }
}
