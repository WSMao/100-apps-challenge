import 'package:flutter/services.dart';

import '../domain/recognition/recognition_models.dart';

/// A normalized 2D point in `[0.0, 1.0]` top-left origin coordinate space.
class NormalizedPoint {
  const NormalizedPoint(this.x, this.y);

  final double x;
  final double y;

  static NormalizedPoint? fromMap(Object? raw) {
    if (raw is! Map) {
      return null;
    }
    final x = _toDouble(raw['x']);
    final y = _toDouble(raw['y']);
    if (x == null || y == null) {
      return null;
    }
    return NormalizedPoint(x.clamp(0.0, 1.0), y.clamp(0.0, 1.0));
  }

  @override
  bool operator ==(Object other) {
    return identical(this, other) ||
        (other is NormalizedPoint && other.x == x && other.y == y);
  }

  @override
  int get hashCode => Object.hash(x, y);

  @override
  String toString() => 'NormalizedPoint($x, $y)';
}

/// Normalized quadrilateral corners of a detected invoice document in top-left
/// image coordinate space `[0.0, 1.0]`.
class ScannerQuad {
  const ScannerQuad({
    required this.topLeft,
    required this.topRight,
    required this.bottomRight,
    required this.bottomLeft,
  });

  final NormalizedPoint topLeft;
  final NormalizedPoint topRight;
  final NormalizedPoint bottomRight;
  final NormalizedPoint bottomLeft;

  static ScannerQuad? fromMap(Object? raw) {
    if (raw is! Map) {
      return null;
    }
    final tl = NormalizedPoint.fromMap(raw['topLeft']);
    final tr = NormalizedPoint.fromMap(raw['topRight']);
    final br = NormalizedPoint.fromMap(raw['bottomRight']);
    final bl = NormalizedPoint.fromMap(raw['bottomLeft']);
    if (tl == null || tr == null || br == null || bl == null) {
      return null;
    }
    return ScannerQuad(
      topLeft: tl,
      topRight: tr,
      bottomRight: br,
      bottomLeft: bl,
    );
  }
}

/// Real-time recognition frame emitted by the native camera + Vision pipeline
/// (`AVCaptureSession` + `VNDetectBarcodesRequest` + `VNRecognizeTextRequest` +
/// `VNDetectDocumentSegmentationRequest`).
class ScannerFrame {
  const ScannerFrame({
    this.qrPayloads = const [],
    this.qrRawBytes = const [],
    this.ocrBlocks = const [],
    this.documentQuad,
  });

  final List<String> qrPayloads;
  final List<List<int>> qrRawBytes;
  final List<OcrTextBlock> ocrBlocks;
  final ScannerQuad? documentQuad;

  factory ScannerFrame.fromMap(Map<Object?, Object?> map) {
    final qrPayloads = <String>[];
    final rawQrPayloads = map['qrPayloads'];
    if (rawQrPayloads is List) {
      for (final item in rawQrPayloads) {
        if (item is String && item.isNotEmpty) {
          qrPayloads.add(item);
        }
      }
    }

    final qrRawBytes = <List<int>>[];
    final rawQrBytesList = map['qrRawBytes'];
    if (rawQrBytesList is List) {
      for (final entry in rawQrBytesList) {
        if (entry is Uint8List) {
          qrRawBytes.add(entry.toList(growable: false));
        } else if (entry is List) {
          final bytes = entry.whereType<int>().toList(growable: false);
          if (bytes.isNotEmpty) {
            qrRawBytes.add(bytes);
          }
        }
      }
    }

    final ocrBlocks = <OcrTextBlock>[];
    final rawOcrBlocks = map['ocrBlocks'];
    if (rawOcrBlocks is List) {
      for (final entry in rawOcrBlocks) {
        if (entry is! Map) {
          continue;
        }
        final text = entry['text'];
        final left = _toDouble(entry['left']);
        final top = _toDouble(entry['top']);
        final width = _toDouble(entry['width']);
        final height = _toDouble(entry['height']);
        if (text is! String ||
            text.isEmpty ||
            left == null ||
            top == null ||
            width == null ||
            height == null) {
          continue;
        }
        final confidence = _toDouble(entry['confidence']) ?? 1.0;
        ocrBlocks.add(
          OcrTextBlock(
            text: text,
            confidence: confidence,
            boundingBox: NormalizedBoundingBox(
              left: left.clamp(0.0, 1.0),
              top: top.clamp(0.0, 1.0),
              width: width.clamp(0.0, 1.0),
              height: height.clamp(0.0, 1.0),
            ),
          ),
        );
      }
    }

    final documentQuad = ScannerQuad.fromMap(map['documentQuad']);

    return ScannerFrame(
      qrPayloads: List.unmodifiable(qrPayloads),
      qrRawBytes: List.unmodifiable(qrRawBytes),
      ocrBlocks: List.unmodifiable(ocrBlocks),
      documentQuad: documentQuad,
    );
  }
}

/// Static perspective-corrected document capture returned by iOS
/// `VNDocumentCameraViewController` + single-pass `Vision` (ADR-0005).
class ScannedDocumentCapture {
  const ScannedDocumentCapture({
    required this.jpegBytes,
    required this.imageWidth,
    required this.imageHeight,
    required this.frame,
  });

  final Uint8List jpegBytes;
  final double imageWidth;
  final double imageHeight;
  final ScannerFrame frame;

  double get aspectRatio =>
      (imageWidth > 0 && imageHeight > 0) ? imageWidth / imageHeight : 0.68;

  factory ScannedDocumentCapture.fromMap(Map<Object?, Object?> map) {
    final rawJpeg = map['jpegBytes'];
    final jpeg = rawJpeg is Uint8List ? rawJpeg : Uint8List(0);
    return ScannedDocumentCapture(
      jpegBytes: jpeg,
      imageWidth: _toDouble(map['imageWidth']) ?? 0,
      imageHeight: _toDouble(map['imageHeight']) ?? 0,
      frame: ScannerFrame.fromMap(map),
    );
  }
}

/// External port bridging Flutter to the native iOS document scanner +
/// Apple `Vision` recognition pipeline (ADR-0005).
abstract interface class NativeScannerBridge {
  /// Whether this bridge uses the system document scanner (`scanDocument`)
  /// instead of continuous live-camera streaming.
  bool get usesDocumentScanner;

  /// Launches the native system document scanner (`VNDocumentCameraViewController`),
  /// returning the flattened JPEG and single-pass Vision QR/OCR results, or
  /// `null` if the user cancels.
  Future<ScannedDocumentCapture?> scanDocument();

  /// Launches the native system document scanner (`VNDocumentCameraViewController`)
  /// and returns ALL scanned pages from that session (empty list if cancelled).
  Future<List<ScannedDocumentCapture>> scanDocuments();

  Stream<ScannerFrame> frames();

  Future<void> start();

  Future<void> stop();

  Future<Uint8List?> captureFlattenedJpeg();
}

/// Production Platform Channel implementation backed by iOS Swift
/// `CameraScannerBridge`.
class MethodChannelNativeScannerBridge implements NativeScannerBridge {
  const MethodChannelNativeScannerBridge({
    this.methodChannel = const MethodChannel(defaultMethodChannelName),
    this.eventChannel = const EventChannel(defaultEventChannelName),
  });

  static const String defaultMethodChannelName = 'com.invox.scanner/methods';
  static const String defaultEventChannelName = 'com.invox.scanner/frames';
  static const String previewViewType = 'com.invox.scanner/preview';

  final MethodChannel methodChannel;
  final EventChannel eventChannel;

  @override
  bool get usesDocumentScanner => true;

  @override
  Future<ScannedDocumentCapture?> scanDocument() async {
    final raw = await methodChannel.invokeMethod<Object?>('scanDocument');
    if (raw is Map) {
      return ScannedDocumentCapture.fromMap(raw);
    }
    return null;
  }

  @override
  Future<List<ScannedDocumentCapture>> scanDocuments() async {
    final raw = await methodChannel.invokeMethod<Object?>('scanDocuments');
    if (raw is List) {
      return raw
          .whereType<Map<Object?, Object?>>()
          .map(ScannedDocumentCapture.fromMap)
          .toList(growable: false);
    }
    if (raw is Map) {
      return [ScannedDocumentCapture.fromMap(raw)];
    }
    return const [];
  }

  @override
  Stream<ScannerFrame> frames() {
    return eventChannel.receiveBroadcastStream().map((event) {
      if (event is Map) {
        return ScannerFrame.fromMap(event);
      }
      return const ScannerFrame();
    });
  }

  @override
  Future<void> start() async {
    await methodChannel.invokeMethod<void>('start');
  }

  @override
  Future<void> stop() async {
    await methodChannel.invokeMethod<void>('stop');
  }

  @override
  Future<Uint8List?> captureFlattenedJpeg() async {
    return methodChannel.invokeMethod<Uint8List>('captureFlattenedJpeg');
  }
}

/// Launches the native iOS 1-shot QR scanner (`scanPairingQr`) to read a
/// Desktop pairing QR code payload, returning `null` if cancelled or unsupported.
Future<String?> scanNativePairingQr({
  MethodChannel channel = const MethodChannel(
    MethodChannelNativeScannerBridge.defaultMethodChannelName,
  ),
}) async {
  // PlatformException (e.g. CAMERA_PERMISSION_DENIED) propagates to the caller.
  return channel.invokeMethod<String>('scanPairingQr');
}

double? _toDouble(Object? value) {
  if (value is num) {
    return value.toDouble();
  }
  return null;
}
