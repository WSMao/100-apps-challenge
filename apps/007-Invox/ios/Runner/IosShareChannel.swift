import Flutter
import UIKit

/// Native iOS `invox/share` channel presenting system Share Sheet or Files exporter.
@MainActor
final class IosShareChannel: NSObject {
  nonisolated static let channelName = "invox/share"

  nonisolated static func register(with registry: FlutterPluginRegistry) {
    guard let registrar = registry.registrar(forPlugin: "IosShareChannel") else {
      return
    }
    let channel = FlutterMethodChannel(
      name: channelName,
      binaryMessenger: registrar.messenger()
    )
    channel.setMethodCallHandler { call, result in
      Task { @MainActor in
        let instance = IosShareChannel()
        instance.handle(call, result: result)
      }
    }
  }

  private func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    guard call.method == "sharePdf",
      let args = call.arguments as? [String: Any],
      let filePath = (args["path"] as? String) ?? (args["filePath"] as? String)
    else {
      result(FlutterMethodNotImplemented)
      return
    }

    let fileUrl = URL(fileURLWithPath: filePath)
    let destination = args["destination"] as? String ?? "shareSheet"
    guard let presenter = Self.topViewController() else {
      result(
        FlutterError(
          code: "NO_PRESENTER",
          message: "Unable to find active root view controller for sharing.",
          details: nil
        )
      )
      return
    }

    if destination == "files" {
      let picker = UIDocumentPickerViewController(forExporting: [fileUrl], asCopy: true)
      presenter.present(picker, animated: true) {
        result(nil)
      }
    } else {
      let activity = UIActivityViewController(
        activityItems: [fileUrl],
        applicationActivities: nil
      )
      if let subject = args["subject"] as? String {
        activity.setValue(subject, forKey: "subject")
      }
      if let popover = activity.popoverPresentationController {
        popover.sourceView = presenter.view
        popover.sourceRect = CGRect(
          x: presenter.view.bounds.midX,
          y: presenter.view.bounds.midY,
          width: 1,
          height: 1
        )
      }
      presenter.present(activity, animated: true) {
        result(nil)
      }
    }
  }

  private static func topViewController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let windows = scenes.flatMap(\.windows)
    let root = (windows.first(where: \.isKeyWindow) ?? windows.first)?.rootViewController
    var current = root
    while let presented = current?.presentedViewController {
      current = presented
    }
    return current
  }
}
