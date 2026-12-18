import CryptoKit
import Foundation

/// Thread-safe cache for downloaded pronunciation audio data, keyed by remote URL.
/// Supports fast in-memory lookup with optional disk persistence for offline reuse.
public actor AudioCache {
    private var memoryCache: [URL: Data] = [:]
    private let diskDirectory: URL?

    public init(diskDirectory: URL? = nil) {
        self.diskDirectory = diskDirectory
    }

    /// Returns a default disk-backed cache inside the platform Caches directory.
    public static func defaultDiskCache() -> AudioCache {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
        let dir = base?.appending(path: "DelphinAudioCache", directoryHint: .isDirectory)
        return AudioCache(diskDirectory: dir)
    }

    public func data(for url: URL) -> Data? {
        if let cached = memoryCache[url] {
            return cached
        }
        guard let fileURL = fileURL(for: url),
              let diskData = try? Data(contentsOf: fileURL),
              !diskData.isEmpty else {
            return nil
        }
        memoryCache[url] = diskData
        return diskData
    }

    public func store(_ data: Data, for url: URL) {
        guard !data.isEmpty else { return }
        memoryCache[url] = data

        guard let diskDirectory, let fileURL = fileURL(for: url) else {
            return
        }
        try? FileManager.default.createDirectory(at: diskDirectory, withIntermediateDirectories: true)
        try? data.write(to: fileURL, options: .atomic)
    }

    public func remove(for url: URL) {
        memoryCache.removeValue(forKey: url)
        if let fileURL = fileURL(for: url) {
            try? FileManager.default.removeItem(at: fileURL)
        }
    }

    public func clear() {
        memoryCache.removeAll()
        if let diskDirectory {
            try? FileManager.default.removeItem(at: diskDirectory)
        }
    }

    private func fileURL(for url: URL) -> URL? {
        guard let diskDirectory else { return nil }
        let digest = SHA256.hash(data: Data(url.absoluteString.utf8))
        let hex = digest.map { String(format: "%02x", $0) }.joined()
        return diskDirectory.appending(path: "\(hex).audio")
    }
}
