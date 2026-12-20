import 'dart:io';

import 'package:flutter/services.dart' show DeviceOrientation, SystemChrome;
import 'package:material_ui/material_ui.dart';

import 'application/invox_app_controller.dart';
import 'domain/ports.dart';
import 'presentation/invox_app.dart';
import 'services/desktop_url_launcher.dart';
import 'services/file_batch_store.dart';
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
  final isMobile = Platform.isIOS || Platform.isAndroid;
  if (isMobile) {
    await SystemChrome.setPreferredOrientations(const [
      DeviceOrientation.portraitUp,
    ]);
  }

  final storageDir = _resolveStorageDirectory();
  final isDesktop = Platform.isMacOS || Platform.isWindows || Platform.isLinux;
  final controller = InvoxAppController(
    authClient: LocalDemoGoogleAuthClient(),
    batchStore: FileLocalBatchStore(rootDirectory: storageDir),
    shareService: isDesktop
        ? const DesktopShareService()
        : const IosShareService(),
    urlLauncher: isDesktop
        ? const DesktopUrlLauncher()
        : const NoOpUrlLauncher(),
  );
  await controller.initialize();
  runApp(
    InvoxApp(
      controller: controller,
      scannerBridge: isMobile ? const MethodChannelNativeScannerBridge() : null,
    ),
  );
}
