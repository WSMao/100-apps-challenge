import AuthenticationServices
import Flutter
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  override func application(
    _ application: UIApplication,
    supportedInterfaceOrientationsFor window: UIWindow?
  ) -> UIInterfaceOrientationMask {
    return .portrait
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    CameraScannerBridge.register(with: engineBridge.pluginRegistry)
    IosShareChannel.register(with: engineBridge.pluginRegistry)
    IosOAuthChannel.register(with: engineBridge.pluginRegistry)
  }
}

@MainActor
final class IosOAuthChannel: NSObject, FlutterPlugin, ASWebAuthenticationPresentationContextProviding {
  nonisolated static let channelName = "com.invox.oauth/methods"

  private var activeSession: ASWebAuthenticationSession?
  private var sessionEpoch = 0

  nonisolated static func register(with registrar: FlutterPluginRegistrar) {
    let channel = FlutterMethodChannel(
      name: channelName,
      binaryMessenger: registrar.messenger()
    )
    MainActor.assumeIsolated {
      let instance = IosOAuthChannel()
      registrar.addMethodCallDelegate(instance, channel: channel)
    }
  }

  nonisolated static func register(with registry: FlutterPluginRegistry) {
    if let registrar = registry.registrar(forPlugin: "IosOAuthChannel") {
      register(with: registrar)
    }
  }

  nonisolated func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    let method = call.method
    let args = call.arguments as? [String: Any]
    DispatchQueue.main.async {
      self.handleOnMain(method: method, args: args, result: result)
    }
  }

  private func handleOnMain(
    method: String,
    args: [String: Any]?,
    result: @escaping FlutterResult
  ) {
    switch method {
    case "authenticate":
      guard
        let authUrlStr = args?["authUrl"] as? String,
        let authUrl = URL(string: authUrlStr),
        let callbackScheme = args?["callbackScheme"] as? String,
        !callbackScheme.isEmpty
      else {
        result(
          FlutterError(
            code: "INVALID_ARGS",
            message: "Missing authUrl or callbackScheme",
            details: nil
          )
        )
        return
      }

      activeSession?.cancel()
      sessionEpoch += 1
      let currentEpoch = sessionEpoch
      let session = ASWebAuthenticationSession(
        url: authUrl,
        callbackURLScheme: callbackScheme
      ) { [weak self] callbackURL, error in
        DispatchQueue.main.async {
          if self?.sessionEpoch == currentEpoch { self?.activeSession = nil }
          if let error = error as NSError? {
            if error.domain == ASWebAuthenticationSessionErrorDomain,
              error.code == ASWebAuthenticationSessionError.canceledLogin.rawValue
            {
              result(
                FlutterError(
                  code: "CANCELLED",
                  message: "User cancelled Google sign-in",
                  details: nil
                )
              )
            } else {
              result(
                FlutterError(
                  code: "OAUTH_ERROR",
                  message: error.localizedDescription,
                  details: nil
                )
              )
            }
            return
          }
          result(callbackURL?.absoluteString)
        }
      }
      session.presentationContextProvider = self
      session.prefersEphemeralWebBrowserSession = false
      activeSession = session
      if !session.start() {
        activeSession = nil
        result(
          FlutterError(
            code: "START_FAILED",
            message: "Failed to start ASWebAuthenticationSession",
            details: nil
          )
        )
      }

    case "openExternalUrl":
      guard
        let urlStr = args?["url"] as? String,
        let url = URL(string: urlStr)
      else {
        result(false)
        return
      }
      UIApplication.shared.open(url, options: [:]) { success in
        result(success)
      }

    default:
      result(FlutterMethodNotImplemented)
    }
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    if let window = scenes
      .first(where: { $0.activationState == .foregroundActive })?
      .windows
      .first(where: { $0.isKeyWindow })
    {
      return window
    }
    if let anyWindow = scenes.flatMap({ $0.windows }).first {
      return anyWindow
    }
    return ASPresentationAnchor()
  }
}
