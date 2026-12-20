import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/domain/recognition/recognition.dart';
import 'package:invox/presentation/screens/live_scanner_screen.dart';
import 'package:invox/presentation/screens/work_tab_screen.dart';
import 'package:invox/presentation/theme/invox_theme.dart';
import 'package:invox/services/native_scanner_bridge.dart';
import 'package:material_ui/material_ui.dart';

import '../fakes.dart';

class FakeNativeScannerBridge implements NativeScannerBridge {
  final StreamController<ScannerFrame> _controller =
      StreamController<ScannerFrame>.broadcast();

  int startCalls = 0;
  int stopCalls = 0;
  int captureCalls = 0;
  int scanDocumentCalls = 0;
  bool useDocScanner = false;
  ScannedDocumentCapture? nextDocumentCapture;
  Uint8List? nextCapturedJpeg = Uint8List.fromList([0xFF, 0xD8, 0x01, 0xFF, 0xD9]);

  @override
  bool get usesDocumentScanner => useDocScanner;

  @override
  Future<ScannedDocumentCapture?> scanDocument() async {
    scanDocumentCalls++;
    return nextDocumentCapture;
  }

  @override
  Future<List<ScannedDocumentCapture>> scanDocuments() async {
    scanDocumentCalls++;
    final cap = nextDocumentCapture;
    return cap == null ? const [] : [cap];
  }

  void emitFrame(ScannerFrame frame) {
    _controller.add(frame);
  }

  @override
  Stream<ScannerFrame> frames() => _controller.stream;

  @override
  Future<void> start() async {
    startCalls++;
  }

  @override
  Future<void> stop() async {
    stopCalls++;
  }

  @override
  Future<Uint8List?> captureFlattenedJpeg() async {
    captureCalls++;
    return nextCapturedJpeg;
  }

  Future<void> dispose() => _controller.close();
}

void main() {
  const validB2cLeftQr =
      'AB1234567811503184821000000000000041a0000000022555003ABCDEFGHIJKLMNOPQRSTUVWX'
      ':**********:1:1:1:美式咖啡:1:1050';

  const qrSupplementOcrBlocks = [
    OcrTextBlock(
      text: '星巴克股份有限公司',
      boundingBox: NormalizedBoundingBox(
        left: 0.15,
        top: 0.06,
        width: 0.70,
        height: 0.07,
      ),
    ),
  ];

  const triplicateOcrBlocks = [
    OcrTextBlock(
      text: '統一發票（三聯式）',
      boundingBox: NormalizedBoundingBox(
        left: 0.20,
        top: 0.05,
        width: 0.60,
        height: 0.06,
      ),
    ),
    OcrTextBlock(
      text: 'CD-77310924',
      boundingBox: NormalizedBoundingBox(
        left: 0.25,
        top: 0.18,
        width: 0.45,
        height: 0.06,
      ),
    ),
    OcrTextBlock(
      text: '開立日期：2026-12-19',
      boundingBox: NormalizedBoundingBox(
        left: 0.25,
        top: 0.26,
        width: 0.48,
        height: 0.06,
      ),
    ),
    OcrTextBlock(
      text: '大安文具行',
      boundingBox: NormalizedBoundingBox(
        left: 0.25,
        top: 0.34,
        width: 0.40,
        height: 0.06,
      ),
    ),
    OcrTextBlock(
      text: '統一編號：80192837',
      boundingBox: NormalizedBoundingBox(
        left: 0.25,
        top: 0.42,
        width: 0.42,
        height: 0.06,
      ),
    ),
    OcrTextBlock(
      text: '總計：NT\$ 1,260',
      boundingBox: NormalizedBoundingBox(
        left: 0.55,
        top: 0.80,
        width: 0.35,
        height: 0.07,
      ),
    ),
  ];

  late FakeNativeScannerBridge bridge;

  setUp(() {
    bridge = FakeNativeScannerBridge();
  });

  tearDown(() async {
    await bridge.dispose();
  });

  Widget buildHarness({
    required FutureOr<void> Function(RecognizedInvoice, Uint8List?) onConfirm,
    required FutureOr<void> Function(RecognizedInvoice, Uint8List?) onEdit,
    VoidCallback? onClose,
  }) {
    return MaterialApp(
      theme: InvoxTheme.light(),
      home: LiveScannerScreen(
        bridge: bridge,
        pipeline: const RecognitionPipeline(),
        onConfirm: onConfirm,
        onEdit: onEdit,
        onClose: onClose,
      ),
    );
  }

  group('LiveScannerScreen (Issue #350)', () {
    testWidgets(
      'auto-selects QR mode, shows translucent green QR summary with no extra helper text, and confirms with flattened JPEG',
      (tester) async {
        RecognizedInvoice? confirmedInvoice;
        Uint8List? confirmedJpeg;

        await tester.pumpWidget(
          buildHarness(
            onConfirm: (invoice, jpeg) {
              confirmedInvoice = invoice;
              confirmedJpeg = jpeg;
            },
            onEdit: (_, _) {},
          ),
        );
        await tester.pump();

        expect(bridge.startCalls, 1);

        bridge.emitFrame(
          const ScannerFrame(
            qrPayloads: [validB2cLeftQr],
            ocrBlocks: qrSupplementOcrBlocks,
          ),
        );
        await tester.pumpAndSettle();

        // Translucent green QR summary card is rendered
        expect(find.byKey(const Key('scanner-qr-overlay')), findsOneWidget);
        expect(find.text('QR Code 辨識結果'), findsOneWidget);
        expect(find.text('AB-12345678'), findsOneWidget);
        expect(find.textContaining('2026-03-18'), findsOneWidget);
        expect(find.textContaining('22555003'), findsOneWidget);
        expect(find.textContaining('星巴克股份有限公司'), findsOneWidget);
        expect(find.textContaining('1050'), findsOneWidget);

        // No red error or extra helper text when recognition succeeds
        expect(find.text('無法辨識 QR Code'), findsNothing);
        expect(find.textContaining('此發票無 QR Code'), findsNothing);

        // Bottom bar has 【修正】 and 【確認】
        expect(find.text('修正'), findsOneWidget);
        expect(find.text('確認'), findsOneWidget);

        // Tap 【確認】 -> captures flattened JPEG and invokes onConfirm
        await tester.tap(find.byKey(const Key('scanner-confirm-btn')));
        await tester.pumpAndSettle();

        expect(bridge.captureCalls, 1);
        expect(confirmedInvoice, isNotNull);
        expect(confirmedInvoice!.invoiceNo, 'AB-12345678');
        expect(confirmedInvoice!.totalAmount, 1050);
        expect(confirmedJpeg, bridge.nextCapturedJpeg);

        // Disposing stops the native camera session
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();
        expect(bridge.stopCalls, 1);
      },
    );

    testWidgets(
      'auto-selects OCR mode for QR-less invoice, aligns translucent green OCR overlays to normalized coordinates, and supports edit',
      (tester) async {
        RecognizedInvoice? editedInvoice;
        Uint8List? editedJpeg;

        await tester.pumpWidget(
          buildHarness(
            onConfirm: (_, _) {},
            onEdit: (invoice, jpeg) {
              editedInvoice = invoice;
              editedJpeg = jpeg;
            },
          ),
        );
        await tester.pump();

        bridge.emitFrame(const ScannerFrame(ocrBlocks: triplicateOcrBlocks));
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('scanner-qr-overlay')), findsNothing);
        expect(find.byKey(const Key('scanner-ocr-overlay')), findsOneWidget);

        // Verify coordinate-aligned OCR boxes exist for extracted fields
        final invoiceNoBoxFinder =
            find.byKey(const Key('ocr-overlay-invoiceNo'));
        final totalBoxFinder =
            find.byKey(const Key('ocr-overlay-totalAmount'));
        expect(invoiceNoBoxFinder, findsOneWidget);
        expect(totalBoxFinder, findsOneWidget);
        expect(find.text('CD-77310924'), findsOneWidget);
        expect(find.text('NT\$ 1260'), findsOneWidget);

        // Verify proportional coordinate alignment inside viewfinder
        final viewfinderRect =
            tester.getRect(find.byKey(const Key('scanner-invoice-viewport')));
        final invoiceNoRect = tester.getRect(invoiceNoBoxFinder);
        final totalRect = tester.getRect(totalBoxFinder);

        expect(
          invoiceNoRect.left - viewfinderRect.left,
          closeTo(viewfinderRect.width * 0.25, 2.0),
        );
        expect(
          invoiceNoRect.top - viewfinderRect.top,
          closeTo(viewfinderRect.height * 0.18, 2.0),
        );
        expect(totalRect.top, greaterThan(invoiceNoRect.bottom));

        // Tapping 【修正】 captures flattened JPEG and calls onEdit
        await tester.tap(find.byKey(const Key('scanner-edit-btn')));
        await tester.pumpAndSettle();

        expect(bridge.captureCalls, 1);
        expect(editedInvoice?.invoiceNo, 'CD-77310924');
        expect(editedInvoice?.totalAmount, 1260);
        expect(editedJpeg, bridge.nextCapturedJpeg);
      },
    );

    testWidgets(
      'manual switch to QR Code on QR-less invoice shows red error badge and disables confirm until switched back to OCR',
      (tester) async {
        var confirmCalls = 0;

        await tester.pumpWidget(
          buildHarness(
            onConfirm: (_, _) => confirmCalls++,
            onEdit: (_, _) {},
          ),
        );
        await tester.pump();

        bridge.emitFrame(const ScannerFrame(ocrBlocks: triplicateOcrBlocks));
        await tester.pumpAndSettle();

        // Manually switch to 【QR Code】
        await tester.tap(find.byKey(const Key('scanner-mode-qr-btn')));
        await tester.pumpAndSettle();

        expect(find.text('無法辨識 QR Code'), findsOneWidget);
        expect(find.byKey(const Key('scanner-qr-overlay')), findsNothing);
        expect(find.byKey(const Key('scanner-ocr-overlay')), findsNothing);

        final confirmBtn = tester.widget<FilledButton>(
          find.byKey(const Key('scanner-confirm-btn')),
        );
        expect(confirmBtn.onPressed, isNull);

        await tester.tap(find.byKey(const Key('scanner-confirm-btn')));
        await tester.pump();
        expect(confirmCalls, 0);

        // Switch back to 【OCR】 -> error disappears and confirm is re-enabled
        await tester.tap(find.byKey(const Key('scanner-mode-ocr-btn')));
        await tester.pumpAndSettle();

        expect(find.text('無法辨識 QR Code'), findsNothing);
        expect(find.byKey(const Key('scanner-ocr-overlay')), findsOneWidget);
        final restoredBtn = tester.widget<FilledButton>(
          find.byKey(const Key('scanner-confirm-btn')),
        );
        expect(restoredBtn.onPressed, isNotNull);
      },
    );

    testWidgets(
      'eye icon toggles overlay visibility in both QR mode and OCR mode',
      (tester) async {
        await tester.pumpWidget(
          buildHarness(
            onConfirm: (_, _) {},
            onEdit: (_, _) {},
          ),
        );
        await tester.pump();

        // 1. QR mode
        bridge.emitFrame(
          const ScannerFrame(
            qrPayloads: [validB2cLeftQr],
            ocrBlocks: qrSupplementOcrBlocks,
          ),
        );
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('scanner-qr-overlay')), findsOneWidget);

        await tester.tap(find.byKey(const Key('scanner-eye-toggle-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('scanner-qr-overlay')), findsNothing);

        await tester.tap(find.byKey(const Key('scanner-eye-toggle-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('scanner-qr-overlay')), findsOneWidget);

        // 2. Switch to OCR mode with OCR blocks
        bridge.emitFrame(const ScannerFrame(ocrBlocks: triplicateOcrBlocks));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('scanner-mode-ocr-btn')));
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('scanner-ocr-overlay')), findsOneWidget);

        await tester.tap(find.byKey(const Key('scanner-eye-toggle-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('scanner-ocr-overlay')), findsNothing);

        await tester.tap(find.byKey(const Key('scanner-eye-toggle-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('scanner-ocr-overlay')), findsOneWidget);
      },
    );

    testWidgets('back button invokes onClose callback', (tester) async {
      var closed = false;
      await tester.pumpWidget(
        buildHarness(
          onConfirm: (_, _) {},
          onEdit: (_, _) {},
          onClose: () => closed = true,
        ),
      );
      await tester.pump();

      await tester.tap(find.byKey(const Key('scanner-back-btn')));
      await tester.pump();

      expect(closed, isTrue);
    });

    testWidgets('WorkTabScreen exposes onScanInvoice hook for launching scanner',
        (tester) async {
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: InMemoryLocalBatchStore(),
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.signInWithGoogle();
      await controller.startBatch('2026-12-19');

      var scanTapped = false;
      await tester.pumpWidget(
        MaterialApp(
          theme: InvoxTheme.light(),
          home: Scaffold(
            body: WorkTabScreen(
              controller: controller,
              onScanInvoice: () => scanTapped = true,
            ),
          ),
        ),
      );

      await tester.tap(find.byKey(const Key('scan-invoice-btn')));
      await tester.pump();

      expect(scanTapped, isTrue);
    });

    testWidgets(
        'launches native document scanner, renders static OCR overlays with retake button, and confirms with captured JPEG',
        (tester) async {
      // Valid 1x1 transparent PNG bytes so Image.memory decodes cleanly in widget tests
      final tinyPng = Uint8List.fromList([
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D,
        0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00,
        0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
        0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
      ]);
      final bridge = FakeNativeScannerBridge()
        ..useDocScanner = true
        ..nextDocumentCapture = ScannedDocumentCapture(
          jpegBytes: tinyPng,
          imageWidth: 900,
          imageHeight: 1600,
          frame: const ScannerFrame(
            ocrBlocks: [
              OcrTextBlock(
                text: '大安文具行',
                boundingBox: NormalizedBoundingBox(
                  left: 0.1,
                  top: 0.1,
                  width: 0.5,
                  height: 0.06,
                ),
              ),
              OcrTextBlock(
                text: 'CD-77310924',
                boundingBox: NormalizedBoundingBox(
                  left: 0.1,
                  top: 0.25,
                  width: 0.5,
                  height: 0.06,
                ),
              ),
              OcrTextBlock(
                text: r'NT$ 1,260',
                boundingBox: NormalizedBoundingBox(
                  left: 0.55,
                  top: 0.75,
                  width: 0.35,
                  height: 0.06,
                ),
              ),
            ],
          ),
        );

      RecognizedInvoice? confirmedInvoice;
      Uint8List? confirmedJpeg;

      await tester.pumpWidget(
        MaterialApp(
          theme: InvoxTheme.light(),
          home: LiveScannerScreen(
            bridge: bridge,
            onConfirm: (inv, jpeg) {
              confirmedInvoice = inv;
              confirmedJpeg = jpeg;
            },
            onEdit: (_, _) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(bridge.scanDocumentCalls, 1);
      expect(find.byKey(const Key('scanner-captured-image')), findsOneWidget);
      expect(find.byKey(const Key('scanner-retake-btn')), findsOneWidget);
      expect(find.byKey(const Key('ocr-overlay-invoiceNo')), findsOneWidget);

      await tester.tap(find.byKey(const Key('scanner-confirm-btn')));
      await tester.pumpAndSettle();

      expect(confirmedInvoice?.invoiceNo, 'CD-77310924');
      expect(confirmedInvoice?.totalAmount, 1260);
      expect(confirmedJpeg, tinyPng);
      await bridge.dispose();
    });
  });
}
