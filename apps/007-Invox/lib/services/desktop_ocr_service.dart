import 'package:flutter/services.dart';

import '../domain/models.dart';

/// Abstraction for on-device desktop OCR text block extraction.
abstract class DesktopOcrService {
  Future<List<OcrOverlayBox>> recognize({
    String? imagePath,
    Uint8List? imageBytes,
    int quarterTurns = 0,
  });
}

/// Calls macOS Vision (`VNRecognizeTextRequest`) over a MethodChannel to
/// extract normalized OCR text blocks for interactive selection.
class MethodChannelDesktopOcrService implements DesktopOcrService {
  const MethodChannelDesktopOcrService({
    MethodChannel? channel,
  }) : _channel = channel ?? const MethodChannel('invox/desktop_ocr');

  final MethodChannel _channel;

  @override
  Future<List<OcrOverlayBox>> recognize({
    String? imagePath,
    Uint8List? imageBytes,
    int quarterTurns = 0,
  }) async {
    if ((imagePath == null || imagePath.isEmpty) &&
        (imageBytes == null || imageBytes.isEmpty)) {
      return const [];
    }
    try {
      final result = await _channel.invokeMethod<List<Object?>>(
        'recognizeText',
        <String, Object?>{
          if (imagePath != null && imagePath.isNotEmpty) 'imagePath': imagePath,
          if (imageBytes != null && imageBytes.isNotEmpty)
            'imageBytes': imageBytes,
          'quarterTurns': ((quarterTurns % 4) + 4) % 4,
        },
      );
      if (result == null) return const [];
      return result
          .whereType<Map<Object?, Object?>>()
          .map(OcrOverlayBox.fromJson)
          .where((b) => b.text.trim().isNotEmpty && b.width > 0 && b.height > 0)
          .toList(growable: false);
    } on MissingPluginException {
      return const [];
    } on PlatformException {
      return const [];
    }
  }
}
