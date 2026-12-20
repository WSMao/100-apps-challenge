import 'dart:io';

import 'package:flutter/services.dart' show DeviceOrientation, SystemChrome;
import 'package:material_ui/material_ui.dart';

import 'application/invox_app_controller.dart';
import 'domain/ports.dart';
import 'presentation/invox_app.dart';
import 'services/file_batch_store.dart';
import 'services/native_scanner_bridge.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SystemChrome.setPreferredOrientations(const [
    DeviceOrientation.portraitUp,
  ]);
  final homeDir = Platform.environment['HOME'];
  final storageDir = (Platform.isIOS && homeDir != null && homeDir.isNotEmpty)
      ? Directory('$homeDir/Documents/invox_batches')
      : Directory('${Directory.systemTemp.path}/invox_batches');
  final controller = InvoxAppController(
    authClient: LocalDemoGoogleAuthClient(),
    batchStore: FileLocalBatchStore(rootDirectory: storageDir),
  );
  await controller.initialize();
  runApp(
    InvoxApp(
      controller: controller,
      scannerBridge: const MethodChannelNativeScannerBridge(),
    ),
  );
}
