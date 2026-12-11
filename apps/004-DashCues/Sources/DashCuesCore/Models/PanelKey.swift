import Foundation

/// Hardware key codes the menu panel and pinned windows route themselves.
enum PanelKey {
    static let returnKey: UInt16 = 36
    static let keypadEnter: UInt16 = 76
    static let escape: UInt16 = 53
    static let delete: UInt16 = 51
    static let space: UInt16 = 49
    static let leftArrow: UInt16 = 123
    static let rightArrow: UInt16 = 124
    static let downArrow: UInt16 = 125
    static let upArrow: UInt16 = 126

    static func isEnter(_ keyCode: UInt16) -> Bool { keyCode == returnKey || keyCode == keypadEnter }
}

/// Outcome of offering a key to the slash-command / /apps picker handling.
enum CommandKeyResult: Equatable {
    case handled
    /// Not a command-mode or picker key: the normal keyboard routing continues.
    case passThrough
}
