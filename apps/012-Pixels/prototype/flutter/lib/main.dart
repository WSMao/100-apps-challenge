// PROTOTYPE - throwaway. Question: can Flutter do hotkey -> overlay -> drag region -> result, fast and accurate?
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:hotkey_manager/hotkey_manager.dart';
import 'package:screen_capturer/screen_capturer.dart';
import 'package:screen_retriever/screen_retriever.dart';
import 'package:tray_manager/tray_manager.dart';
import 'package:window_manager/window_manager.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await windowManager.ensureInitialized();
  await hotKeyManager.unregisterAll();
  await windowManager.waitUntilReadyToShow(const WindowOptions(size: Size(900, 650)), () async {
    await windowManager.setPreventClose(true);
    await windowManager.setSkipTaskbar(true);
    await windowManager.hide();
  });
  runApp(const MaterialApp(debugShowCheckedModeBanner: false, home: Home()));
}

class Home extends StatefulWidget {
  const Home({super.key});
  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> with TrayListener, WindowListener {
  ui.Image? full;
  ui.Image? result;
  Offset? from, to;
  bool overlay = false;
  bool busy = false;
  String info = 'Press Cmd/Ctrl+Shift+2 to capture.';
  String timing = '';
  String screen = '';

  @override
  void initState() {
    super.initState();
    trayManager.addListener(this);
    windowManager.addListener(this);
    _setup();
  }

  Future<void> _setup() async {
    await trayManager.setIcon(Platform.isWindows ? 'assets/tray.ico' : 'assets/tray.png');
    await trayManager.setContextMenu(Menu(items: [
      MenuItem(key: 'capture', label: 'Capture region'),
      MenuItem(key: 'editor', label: 'Open editor'),
      MenuItem(key: 'quit', label: 'Quit'),
    ]));
    await hotKeyManager.register(
      HotKey(
        key: PhysicalKeyboardKey.digit2,
        modifiers: [Platform.isMacOS ? HotKeyModifier.meta : HotKeyModifier.control, HotKeyModifier.shift],
        scope: HotKeyScope.system,
      ),
      keyDownHandler: (_) => _capture(),
    );
  }

  @override
  void onTrayIconMouseDown() => trayManager.popUpContextMenu();

  @override
  void onTrayIconRightMouseDown() => trayManager.popUpContextMenu();

  @override
  void onTrayMenuItemClick(MenuItem menuItem) {
    if (menuItem.key == 'capture') _capture();
    if (menuItem.key == 'editor') _showEditor();
    if (menuItem.key == 'quit') exit(0);
  }

  @override
  Future<void> onWindowClose() async {
    await windowManager.hide();
    await windowManager.setSkipTaskbar(true);
  }

  Future<void> _capture() async {
    if (busy || overlay) return;
    busy = true;
    final watch = Stopwatch()..start();
    try {
      if (await windowManager.isVisible()) {
        await windowManager.hide();
        await Future<void>.delayed(const Duration(milliseconds: 200));
      }
      final path = '${Directory.systemTemp.path}${Platform.pathSeparator}pixels_proto.png';
      final file = File(path);
      if (file.existsSync()) file.deleteSync();
      // Plugin limit: captures the primary display only.
      final data = await screenCapturer.capture(mode: CaptureMode.screen, imagePath: path, copyToClipboard: false);
      final bytes = data?.imageBytes;
      if (bytes == null) throw Exception('no image (screen recording permission?)');
      final image = await decodeImageFromList(bytes);
      final captureMs = watch.elapsedMilliseconds;
      final display = await screenRetriever.getPrimaryDisplay();
      screen = 'primary size ${display.size.width.round()}x${display.size.height.round()} scale ${display.scaleFactor}';
      setState(() {
        full = image;
        from = to = null;
        overlay = true;
      });
      await windowManager.setTitleBarStyle(TitleBarStyle.hidden, windowButtonVisibility: false);
      await windowManager.setAlwaysOnTop(true);
      if (Platform.isWindows) {
        await windowManager.setFullScreen(true);
      } else {
        // macOS fullscreen would open a new Space, so cover the screen with a plain window.
        await windowManager.setBounds(Offset.zero & display.size);
      }
      await windowManager.show();
      await windowManager.focus();
      await WidgetsBinding.instance.endOfFrame;
      timing = 'capture: $captureMs ms\nhotkey -> overlay visible: ${watch.elapsedMilliseconds} ms';
    } catch (err) {
      info = 'capture failed: $err';
      await _showEditor();
    } finally {
      busy = false;
    }
  }

  Future<void> _leaveOverlay() async {
    await windowManager.hide();
    setState(() => overlay = false);
    if (Platform.isWindows) await windowManager.setFullScreen(false);
    await windowManager.setAlwaysOnTop(false);
    await windowManager.setTitleBarStyle(TitleBarStyle.normal);
    await windowManager.setSize(const Size(900, 650));
    await windowManager.center();
  }

  Future<void> _showEditor() async {
    await windowManager.setSkipTaskbar(false);
    await windowManager.show();
    await windowManager.focus();
  }

  Future<void> _finish(Size view) async {
    final image = full!;
    final selection = Rect.fromPoints(from!, to!);
    if (selection.width < 2 || selection.height < 2) return _leaveOverlay();
    final kx = image.width / view.width, ky = image.height / view.height;
    final source = Rect.fromLTRB(
      (selection.left * kx).roundToDouble(),
      (selection.top * ky).roundToDouble(),
      (selection.right * kx).roundToDouble(),
      (selection.bottom * ky).roundToDouble(),
    );
    final recorder = ui.PictureRecorder();
    Canvas(recorder).drawImageRect(image, source, Offset.zero & source.size, Paint());
    final crop = await recorder.endRecording().toImage(source.width.toInt(), source.height.toInt());
    info = '$timing\nselection: x ${source.left.toInt()}, y ${source.top.toInt()}, ${crop.width}x${crop.height} px; '
        'overlay ${view.width.round()}x${view.height.round()}\nmonitor: $screen';
    result = crop;
    await _leaveOverlay();
    await _showEditor();
  }

  @override
  Widget build(BuildContext context) {
    if (overlay && full != null) {
      return CallbackShortcuts(
        bindings: {const SingleActivator(LogicalKeyboardKey.escape): _leaveOverlay},
        child: Focus(
          autofocus: true,
          child: LayoutBuilder(
            builder: (context, box) => MouseRegion(
              cursor: SystemMouseCursors.precise,
              child: GestureDetector(
                onPanDown: (d) => setState(() => from = to = d.localPosition),
                onPanUpdate: (d) => setState(() => to = d.localPosition),
                onPanEnd: (_) => _finish(box.biggest),
                child: CustomPaint(size: box.biggest, painter: OverlayPainter(full!, from, to)),
              ),
            ),
          ),
        ),
      );
    }
    final image = result;
    return Scaffold(
      body: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SelectableText(info),
          if (image != null) Expanded(child: RawImage(image: image, fit: BoxFit.scaleDown, alignment: Alignment.topLeft)),
        ]),
      ),
    );
  }
}

class OverlayPainter extends CustomPainter {
  OverlayPainter(this.image, this.from, this.to);
  final ui.Image image;
  final Offset? from, to;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawImageRect(image, Offset.zero & Size(image.width.toDouble(), image.height.toDouble()), Offset.zero & size, Paint());
    if (from == null || to == null) return;
    final selection = Rect.fromPoints(from!, to!);
    canvas.drawPath(
      Path.combine(PathOperation.difference, Path()..addRect(Offset.zero & size), Path()..addRect(selection)),
      Paint()..color = const Color(0x66000000),
    );
    canvas.drawRect(selection, Paint()..color = Colors.white..style = PaintingStyle.stroke);
  }

  @override
  bool shouldRepaint(OverlayPainter old) => true;
}
