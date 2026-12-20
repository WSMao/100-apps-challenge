import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform;
import 'package:material_ui/material_ui.dart';

import '../application/invox_app_controller.dart';
import '../domain/models.dart';
import '../domain/recognition/recognition.dart';
import '../services/lan_sync_service.dart';
import '../services/native_scanner_bridge.dart';
import 'desktop/desktop_workbench_screen.dart';
import 'screens/history_tab_screen.dart';
import 'screens/login_screen.dart';
import 'screens/settings_tab_screen.dart';
import 'screens/work_tab_screen.dart';
import 'theme/invox_theme.dart';

class InvoxApp extends StatelessWidget {
  const InvoxApp({
    super.key,
    required this.controller,
    this.scannerBridge,
    this.recognitionPipeline = const RecognitionPipeline(),
    this.forceDesktop,
    this.lanPairingServer,
    this.autoStartLanServer = true,
  });

  final InvoxAppController controller;
  final NativeScannerBridge? scannerBridge;
  final RecognitionPipeline recognitionPipeline;
  final bool? forceDesktop;
  final LanPairingServer? lanPairingServer;
  final bool autoStartLanServer;

  bool get _isDesktopPlatform {
    if (forceDesktop != null) return forceDesktop!;
    return defaultTargetPlatform == TargetPlatform.macOS ||
        defaultTargetPlatform == TargetPlatform.windows ||
        defaultTargetPlatform == TargetPlatform.linux;
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Invox',
      debugShowCheckedModeBanner: false,
      theme: InvoxTheme.light(),
      home: AnimatedBuilder(
        animation: controller,
        builder: (context, _) {
          if (!controller.isSignedIn) {
            return LoginScreen(controller: controller);
          }
          if (_isDesktopPlatform) {
            return DesktopWorkbenchScreen(
              controller: controller,
              lanPairingServer: lanPairingServer,
              autoStartLanServer: autoStartLanServer,
            );
          }
          return _MainShell(
            controller: controller,
            scannerBridge: scannerBridge,
            recognitionPipeline: recognitionPipeline,
          );
        },
      ),
    );
  }
}

class _MainShell extends StatelessWidget {
  const _MainShell({
    required this.controller,
    this.scannerBridge,
    required this.recognitionPipeline,
  });

  final InvoxAppController controller;
  final NativeScannerBridge? scannerBridge;
  final RecognitionPipeline recognitionPipeline;

  @override
  Widget build(BuildContext context) {
    final tab = controller.activeTab;
    return Scaffold(
      resizeToAvoidBottomInset: false,
      backgroundColor: InvoxTheme.background,
      body: SafeArea(
        bottom: false,
        child: switch (tab) {
          MobileTab.work => WorkTabScreen(
            controller: controller,
            scannerBridge: scannerBridge,
            recognitionPipeline: recognitionPipeline,
          ),
          MobileTab.history => HistoryTabScreen(controller: controller),
          MobileTab.settings => SettingsTabScreen(controller: controller),
        },
      ),
      bottomNavigationBar: Container(
        decoration: const BoxDecoration(
          border: Border(top: BorderSide(color: InvoxTheme.border)),
        ),
        child: NavigationBar(
          height: 60,
          selectedIndex: tab.index,
          onDestinationSelected: (i) =>
              controller.selectTab(MobileTab.values[i]),
          destinations: const [
            NavigationDestination(
              icon: Icon(Icons.qr_code_scanner_outlined),
              selectedIcon: Icon(Icons.qr_code_scanner),
              label: '作業',
            ),
            NavigationDestination(
              icon: Icon(Icons.history_outlined),
              selectedIcon: Icon(Icons.history),
              label: '歷史批次',
            ),
            NavigationDestination(
              icon: Icon(Icons.settings_outlined),
              selectedIcon: Icon(Icons.settings),
              label: '設定',
            ),
          ],
        ),
      ),
    );
  }
}
