import 'dart:async';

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

class InvoxApp extends StatefulWidget {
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

  @override
  State<InvoxApp> createState() => _InvoxAppState();
}

class _InvoxAppState extends State<InvoxApp> {
  late bool _isSignedIn;

  bool get _isDesktopPlatform {
    if (widget.forceDesktop != null) return widget.forceDesktop!;
    return defaultTargetPlatform == TargetPlatform.macOS ||
        defaultTargetPlatform == TargetPlatform.windows ||
        defaultTargetPlatform == TargetPlatform.linux;
  }

  @override
  void initState() {
    super.initState();
    _isSignedIn = widget.controller.isSignedIn;
    widget.controller.addListener(_onAuthStateChanged);
  }

  @override
  void didUpdateWidget(covariant InvoxApp oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.removeListener(_onAuthStateChanged);
      _isSignedIn = widget.controller.isSignedIn;
      widget.controller.addListener(_onAuthStateChanged);
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onAuthStateChanged);
    super.dispose();
  }

  void _onAuthStateChanged() {
    final signedIn = widget.controller.isSignedIn;
    if (signedIn != _isSignedIn && mounted) {
      setState(() => _isSignedIn = signedIn);
    }
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Invox',
      debugShowCheckedModeBanner: false,
      theme: InvoxTheme.light(),
      home: !_isSignedIn
          ? AnimatedBuilder(
              animation: widget.controller,
              builder: (_, _) => LoginScreen(controller: widget.controller),
            )
          : _isDesktopPlatform
          ? DesktopWorkbenchScreen(
              controller: widget.controller,
              lanPairingServer: widget.lanPairingServer,
              autoStartLanServer: widget.autoStartLanServer,
            )
          : _MainShell(
              controller: widget.controller,
              scannerBridge: widget.scannerBridge,
              recognitionPipeline: widget.recognitionPipeline,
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
    return AnimatedBuilder(
      animation: controller,
      builder: (context, _) {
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
              onDestinationSelected: (i) {
                final next = MobileTab.values[i];
                if (next == MobileTab.history) {
                  unawaited(controller.ensureHistoryLoaded());
                }
                controller.selectTab(next);
              },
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
      },
    );
  }
}
