import 'dart:io';

import 'package:flutter/services.dart';

enum ShareDestination { files, shareSheet }

class SharePdfRequest {
  const SharePdfRequest({
    required this.fileName,
    required this.pdfBytes,
    required this.destination,
    this.subject,
  });

  final String fileName;
  final Uint8List pdfBytes;
  final ShareDestination destination;
  final String? subject;
}

/// External OS share/file-export boundary (e.g. iOS UIActivityViewController /
/// UIDocumentPickerViewController).
abstract interface class ShareService {
  Future<void> sharePdf(SharePdfRequest request);
}

/// Default iOS Share Sheet adapter that stages the PDF in a temporary file and
/// invokes the native `invox/share` platform channel, degrading gracefully when
/// no native channel handler is registered (e.g. local preview or widget tests).
class IosShareService implements ShareService {
  const IosShareService({
    this.channel = const MethodChannel('invox/share'),
  });

  final MethodChannel channel;

  @override
  Future<void> sharePdf(SharePdfRequest request) async {
    final safeName = request.fileName.replaceAll(RegExp(r'[/\\]'), '_');
    final tempDir = await Directory.systemTemp.createTemp('invox_share_');
    final file = File('${tempDir.path}/$safeName');
    await file.writeAsBytes(request.pdfBytes, flush: true);

    try {
      await channel.invokeMethod<void>('sharePdf', {
        'path': file.path,
        'fileName': safeName,
        'destination': request.destination.name,
        'subject': request.subject,
      });
    } on MissingPluginException {
      // Graceful fallback when native iOS share handler is not attached.
    }
  }
}
