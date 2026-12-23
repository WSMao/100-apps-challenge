import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart' show DeviceOrientation, SystemChrome;
import 'package:material_ui/material_ui.dart';

import 'application/invox_app_controller.dart';
import 'application/pending_sync_queue.dart';
import 'presentation/invox_app.dart';
import 'services/byok_ai_invoice_fixer.dart';
import 'services/desktop_ocr_service.dart';
import 'services/desktop_url_launcher.dart';
import 'services/file_batch_store.dart';
import 'services/file_pending_sync_store.dart';
import 'services/file_settings_store.dart';
import 'services/google_oauth_client.dart';
import 'services/google_sheets_client.dart';
import 'services/http_google_sheets_transport.dart';
import 'services/ios_url_launcher.dart';
import 'services/lan_sync_service.dart';
import 'services/native_scanner_bridge.dart';
import 'services/share_service.dart';

Directory _resolveStorageDirectory() {
  final homeDir = Platform.environment['HOME'];
  if (Platform.isMacOS && homeDir != null && homeDir.isNotEmpty) {
    return Directory('$homeDir/Library/Application Support/Invox');
  }
  if (Platform.isWindows) {
    final appData = Platform.environment['APPDATA'];
    if (appData != null && appData.isNotEmpty) {
      return Directory('$appData\\Invox');
    }
  }
  if (Platform.isIOS && homeDir != null && homeDir.isNotEmpty) {
    return Directory('$homeDir/Documents/invox_batches');
  }
  return Directory('${Directory.systemTemp.path}/invox_batches');
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Cap decoded bitmap cache to prevent multi-GB RAM growth when browsing
  // high-resolution scanned receipt photos across batches.
  PaintingBinding.instance.imageCache
    ..maximumSize = 30
    ..maximumSizeBytes = 48 << 20; // 48 MiB
  final isMobile = Platform.isIOS || Platform.isAndroid;
  if (isMobile) {
    await SystemChrome.setPreferredOrientations(const [
      DeviceOrientation.portraitUp,
    ]);
  }

  final storageDir = _resolveStorageDirectory();
  final isDesktop = Platform.isMacOS || Platform.isWindows || Platform.isLinux;
  final urlLauncher = isDesktop
      ? const DesktopUrlLauncher()
      : const IosUrlLauncher();

  final oauthClient = GoogleOAuthClient(
    storageDirectory: storageDir,
    desktopUrlLauncher: urlLauncher,
  );
  final sheetsService = GoogleSheetsService(
    transport: HttpGoogleSheetsTransport(),
    accessTokenProvider: oauthClient.getValidAccessToken,
  );
  final pendingSyncQueue = PendingSyncQueue(
    sheetsService: sheetsService,
    store: FileLocalPendingSyncStore(rootDirectory: storageDir),
  );

  late final InvoxAppController controller;
  final aiFixer = ByokAiInvoiceFixer(
    configProvider: () => controller.aiConfig,
    schemaProvider: () => controller.fieldSchema,
    dateFormatProvider: () => controller.dateFormat,
    ocrService: isDesktop ? const MethodChannelDesktopOcrService() : null,
  );

  controller = InvoxAppController(
    authClient: oauthClient,
    batchStore: FileLocalBatchStore(rootDirectory: storageDir),
    settingsStore: FileLocalSettingsStore(rootDirectory: storageDir),
    sheetsService: sheetsService,
    pendingSyncQueue: pendingSyncQueue,
    aiFixer: aiFixer,
    shareService: isDesktop
        ? const DesktopShareService()
        : const IosShareService(),
    urlLauncher: urlLauncher,
    lanPairingClient: LanPairingClient(
      pairingStoreFile: File('${storageDir.path}/last_pairing.json'),
    ),
  );
  await controller.initialize(loadHistory: false);
  runApp(
    InvoxApp(
      controller: controller,
      scannerBridge: isMobile ? const MethodChannelNativeScannerBridge() : null,
    ),
  );
  // History can be large: load it after the first frame.
  unawaited(controller.ensureHistoryLoaded());
}
