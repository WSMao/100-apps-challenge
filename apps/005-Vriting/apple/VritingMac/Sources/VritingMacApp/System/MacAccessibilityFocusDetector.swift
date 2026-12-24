import ApplicationServices
import CoreKit
import Foundation

@MainActor
public final class MacAccessibilityFocusDetector: AccessibilityFocusDetecting {
    private static let editableRoles: Set<String> = [
        kAXTextFieldRole as String,
        kAXTextAreaRole as String,
        kAXComboBoxRole as String,
        "AXSearchField"
    ]

    public init() {}

    public func hasEditableTextFocus() -> Bool {
        guard AXIsProcessTrusted() else {
            return false
        }

        let systemWide = AXUIElementCreateSystemWide()
        var focusedRef: CFTypeRef?
        let result = AXUIElementCopyAttributeValue(
            systemWide,
            kAXFocusedUIElementAttribute as CFString,
            &focusedRef
        )
        guard result == .success, let focusedRef else {
            return false
        }
        let focusedElement = focusedRef as! AXUIElement

        // 1. Standard native editable roles
        var roleRef: CFTypeRef?
        if AXUIElementCopyAttributeValue(focusedElement, kAXRoleAttribute as CFString, &roleRef) == .success,
           let role = roleRef as? String,
           Self.editableRoles.contains(role) {
            return isElementEditableOrEnabled(focusedElement)
        }

        // 2. Web contenteditable / Electron / custom editor elements exposing AXEditable or settable AXValue + AXSelectedTextRange
        var editableRef: CFTypeRef?
        if AXUIElementCopyAttributeValue(focusedElement, "AXEditable" as CFString, &editableRef) == .success,
           let isEditable = editableRef as? Bool,
           isEditable {
            return true
        }

        var selectedRangeRef: CFTypeRef?
        let hasSelectedRange = AXUIElementCopyAttributeValue(
            focusedElement,
            kAXSelectedTextRangeAttribute as CFString,
            &selectedRangeRef
        ) == .success

        var isValueSettable: DarwinBoolean = false
        let checkedSettable = AXUIElementIsAttributeSettable(
            focusedElement,
            kAXValueAttribute as CFString,
            &isValueSettable
        ) == .success

        return hasSelectedRange && checkedSettable && isValueSettable.boolValue
    }

    private func isElementEditableOrEnabled(_ element: AXUIElement) -> Bool {
        var enabledRef: CFTypeRef?
        if AXUIElementCopyAttributeValue(element, kAXEnabledAttribute as CFString, &enabledRef) == .success,
           let enabled = enabledRef as? Bool,
           !enabled {
            return false
        }
        return true
    }
}
