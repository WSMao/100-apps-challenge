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

/// Desktop (macOS/Windows/Linux) PDF export adapter that writes the merged PDF
/// into the user's Downloads folder and reveals/opens it in the OS file manager.
class DesktopShareService implements ShareService {
  const DesktopShareService({
    this.downloadsDirectoryOverride,
    this.channel = const MethodChannel('invox/desktop_share'),
  });

  final Directory? downloadsDirectoryOverride;
  final MethodChannel channel;

  Directory _resolveDownloadsDirectory() {
    if (downloadsDirectoryOverride != null) {
      return downloadsDirectoryOverride!;
    }
    if (Platform.isWindows) {
      final userProfile = Platform.environment['USERPROFILE'];
      if (userProfile != null && userProfile.isNotEmpty) {
        return Directory('$userProfile\\Downloads');
      }
    } else {
      final home = Platform.environment['HOME'];
      if (home != null && home.isNotEmpty) {
        return Directory('$home/Downloads');
      }
    }
    return Directory.systemTemp;
  }

  @override
  Future<void> sharePdf(SharePdfRequest request) async {
    final safeName = request.fileName.replaceAll(RegExp(r'[/\\:*?"<>|]'), '_');
    if (Platform.isMacOS && downloadsDirectoryOverride == null) {
      try {
        await channel.invokeMethod<String?>('savePdf', {
          'fileName': safeName,
          'bytes': request.pdfBytes,
        });
        return;
      } on MissingPluginException {
        // Fall through to filesystem fallback in unit tests or headless runs.
      }
    }

    final targetDir = _resolveDownloadsDirectory();
    if (!await targetDir.exists()) {
      await targetDir.create(recursive: true);
    }
    final file = File('${targetDir.path}${Platform.pathSeparator}$safeName');
    await file.writeAsBytes(request.pdfBytes, flush: true);

    try {
      if (Platform.isMacOS) {
        await Process.run('open', ['-R', file.path]);
      } else if (Platform.isWindows) {
        await Process.run('explorer', ['/select,${file.path}']);
      } else if (Platform.isLinux) {
        await Process.run('xdg-open', [targetDir.path]);
      }
    } catch (_) {
      // File has already been written; ignore file manager launch errors.
    }
  }
}
