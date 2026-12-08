import AppKit
import UniformTypeIdentifiers

struct OpenPanelRequest: Equatable {
    enum Kind: Equatable { case image, application }
    let kind: Kind

    var contentTypes: [UTType] { kind == .image ? [.image] : [.application] }
    var directoryURL: URL? { kind == .application ? URL(fileURLWithPath: "/Applications", isDirectory: true) : nil }
}

/// Seam for opening file panels. `window` is the window hosting the form (for example the sheet);
/// implementations must present asynchronously attached to it, never with a synchronous `runModal()`.
@MainActor
protocol FilePanelPresenting {
    func presentOpenPanel(_ request: OpenPanelRequest, from window: NSWindow?, completion: @escaping (URL?) -> Void)
}

@MainActor
struct AppKitFilePanelPresenter: FilePanelPresenting {
    func presentOpenPanel(_ request: OpenPanelRequest, from window: NSWindow?, completion: @escaping (URL?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = request.contentTypes
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.directoryURL = request.directoryURL
        panel.prompt = "選擇"
        let handler: (NSApplication.ModalResponse) -> Void = { response in
            completion(response == .OK ? panel.url : nil)
        }
        if let window {
            panel.beginSheetModal(for: window, completionHandler: handler)
        } else {
            panel.begin(completionHandler: handler)
        }
    }
}

struct PickedApplication: Equatable {
    let name: String
    let bundleIdentifier: String
}

/// Drives the "custom icon" and "choose app" pickers of the application form.
/// Completions run only when the user picked a usable file; cancelling leaves the form untouched.
@MainActor
final class ApplicationFormPicker {
    private let presenter: FilePanelPresenting
    private let windowProvider: () -> NSWindow?

    init(presenter: FilePanelPresenting? = nil,
         windowProvider: @escaping () -> NSWindow? = { NSApp.keyWindow ?? NSApp.mainWindow }) {
        self.presenter = presenter ?? AppKitFilePanelPresenter()
        self.windowProvider = windowProvider
    }

    func pickCustomIcon(completion: @escaping (Data) -> Void) {
        presenter.presentOpenPanel(OpenPanelRequest(kind: .image), from: windowProvider()) { url in
            guard let url, let image = NSImage(contentsOf: url),
                  let png = Self.pngData(from: image, maxSide: 512) else { return }
            completion(png)
        }
    }

    func pickApplication(completion: @escaping (PickedApplication) -> Void) {
        presenter.presentOpenPanel(OpenPanelRequest(kind: .application), from: windowProvider()) { url in
            guard let url else { return }
            let bundle = Bundle(url: url)
            let name = bundle?.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String
                ?? bundle?.object(forInfoDictionaryKey: "CFBundleName") as? String
                ?? url.deletingPathExtension().lastPathComponent
            completion(PickedApplication(name: name, bundleIdentifier: bundle?.bundleIdentifier ?? ""))
        }
    }

    /// Scales the image down (never up) to fit `maxSide` and encodes it as PNG.
    private static func pngData(from image: NSImage, maxSide: CGFloat) -> Data? {
        let source = image.size
        guard source.width > 0, source.height > 0 else { return nil }
        let scale = min(1, maxSide / max(source.width, source.height))
        let width = max(1, Int((source.width * scale).rounded()))
        let height = max(1, Int((source.height * scale).rounded()))
        guard let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height,
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
            colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
        ) else { return nil }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        NSGraphicsContext.current?.imageInterpolation = .high
        image.draw(in: NSRect(x: 0, y: 0, width: width, height: height))
        NSGraphicsContext.restoreGraphicsState()
        return rep.representation(using: .png, properties: [:])
    }
}
