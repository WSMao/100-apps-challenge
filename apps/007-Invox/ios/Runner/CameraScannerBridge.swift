import AVFoundation
import CoreImage
import Flutter
import UIKit
import VisionKit

/// Thin iOS Platform Channel + PlatformView bridge backed by `AVCaptureSession`
/// and Apple `Vision` (ADR-0005).
final class CameraScannerBridge: NSObject {
  static let methodChannelName = "com.invox.scanner/methods"
  static let eventChannelName = "com.invox.scanner/frames"
  static let previewViewType = "com.invox.scanner/preview"

  private let captureSession = AVCaptureSession()
  private let sessionQueue = DispatchQueue(label: "com.invox.scanner.session")
  private let visionQueue = DispatchQueue(label: "com.invox.scanner.vision", qos: .userInitiated)
  private let stateLock = NSLock()

  private let analyzer = VisionInvoiceAnalyzer()
  private let corrector = DocumentPerspectiveCorrector()

  private var isConfigured = false
  private var isProcessingFrame = false
  private var lastProcessedTime: CFTimeInterval = 0
  private let minFrameInterval: CFTimeInterval = 0.25

  private var eventSink: FlutterEventSink?
  private var latestPixelBuffer: CVPixelBuffer?
  private var latestCorners: VisionDocumentCorners?
  private var pendingScanResult: FlutterResult?
  private var pendingScanMulti = false

  static func register(with registry: FlutterPluginRegistry) {
    guard let registrar = registry.registrar(forPlugin: "CameraScannerBridge") else {
      return
    }
    let instance = CameraScannerBridge()

    let methodChannel = FlutterMethodChannel(
      name: methodChannelName,
      binaryMessenger: registrar.messenger()
    )
    methodChannel.setMethodCallHandler(instance.handle)

    let eventChannel = FlutterEventChannel(
      name: eventChannelName,
      binaryMessenger: registrar.messenger()
    )
    eventChannel.setStreamHandler(instance)

    let viewFactory = CameraPreviewViewFactory(captureSession: instance.captureSession)
    registrar.register(viewFactory, withId: previewViewType)
  }

  private func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    switch call.method {
    case "start":
      startSession(result: result)
    case "stop":
      stopSession(result: result)
    case "captureFlattenedJpeg":
      captureFlattenedJpeg(result: result)
    case "scanDocument":
      Task { @MainActor [weak self] in
        self?.presentDocumentCamera(result: result, multiPage: false)
      }
    case "scanDocuments":
      Task { @MainActor [weak self] in
        self?.presentDocumentCamera(result: result, multiPage: true)
      }
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  private func startSession(result: @escaping FlutterResult) {
    sessionQueue.async { [weak self] in
      guard let self = self else {
        DispatchQueue.main.async { result(nil) }
        return
      }
      if !self.isConfigured {
        self.configureCaptureSession()
      }
      if !self.captureSession.isRunning {
        self.captureSession.startRunning()
      }
      DispatchQueue.main.async { result(nil) }
    }
  }

  private func stopSession(result: @escaping FlutterResult) {
    sessionQueue.async { [weak self] in
      guard let self = self else {
        DispatchQueue.main.async { result(nil) }
        return
      }
      if self.captureSession.isRunning {
        self.captureSession.stopRunning()
      }
      self.stateLock.lock()
      self.latestPixelBuffer = nil
      self.latestCorners = nil
      self.stateLock.unlock()
      DispatchQueue.main.async { result(nil) }
    }
  }

  private func captureFlattenedJpeg(result: @escaping FlutterResult) {
    visionQueue.async { [weak self] in
      guard let self = self else {
        DispatchQueue.main.async { result(nil) }
        return
      }
      self.stateLock.lock()
      let buffer = self.latestPixelBuffer
      let corners = self.latestCorners
      self.stateLock.unlock()

      guard let pixelBuffer = buffer else {
        DispatchQueue.main.async { result(nil) }
        return
      }

      let ciImage = CIImage(cvPixelBuffer: pixelBuffer).oriented(.right)
      let jpegData = self.corrector.correctAndCompress(
        image: ciImage,
        corners: corners
      )
      DispatchQueue.main.async {
        if let data = jpegData {
          result(FlutterStandardTypedData(bytes: data))
        } else {
          result(nil)
        }
      }
    }
  }

  private func configureCaptureSession() {
    captureSession.beginConfiguration()
    captureSession.sessionPreset = .photo

    defer {
      captureSession.commitConfiguration()
      isConfigured = true
    }

    guard let device = AVCaptureDevice.default(
      .builtInWideAngleCamera,
      for: .video,
      position: .back
    ),
    let input = try? AVCaptureDeviceInput(device: device),
    captureSession.canAddInput(input) else {
      return
    }
    captureSession.addInput(input)

    let videoOutput = AVCaptureVideoDataOutput()
    videoOutput.alwaysDiscardsLateVideoFrames = true
    videoOutput.videoSettings = [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
    ]
    videoOutput.setSampleBufferDelegate(self, queue: visionQueue)

    if captureSession.canAddOutput(videoOutput) {
      captureSession.addOutput(videoOutput)
    }
  }

  @MainActor
  private func presentDocumentCamera(result: @escaping FlutterResult, multiPage: Bool) {
    guard VNDocumentCameraViewController.isSupported else {
      result(
        FlutterError(
          code: "UNSUPPORTED",
          message: "Document scanner is not supported on this device.",
          details: nil
        )
      )
      return
    }
    guard let presenter = Self.topViewController() else {
      result(
        FlutterError(
          code: "NO_PRESENTER",
          message: "Unable to find active root view controller.",
          details: nil
        )
      )
      return
    }
    if let existing = pendingScanResult {
      existing(nil)
      pendingScanResult = nil
    }
    pendingScanResult = result
    pendingScanMulti = multiPage
    let scanner = VNDocumentCameraViewController()
    scanner.delegate = self
    presenter.present(scanner, animated: true)
  }

  @MainActor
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

extension CameraScannerBridge: VNDocumentCameraViewControllerDelegate {
  func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
    Task { @MainActor [weak self] in
      controller.dismiss(animated: true)
      self?.pendingScanResult?(nil)
      self?.pendingScanResult = nil
    }
  }

  func documentCameraViewController(
    _ controller: VNDocumentCameraViewController,
    didFailWithError error: Error
  ) {
    Task { @MainActor [weak self] in
      controller.dismiss(animated: true)
      self?.pendingScanResult?(
        FlutterError(
          code: "SCAN_FAILED",
          message: error.localizedDescription,
          details: nil
        )
      )
      self?.pendingScanResult = nil
    }
  }

  func documentCameraViewController(
    _ controller: VNDocumentCameraViewController,
    didFinishWith scan: VNDocumentCameraScan
  ) {
    guard scan.pageCount > 0 else {
      Task { @MainActor [weak self] in
        controller.dismiss(animated: true)
        self?.pendingScanResult?(nil)
        self?.pendingScanResult = nil
      }
      return
    }

    let pageCount = scan.pageCount
    let images: [UIImage] = (0..<pageCount).map { scan.imageOfPage(at: $0) }
    Task { @MainActor [weak self] in
      controller.dismiss(animated: true)
      guard let self = self else { return }
      let callback = self.pendingScanResult
      let isMulti = self.pendingScanMulti
      self.pendingScanResult = nil
      self.pendingScanMulti = false

      self.visionQueue.async {
        if isMulti {
          var payloads: [[String: Any]] = []
          payloads.reserveCapacity(images.count)
          for image in images {
            guard let normalized = self.corrector.normalizeAndCompress(uiImage: image) else {
              continue
            }
            let frameResult = self.analyzer.analyze(cgImage: normalized.cgImage)
            var payload = frameResult.toEventPayload()
            payload["jpegBytes"] = FlutterStandardTypedData(bytes: normalized.jpegData)
            payload["imageWidth"] = normalized.width
            payload["imageHeight"] = normalized.height
            payloads.append(payload)
          }
          DispatchQueue.main.async {
            callback?(payloads)
          }
        } else {
          guard let lastImage = images.last,
                let normalized = self.corrector.normalizeAndCompress(uiImage: lastImage) else {
            DispatchQueue.main.async { callback?(nil) }
            return
          }
          let frameResult = self.analyzer.analyze(cgImage: normalized.cgImage)
          var payload = frameResult.toEventPayload()
          payload["jpegBytes"] = FlutterStandardTypedData(bytes: normalized.jpegData)
          payload["imageWidth"] = normalized.width
          payload["imageHeight"] = normalized.height
          DispatchQueue.main.async {
            callback?(payload)
          }
        }
      }
    }
  }
}

extension CameraScannerBridge: FlutterStreamHandler {
  func onListen(
    withArguments arguments: Any?,
    eventSink events: @escaping FlutterEventSink
  ) -> FlutterError? {
    stateLock.lock()
    eventSink = events
    stateLock.unlock()
    return nil
  }

  func onCancel(withArguments arguments: Any?) -> FlutterError? {
    stateLock.lock()
    eventSink = nil
    stateLock.unlock()
    return nil
  }
}

extension CameraScannerBridge: AVCaptureVideoDataOutputSampleBufferDelegate {
  func captureOutput(
    _ output: AVCaptureOutput,
    didOutput sampleBuffer: CMSampleBuffer,
    from connection: AVCaptureConnection
  ) {
    guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else {
      return
    }

    // Always keep the most recent camera frame available for instant JPEG capture.
    stateLock.lock()
    latestPixelBuffer = pixelBuffer
    stateLock.unlock()

    let now = CACurrentMediaTime()
    guard !isProcessingFrame, now - lastProcessedTime >= minFrameInterval else {
      return
    }

    isProcessingFrame = true
    lastProcessedTime = now
    defer { isProcessingFrame = false }

    let frameResult = analyzer.analyze(pixelBuffer: pixelBuffer, orientation: .right)

    stateLock.lock()
    latestCorners = frameResult.documentCorners
    let sink = eventSink
    stateLock.unlock()

    guard let activeSink = sink else { return }
    let payload = frameResult.toEventPayload()
    DispatchQueue.main.async {
      activeSink(payload)
    }
  }
}

/// PlatformView factory rendering `AVCaptureVideoPreviewLayer` behind Flutter AR overlays.
final class CameraPreviewViewFactory: NSObject, FlutterPlatformViewFactory {
  private let captureSession: AVCaptureSession

  init(captureSession: AVCaptureSession) {
    self.captureSession = captureSession
    super.init()
  }

  func create(
    withFrame frame: CGRect,
    viewIdentifier viewId: Int64,
    arguments args: Any?
  ) -> FlutterPlatformView {
    CameraPreviewPlatformView(frame: frame, captureSession: captureSession)
  }
}

final class CameraPreviewPlatformView: NSObject, FlutterPlatformView {
  private let previewView: _CameraPreviewContainerView

  init(frame: CGRect, captureSession: AVCaptureSession) {
    self.previewView = MainActor.assumeIsolated {
      _CameraPreviewContainerView(
        frame: frame,
        captureSession: captureSession
      )
    }
    super.init()
  }

  func view() -> UIView {
    previewView
  }
}

@MainActor
private final class _CameraPreviewContainerView: UIView {
  private let previewLayer: AVCaptureVideoPreviewLayer

  init(frame: CGRect, captureSession: AVCaptureSession) {
    self.previewLayer = AVCaptureVideoPreviewLayer(session: captureSession)
    super.init(frame: frame)
    backgroundColor = .black
    previewLayer.videoGravity = .resizeAspectFill
    layer.addSublayer(previewLayer)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    previewLayer.frame = bounds
  }
}
