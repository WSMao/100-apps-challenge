import CoreKit
import Foundation
import UIKit

@MainActor
final class IOSClipboardAdapter: ClipboardAccessing {
    private let pasteboard: UIPasteboard

    init(pasteboard: UIPasteboard = .general) {
        self.pasteboard = pasteboard
    }

    var changeCount: Int {
        pasteboard.changeCount
    }

    func snapshot() -> ClipboardSnapshot {
        let items = pasteboard.items.map { item -> [String: Data] in
            var converted: [String: Data] = [:]
            for (key, value) in item {
                if let data = value as? Data {
                    converted[key] = data
                } else if let string = value as? String {
                    converted[key] = Data(string.utf8)
                }
            }
            return converted
        }
        return ClipboardSnapshot(items: items)
    }

    func writeString(_ text: String) {
        pasteboard.string = text
    }

    func restore(_ snapshot: ClipboardSnapshot) {
        pasteboard.items = snapshot.items.map { dict in
            var restored: [String: Any] = [:]
            for (key, data) in dict {
                restored[key] = data
            }
            return restored
        }
    }
}
