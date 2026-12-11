import Foundation

public protocol FailedAudioStoring: Sendable {
    func persistAudio(_ audio: CapturedAudio, for entryID: UUID) throws -> URL
    func loadAudio(at url: URL, mimeType: String) throws -> CapturedAudio
    func removeAudio(at url: URL)
}

public final class AudioFileStore: FailedAudioStoring, @unchecked Sendable {
    private let baseDirectory: URL
    private let fileManager: FileManager

    public init(baseDirectory: URL, fileManager: FileManager = .default) throws {
        self.baseDirectory = baseDirectory
        self.fileManager = fileManager
        try fileManager.createDirectory(at: baseDirectory, withIntermediateDirectories: true)
    }

    public static func defaultApplicationSupportDirectory() throws -> URL {
        let appSupport = try FileManager.default.url(
            for: .applicationSupportDirectory,
            in: .userDomainMask,
            appropriateFor: nil,
            create: true
        )
        return appSupport
            .appendingPathComponent("Vriting", isDirectory: true)
            .appendingPathComponent("FailedAudio", isDirectory: true)
    }

    public static func failedAudioDirectory(inContainerURL containerURL: URL) -> URL {
        containerURL
            .appendingPathComponent("Vriting", isDirectory: true)
            .appendingPathComponent("FailedAudio", isDirectory: true)
    }

    public static func appGroupDirectory(
        identifier: String = VritingAppGroup.defaultIdentifier,
        fileManager: FileManager = .default
    ) throws -> URL {
        let containerURL = try VritingAppGroup.resolveContainerURL(identifier: identifier, fileManager: fileManager)
        return failedAudioDirectory(inContainerURL: containerURL)
    }

    public func persistAudio(_ audio: CapturedAudio, for entryID: UUID) throws -> URL {
        let ext = fileExtension(for: audio.mimeType)
        let destination = baseDirectory.appendingPathComponent("\(entryID.uuidString).\(ext)")
        try audio.data.write(to: destination, options: .atomic)
        return destination
    }

    public func loadAudio(at url: URL, mimeType: String) throws -> CapturedAudio {
        let data = try Data(contentsOf: url)
        return CapturedAudio(data: data, mimeType: mimeType, duration: 0)
    }

    public func removeAudio(at url: URL) {
        try? fileManager.removeItem(at: url)
    }

    private func fileExtension(for mimeType: String) -> String {
        switch mimeType.lowercased() {
        case "audio/wav", "audio/x-wav":
            return "wav"
        case "audio/mp4", "audio/m4a", "audio/x-m4a":
            return "m4a"
        case "audio/mpeg":
            return "mp3"
        default:
            return "bin"
        }
    }
}
