import AVFoundation
import CoreImage
import Flutter
import UIKit
import VisionKit

/// Thin iOS Platform Channel + PlatformView bridge backed by `AVCaptureSession`
/// and Apple `Vision` (ADR-0005).
final class CameraScannerBridge: NSObject, @unchecked Sendable {
  static let methodChannelName = "com.invox.scanner/methods"
  static let eventChannelName = "com.invox.scanner/frames"
  static let previewViewType = "com.invox.scanner/preview"
  static let liveTextViewType = "com.invox.livetext/view"
  static let liveTextChannelName = "com.invox.livetext/methods"

  private let captureSession = AVCaptureSession()
  private let sessionQueue = DispatchQueue(label: "com.invox.scanner.session")
  private let visionQueue = DispatchQueue(label: "com.invox.scanner.vision", qos: .userInitiated)
  private let stateLock = NSLock()

  private lazy var analyzer = VisionInvoiceAnalyzer()
  private lazy var corrector = DocumentPerspectiveCorrector()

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

    let liveTextFactory = LiveTextImageViewFactory(messenger: registrar.messenger())
    registrar.register(liveTextFactory, withId: liveTextViewType)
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
    case "scanPairingQr":
      Task { @MainActor [weak self] in
        self?.presentPairingQrScanner(result: result)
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

  nonisolated private func stopLiveSessionIfRunning() {
    let live = captureSession
    sessionQueue.async {
      if live.isRunning { live.stopRunning() }
    }
  }

  @MainActor
  private func presentPairingQrScanner(result: @escaping FlutterResult) {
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
    guard presenter.presentedViewController == nil else {
      result(
        FlutterError(
          code: "NO_PRESENTER",
          message: "Another view controller is already presented.",
          details: nil
        )
      )
      return
    }
    let present: @MainActor () -> Void = { [weak self] in
      // Release the live-preview session off the main actor before opening a second camera.
      self?.stopLiveSessionIfRunning()
      let scannerVC = _PairingQrScannerViewController { qrPayload in
        result(qrPayload)
      }
      scannerVC.modalPresentationStyle = .fullScreen
      presenter.present(scannerVC, animated: true)
    }
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      present()
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .video) { granted in
        DispatchQueue.main.async {
          if granted {
            MainActor.assumeIsolated { present() }
          } else {
            result(FlutterError(code: "CAMERA_PERMISSION_DENIED",
                                message: "Camera permission denied.", details: nil))
          }
        }
      }
    default:
      result(FlutterError(code: "CAMERA_PERMISSION_DENIED",
                          message: "Camera permission denied or restricted.", details: nil))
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
    guard let presenter = Self.topViewController(), presenter.presentedViewController == nil else {
      result(
        FlutterError(
          code: "NO_PRESENTER",
          message: "Unable to find an available view controller to present from.",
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
    nonisolated(unsafe) let scan = scan
    Task { @MainActor [weak self] in
      controller.dismiss(animated: true)
      guard let self = self else { return }
      let callback = self.pendingScanResult
      let isMulti = self.pendingScanMulti
      self.pendingScanResult = nil
      self.pendingScanMulti = false
      self.processScannedDocument(
        scan,
        pageCount: pageCount,
        isMulti: isMulti,
        callback: callback
      )
    }
  }

  nonisolated private func processScannedDocument(
    _ scan: VNDocumentCameraScan,
    pageCount: Int,
    isMulti: Bool,
    callback: FlutterResult?
  ) {
    nonisolated(unsafe) let scan = scan
    visionQueue.async { [weak self] in
      guard let self = self else {
        DispatchQueue.main.async { callback?(nil) }
        return
      }
      if isMulti {
        var payloads: [[String: Any]] = []
        payloads.reserveCapacity(pageCount)
        for index in 0..<pageCount {
          autoreleasepool {
            let image = scan.imageOfPage(at: index)
            guard let normalized = self.corrector.normalizeAndCompress(uiImage: image) else {
              return
            }
            let frameResult = self.analyzer.analyze(cgImage: normalized.cgImage)
            var payload = frameResult.toEventPayload()
            payload["jpegBytes"] = FlutterStandardTypedData(bytes: normalized.jpegData)
            payload["imageWidth"] = normalized.width
            payload["imageHeight"] = normalized.height
            payloads.append(payload)
          }
        }
        DispatchQueue.main.async {
          callback?(payloads)
        }
      } else {
        let lastImage = scan.imageOfPage(at: pageCount - 1)
        guard let normalized = self.corrector.normalizeAndCompress(uiImage: lastImage) else {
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

/// PlatformView factory rendering a zoomable/pannable native `UIImageView` with
/// Apple VisionKit `ImageAnalysisInteraction` (Live Text) directly on the raw
/// invoice image.
final class LiveTextImageViewFactory: NSObject, FlutterPlatformViewFactory {
  private let messenger: FlutterBinaryMessenger

  init(messenger: FlutterBinaryMessenger) {
    self.messenger = messenger
    super.init()
  }

  func createArgsCodec() -> (FlutterMessageCodec & NSObjectProtocol) {
    FlutterStandardMessageCodec.sharedInstance()
  }

  func create(
    withFrame frame: CGRect,
    viewIdentifier viewId: Int64,
    arguments args: Any?
  ) -> FlutterPlatformView {
    LiveTextImagePlatformView(
      frame: frame,
      viewId: viewId,
      arguments: args,
      messenger: messenger
    )
  }
}

final class LiveTextImagePlatformView: NSObject, FlutterPlatformView {
  private let containerView: _LiveTextScrollContainerView
  private let channel: FlutterMethodChannel

  init(
    frame: CGRect,
    viewId: Int64,
    arguments args: Any?,
    messenger: FlutterBinaryMessenger
  ) {
    let methodChannel = FlutterMethodChannel(
      name: "\(CameraScannerBridge.liveTextChannelName)/\(viewId)",
      binaryMessenger: messenger
    )
    self.channel = methodChannel
    self.containerView = MainActor.assumeIsolated {
      _LiveTextScrollContainerView(
        frame: frame,
        initialArgs: args as? [String: Any],
        channel: methodChannel
      )
    }
    super.init()

    methodChannel.setMethodCallHandler { [weak self] call, result in
      guard let self = self else {
        result(nil)
        return
      }
      Task { @MainActor in
        self.containerView.handleMethodCall(call, result: result)
      }
    }
  }

  func view() -> UIView {
    containerView
  }

  deinit {
    channel.setMethodCallHandler(nil)
  }
}

@MainActor
private final class _LiveTextImageView: UIImageView {
  override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
    false
  }

  override func buildMenu(with builder: UIMenuBuilder) {
    super.buildMenu(with: builder)
    builder.remove(menu: .standardEdit)
    builder.remove(menu: .lookup)
    builder.remove(menu: .share)
    builder.remove(menu: .replace)
    builder.remove(menu: .format)
    builder.remove(menu: .spelling)
    builder.remove(menu: .speech)
    builder.remove(menu: .substitutions)
    builder.remove(menu: .transformations)
  }
}

@MainActor
private final class _LiveTextScrollView: UIScrollView {
  /// Prevent UIKit / VisionKit from auto-scrolling the photo when long-pressing
  /// text or adjusting selection handles inside a contentInset-padded scroll view.
  override func scrollRectToVisible(_ rect: CGRect, animated: Bool) {
    // Intentionally no-op so the photo never jumps unexpectedly on text selection.
  }
}

@MainActor
private final class _LiveTextScrollContainerView: UIView, UIScrollViewDelegate, UIGestureRecognizerDelegate {
  private let scrollView = _LiveTextScrollView()
  private let imageView = _LiveTextImageView()
  private let channel: FlutterMethodChannel

  private var baseImage: UIImage?
  private var rotationSteps: Int = 0
  private var analysisTask: Task<Void, Never>?
  private var lastSelectionChangeTime: CFTimeInterval = 0
  private var lastLayoutSize: CGSize = .zero
  private var hasPerformedInitialLayout = false

  // Stored as AnyObject to stay iOS 15-safe at compile time while using iOS 16+ VisionKit.
  private var liveTextInteractionObj: AnyObject?

  init(frame: CGRect, initialArgs: [String: Any]?, channel: FlutterMethodChannel) {
    self.channel = channel
    super.init(frame: frame)

    // Clip zoomed/panned content strictly to the dedicated photo stage bounds.
    clipsToBounds = true
    isOpaque = false
    backgroundColor = .clear

    scrollView.delegate = self
    scrollView.clipsToBounds = true
    scrollView.contentInsetAdjustmentBehavior = .never
    scrollView.minimumZoomScale = 1.0
    scrollView.maximumZoomScale = 4.0
    scrollView.bouncesZoom = true
    scrollView.alwaysBounceHorizontal = true
    scrollView.alwaysBounceVertical = true
    scrollView.showsHorizontalScrollIndicator = false
    scrollView.showsVerticalScrollIndicator = false
    scrollView.isOpaque = false
    scrollView.backgroundColor = .clear
    addSubview(scrollView)

    imageView.contentMode = .scaleAspectFit
    imageView.isUserInteractionEnabled = true
    imageView.isOpaque = false
    imageView.backgroundColor = .clear
    scrollView.addSubview(imageView)

    if #available(iOS 16.0, *) {
      let interaction = ImageAnalysisInteraction()
      interaction.preferredInteractionTypes = [.textSelection]
      interaction.allowLongPressForDataDetectorsInTextMode = false
      interaction.isSupplementaryInterfaceHidden = true
      interaction.delegate = self
      imageView.addInteraction(interaction)
      self.liveTextInteractionObj = interaction
    }

    let tapRecognizer = UITapGestureRecognizer(
      target: self,
      action: #selector(handleImageTap(_:))
    )
    tapRecognizer.cancelsTouchesInView = false
    tapRecognizer.delegate = self
    imageView.addGestureRecognizer(tapRecognizer)

    if let args = initialArgs {
      applyImageArgs(args)
    }
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  deinit {
    analysisTask?.cancel()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    guard bounds.width > 0, bounds.height > 0 else { return }

    let sizeChanged = bounds.size != lastLayoutSize
    let isFirstLayout = !hasPerformedInitialLayout
    let savedOffset = scrollView.contentOffset

    scrollView.frame = bounds

    // Generous contentInset enables smooth 1-finger panning even at 1.0x zoom!
    let padX = bounds.width * 0.55
    let padY = bounds.height * 0.55
    let desiredInset = UIEdgeInsets(top: padY, left: padX, bottom: padY, right: padX)
    if scrollView.contentInset != desiredInset {
      scrollView.contentInset = desiredInset
    }

    if sizeChanged || isFirstLayout {
      lastLayoutSize = bounds.size
      let previousZoom = scrollView.zoomScale
      if previousZoom != 1.0 {
        scrollView.setZoomScale(1.0, animated: false)
      }
      imageView.frame = CGRect(origin: .zero, size: bounds.size)
      scrollView.contentSize = bounds.size
      if previousZoom != 1.0 {
        scrollView.setZoomScale(previousZoom, animated: false)
      }
      if isFirstLayout {
        hasPerformedInitialLayout = true
        scrollView.contentOffset = .zero
      } else {
        scrollView.contentOffset = savedOffset
      }
    }
  }

  private func dismissSystemEditMenus(in root: UIView) {
    if #available(iOS 16.0, *) {
      for interaction in root.interactions {
        if let editMenu = interaction as? UIEditMenuInteraction {
          editMenu.dismissMenu()
        }
      }
    }
    for sub in root.subviews {
      dismissSystemEditMenus(in: sub)
    }
  }

  func viewForZooming(in scrollView: UIScrollView) -> UIView? {
    imageView
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    true
  }

  @available(iOS 16.0, *)
  private func isPointInsideActiveSelection(
    _ ptInImageView: CGPoint,
    interaction: ImageAnalysisInteraction
  ) -> Bool {
    if let hitRect = findSelectedTextRect(in: imageView, pointInImageView: ptInImageView) {
      return hitRect
    }
    return interaction.hasText(at: ptInImageView)
  }

  private func findSelectedTextRect(in view: UIView, pointInImageView: CGPoint) -> Bool? {
    if let textInput = view as? UITextInput,
       let range = textInput.selectedTextRange,
       !range.isEmpty {
      let rects = textInput.selectionRects(for: range)
      if !rects.isEmpty {
        let ptInView = imageView.convert(pointInImageView, to: view)
        for selRect in rects {
          if selRect.rect.insetBy(dx: -16, dy: -16).contains(ptInView) {
            return true
          }
        }
        return false
      }
    }
    for sub in view.subviews {
      if let found = findSelectedTextRect(in: sub, pointInImageView: pointInImageView) {
        return found
      }
    }
    return nil
  }

  @objc private func handleImageTap(_ recognizer: UITapGestureRecognizer) {
    guard recognizer.state == .ended else { return }
    dismissSystemEditMenus(in: self)
    if #available(iOS 17.0, *),
       let interaction = liveTextInteractionObj as? ImageAnalysisInteraction,
       interaction.hasActiveTextSelection {
      let pt = recognizer.location(in: imageView)
      let text = interaction.selectedText.trimmingCharacters(in: .whitespacesAndNewlines)
      let elapsed = CACurrentMediaTime() - lastSelectionChangeTime

      if isPointInsideActiveSelection(pt, interaction: interaction) {
        // Deliberate tap ON the selected text range -> open our centered assign menu.
        if !text.isEmpty && elapsed >= 0.35 {
          channel.invokeMethod("onSelectedTextTapped", arguments: ["selectedText": text])
        }
      } else {
        // Tap OUTSIDE the selected text range -> cancel selection cleanly.
        interaction.resetTextSelection()
      }
      return
    }
    channel.invokeMethod("onImageTapped", arguments: nil)
  }

  func handleMethodCall(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    switch call.method {
    case "setImage":
      if let args = call.arguments as? [String: Any] {
        applyImageArgs(args)
      }
      result(nil)
    case "resetFit":
      scrollView.setZoomScale(1.0, animated: true)
      scrollView.setContentOffset(.zero, animated: true)
      if rotationSteps != 0 {
        rotationSteps = 0
        updateDisplayedImageAndAnalyze()
      }
      result(nil)
    case "rotate90":
      rotationSteps = (rotationSteps + 1) % 4
      scrollView.setZoomScale(1.0, animated: false)
      scrollView.setContentOffset(.zero, animated: false)
      updateDisplayedImageAndAnalyze()
      result(nil)
    case "clearSelection":
      if #available(iOS 16.0, *),
         let interaction = liveTextInteractionObj as? ImageAnalysisInteraction {
        interaction.resetTextSelection()
      }
      result(nil)
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  private func applyImageArgs(_ args: [String: Any]) {
    var loaded: UIImage?
    if let typed = args["bytes"] as? FlutterStandardTypedData {
      loaded = UIImage(data: typed.data)
    } else if let path = args["path"] as? String, !path.isEmpty {
      loaded = UIImage(contentsOfFile: path)
    }
    baseImage = loaded
    rotationSteps = 0
    scrollView.setZoomScale(1.0, animated: false)
    scrollView.setContentOffset(.zero, animated: false)
    updateDisplayedImageAndAnalyze()
  }

  private func updateDisplayedImageAndAnalyze() {
    analysisTask?.cancel()
    guard let src = baseImage else {
      imageView.image = nil
      if #available(iOS 16.0, *),
         let interaction = liveTextInteractionObj as? ImageAnalysisInteraction {
        interaction.analysis = nil
      }
      return
    }

    let rendered = rotatedImage(src, quarterTurns: rotationSteps)
    imageView.image = rendered
    imageView.frame = CGRect(origin: .zero, size: scrollView.bounds.size)
    scrollView.contentSize = scrollView.bounds.size

    if #available(iOS 16.0, *),
       ImageAnalyzer.isSupported,
       let interaction = liveTextInteractionObj as? ImageAnalysisInteraction {
      interaction.analysis = nil
      analysisTask = Task { @MainActor [weak self] in
        do {
          let analyzer = ImageAnalyzer()
          let config = ImageAnalyzer.Configuration([.text])
          let analysis = try await analyzer.analyze(rendered, configuration: config)
          try Task.checkCancellation()
          guard self != nil else { return }
          interaction.analysis = analysis
          interaction.preferredInteractionTypes = [.textSelection]
        } catch {
          // Ignore cancellation or unsupported image errors gracefully.
        }
      }
    }
  }

  private func rotatedImage(_ image: UIImage, quarterTurns: Int) -> UIImage {
    let turns = ((quarterTurns % 4) + 4) % 4
    if turns == 0 { return image }
    let angle = CGFloat(turns) * (.pi / 2)
    let newSize = (turns % 2 == 1)
      ? CGSize(width: image.size.height, height: image.size.width)
      : image.size
    let renderer = UIGraphicsImageRenderer(size: newSize)
    return renderer.image { ctx in
      ctx.cgContext.translateBy(x: newSize.width / 2, y: newSize.height / 2)
      ctx.cgContext.rotate(by: angle)
      image.draw(
        in: CGRect(
          x: -image.size.width / 2,
          y: -image.size.height / 2,
          width: image.size.width,
          height: image.size.height
        )
      )
    }
  }
}

@available(iOS 16.0, *)
extension _LiveTextScrollContainerView: ImageAnalysisInteractionDelegate {
  func textSelectionDidChange(_ interaction: ImageAnalysisInteraction) {
    lastSelectionChangeTime = CACurrentMediaTime()
    // Suppress Apple's default system callout menu (Copy / Learn... / Look Up)
    // immediately and on the next runloop tick after VisionKit presents it.
    dismissSystemEditMenus(in: self)
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      self.dismissSystemEditMenus(in: self)
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { [weak self] in
      guard let self = self else { return }
      self.dismissSystemEditMenus(in: self)
    }

    let selected: String
    if #available(iOS 17.0, *) {
      selected = interaction.selectedText
    } else {
      selected = ""
    }
    channel.invokeMethod(
      "onSelectionChanged",
      arguments: [
        "selectedText": selected,
        "hasSelection": interaction.hasActiveTextSelection,
      ]
    )
  }
}

@MainActor
private final class _PairingQrScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
  private let onFinished: (String?) -> Void
  private let captureSession = AVCaptureSession()
  private let sessionQueue = DispatchQueue(label: "com.invox.pairing.qr.session")
  private var previewLayer: AVCaptureVideoPreviewLayer?
  private var hasFinished = false
  private var hasStartedCamera = false
  private var hintLabel: UILabel?
  private var lastHintUpdate: CFTimeInterval = 0

  init(onFinished: @escaping (String?) -> Void) {
    self.onFinished = onFinished
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black

    let preview = AVCaptureVideoPreviewLayer(session: captureSession)
    preview.videoGravity = .resizeAspectFill
    preview.frame = view.bounds
    view.layer.addSublayer(preview)
    previewLayer = preview

    buildOverlayUI()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    guard !hasStartedCamera, !hasFinished else { return }
    hasStartedCamera = true
    configureAndStartCamera()
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    if (isBeingDismissed || isMovingFromParent || presentingViewController == nil), !hasFinished {
      hasFinished = true
      Self.stopSession(captureSession, on: sessionQueue)
      onFinished(nil)
    }
  }

  deinit {
    let session = captureSession
    let callback = onFinished
    let done = hasFinished
    Self.stopSession(session, on: sessionQueue)
    if !done { DispatchQueue.main.async { callback(nil) } }
  }


  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    previewLayer?.frame = view.bounds
  }

  private func buildOverlayUI() {
    let header = UIView()
    header.translatesAutoresizingMaskIntoConstraints = false
    header.backgroundColor = UIColor.black.withAlphaComponent(0.55)
    view.addSubview(header)

    let titleLabel = UILabel()
    titleLabel.translatesAutoresizingMaskIntoConstraints = false
    titleLabel.text = "掃描電腦配對 QR Code"
    titleLabel.textColor = .white
    titleLabel.font = .systemFont(ofSize: 16, weight: .semibold)
    header.addSubview(titleLabel)

    let cancelBtn = UIButton(type: .system)
    cancelBtn.translatesAutoresizingMaskIntoConstraints = false
    cancelBtn.setTitle("取消", for: .normal)
    cancelBtn.setTitleColor(.white, for: .normal)
    cancelBtn.titleLabel?.font = .systemFont(ofSize: 15, weight: .medium)
    cancelBtn.addTarget(self, action: #selector(handleCancel), for: .touchUpInside)
    header.addSubview(cancelBtn)

    let reticle = UIView()
    reticle.translatesAutoresizingMaskIntoConstraints = false
    reticle.backgroundColor = .clear
    reticle.layer.borderColor = UIColor(red: 0.06, green: 0.72, blue: 0.51, alpha: 0.95).cgColor
    reticle.layer.borderWidth = 2.5
    reticle.layer.cornerRadius = 16
    view.addSubview(reticle)

    let hintLabel = UILabel()
    hintLabel.translatesAutoresizingMaskIntoConstraints = false
    hintLabel.text = "請將框框對準桌機版顯示的配對 QR Code"
    hintLabel.textColor = UIColor.white.withAlphaComponent(0.9)
    hintLabel.font = .systemFont(ofSize: 13, weight: .medium)
    hintLabel.textAlignment = .center
    view.addSubview(hintLabel)
    self.hintLabel = hintLabel

    NSLayoutConstraint.activate([
      header.topAnchor.constraint(equalTo: view.topAnchor),
      header.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      header.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      header.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 52),

      titleLabel.centerXAnchor.constraint(equalTo: header.centerXAnchor),
      titleLabel.bottomAnchor.constraint(equalTo: header.bottomAnchor, constant: -14),

      cancelBtn.trailingAnchor.constraint(equalTo: header.trailingAnchor, constant: -16),
      cancelBtn.centerYAnchor.constraint(equalTo: titleLabel.centerYAnchor),

      reticle.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      reticle.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      reticle.widthAnchor.constraint(equalToConstant: 240),
      reticle.heightAnchor.constraint(equalToConstant: 240),

      hintLabel.topAnchor.constraint(equalTo: reticle.bottomAnchor, constant: 20),
      hintLabel.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
      hintLabel.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),
    ])
  }

  private func configureAndStartCamera() {
    Self.configureAndStart(
      session: captureSession,
      queue: sessionQueue,
      delegate: self,
      onFailure: { [weak self] in
        self?.finish(with: nil)
      }
    )
  }

  /// Runs entirely off the main actor; never touches `self`.
  nonisolated private static func configureAndStart(
    session: AVCaptureSession,
    queue: DispatchQueue,
    delegate: AVCaptureMetadataOutputObjectsDelegate,
    onFailure: @escaping @MainActor @Sendable () -> Void
  ) {
    nonisolated(unsafe) let session = session
    nonisolated(unsafe) let delegate = delegate
    queue.async {
      session.beginConfiguration()
      guard
        let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
        let input = try? AVCaptureDeviceInput(device: device),
        session.canAddInput(input)
      else {
        session.commitConfiguration()
        DispatchQueue.main.async { MainActor.assumeIsolated { onFailure() } }
        return
      }
      session.addInput(input)

      let metadataOutput = AVCaptureMetadataOutput()
      guard session.canAddOutput(metadataOutput) else {
        session.commitConfiguration()
        DispatchQueue.main.async { MainActor.assumeIsolated { onFailure() } }
        return
      }
      session.addOutput(metadataOutput)
      metadataOutput.setMetadataObjectsDelegate(delegate, queue: DispatchQueue.main)
      if metadataOutput.availableMetadataObjectTypes.contains(.qr) {
        metadataOutput.metadataObjectTypes = [.qr]
      } else {
        session.commitConfiguration()
        DispatchQueue.main.async { MainActor.assumeIsolated { onFailure() } }
        return
      }
      session.commitConfiguration()
      session.startRunning()
    }
  }

  nonisolated private static func stopSession(_ session: AVCaptureSession, on queue: DispatchQueue) {
    nonisolated(unsafe) let session = session
    queue.async {
      if session.isRunning { session.stopRunning() }
    }
  }

  @objc private func handleCancel() {
    finish(with: nil)
  }

  /// Returns true when `value` is an Invox pairing JSON (host/port/token).
  nonisolated private static func isValidPairingPayload(_ value: String) -> Bool {
    guard let data = value.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return false }
    guard let host = obj["host"] as? String, !host.isEmpty else { return false }
    guard let token = obj["token"] as? String, !token.isEmpty else { return false }
    guard obj["port"] is NSNumber || (obj["port"] as? String).flatMap(Int.init) != nil else {
      return false
    }
    return true
  }

  nonisolated func metadataOutput(
    _ output: AVCaptureMetadataOutput,
    didOutput metadataObjects: [AVMetadataObject],
    from connection: AVCaptureConnection
  ) {
    guard
      let readable = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
      readable.type == .qr,
      let value = readable.stringValue,
      !value.isEmpty
    else {
      return
    }
    let valid = Self.isValidPairingPayload(value)
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      if valid {
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        self.finish(with: value)
      } else {
        let now = CACurrentMediaTime()
        guard now - self.lastHintUpdate >= 1.0 else { return }
        self.lastHintUpdate = now
        self.hintLabel?.text = "這不是 Invox 配對 QR Code，請掃描桌機版顯示的配對碼"
      }
    }
  }

  private func finish(with value: String?) {
    guard !hasFinished else { return }
    hasFinished = true
    Self.stopSession(captureSession, on: sessionQueue)
    if presentingViewController != nil || isBeingPresented {
      dismiss(animated: true) { [onFinished] in
        onFinished(value)
      }
    } else {
      onFinished(value)
    }
  }
}
