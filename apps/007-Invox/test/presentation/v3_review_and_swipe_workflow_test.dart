import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/domain/field_schema.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/domain/ports.dart';
import 'package:invox/domain/recognition/recognition_models.dart';
import 'package:invox/presentation/invox_app.dart';
import 'package:invox/services/native_scanner_bridge.dart';
import 'package:material_ui/material_ui.dart';

import '../fakes.dart';

class _BatchDocScannerBridge implements NativeScannerBridge {
  List<ScannedDocumentCapture> nextCaptures = const [];
  int scanDocumentsCalls = 0;

  @override
  bool get usesDocumentScanner => true;

  @override
  Future<ScannedDocumentCapture?> scanDocument() async =>
      nextCaptures.isEmpty ? null : nextCaptures.last;

  @override
  Future<List<ScannedDocumentCapture>> scanDocuments() async {
    scanDocumentsCalls++;
    return nextCaptures;
  }

  @override
  Stream<ScannerFrame> frames() => const Stream.empty();

  @override
  Future<void> start() async {}

  @override
  Future<void> stop() async {}

  @override
  Future<Uint8List?> captureFlattenedJpeg() async => null;
}

class _ControllableAiFixer implements AiInvoiceFixer {
  Completer<InvoiceDocument>? pendingCompleter;
  AiFixMode? lastMode;

  @override
  Future<InvoiceDocument> fixInvoice(
    InvoiceDocument document, {
    required AiFixMode mode,
  }) {
    lastMode = mode;
    final completer = Completer<InvoiceDocument>();
    pendingCompleter = completer;
    return completer.future;
  }
}

void main() {
  const validB2cLeftQr =
      'AB1234567811503184821000000000000041a0000000022555003ABCDEFGHIJKLMNOPQRSTUVWX'
      ':**********:1:1:1:美式咖啡:1:1050';

  const ocrOnlyBlocks = [
    OcrTextBlock(
      text: 'CD-77310924',
      boundingBox: NormalizedBoundingBox(
        left: 0.2,
        top: 0.2,
        width: 0.4,
        height: 0.06,
      ),
    ),
    OcrTextBlock(
      text: '總計：NT\$ 1,260',
      boundingBox: NormalizedBoundingBox(
        left: 0.5,
        top: 0.75,
        width: 0.4,
        height: 0.06,
      ),
    ),
  ];

  late _BatchDocScannerBridge scannerBridge;
  late _ControllableAiFixer aiFixer;
  late InMemoryLocalBatchStore batchStore;
  late InvoxAppController controller;

  setUp(() async {
    scannerBridge = _BatchDocScannerBridge();
    aiFixer = _ControllableAiFixer();
    batchStore = InMemoryLocalBatchStore();
    controller = InvoxAppController(
      authClient: FakeGoogleAuthClient(
        initialUser: const GoogleUser(
          id: 'u1',
          email: 'alice@example.com',
          displayName: 'Alice',
        ),
      ),
      batchStore: batchStore,
      aiFixer: aiFixer,
      clock: FixedClock(DateTime(2026, 12, 20, 10, 0)),
    );
    await controller.initialize();
    await controller.startBatch('2026-12-20');
  });

  group('v3 Scan-First, Swipe Gestures & Fullscreen Review Mode', () {
    testWidgets(
      'document scanner ingests multiple scanned pages straight into Work tab list without intermediate review screen',
      (tester) async {
        scannerBridge.nextCaptures = [
          ScannedDocumentCapture(
            jpegBytes: Uint8List.fromList([1, 2, 3]),
            imageWidth: 680,
            imageHeight: 1000,
            frame: const ScannerFrame(qrPayloads: [validB2cLeftQr]),
          ),
          ScannedDocumentCapture(
            jpegBytes: Uint8List.fromList([4, 5, 6]),
            imageWidth: 680,
            imageHeight: 1000,
            frame: const ScannerFrame(ocrBlocks: ocrOnlyBlocks),
          ),
        ];

        await tester.pumpWidget(
          InvoxApp(controller: controller, scannerBridge: scannerBridge),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('scan-invoice-btn')));
        await tester.pumpAndSettle();

        expect(scannerBridge.scanDocumentsCalls, 1);
        expect(controller.activeBatch?.documents.length, 2);
        expect(find.text('已核對 0 / 2 張發票'), findsOneWidget);
        expect(find.text('AB-12345678'), findsOneWidget);
        expect(find.text('CD-77310924'), findsOneWidget);
      },
    );

    testWidgets(
      'swipe gestures on Work tab: right-swipe approves, left-swipe unapprroves, light left-swipe reveals trash, full left-swipe deletes',
      (tester) async {
        await controller.saveInvoiceDocument(
          const InvoiceDocument(
            id: 'doc-1',
            invoiceNo: 'AB-11111111',
            date: '2026-12-20',
            sellerName: '統一超商',
            total: '100',
            recognitionSource: 'qr',
          ),
        );
        await controller.saveInvoiceDocument(
          const InvoiceDocument(
            id: 'doc-2',
            invoiceNo: 'CD-22222222',
            date: '2026-12-20',
            sellerName: '全家便利商店',
            total: '200',
            recognitionSource: 'ocr',
          ),
        );

        await tester.pumpWidget(
          InvoxApp(controller: controller, scannerBridge: scannerBridge),
        );
        await tester.pumpAndSettle();

        final doc1Card = find.byKey(const Key('work-doc-card-doc-1'));
        final doc2Card = find.byKey(const Key('work-doc-card-doc-2'));

        // 1. Right swipe doc-1 -> verified
        await tester.drag(doc1Card, const Offset(110, 0));
        await tester.pumpAndSettle();
        expect(
          controller.activeBatch!.documents
              .firstWhere((d) => d.id == 'doc-1')
              .verified,
          isTrue,
        );
        expect(find.text('已核對 1 / 2 張發票'), findsOneWidget);

        // 2. Left swipe verified doc-1 -> unverified
        await tester.drag(doc1Card, const Offset(-110, 0));
        await tester.pumpAndSettle();
        expect(
          controller.activeBatch!.documents
              .firstWhere((d) => d.id == 'doc-1')
              .verified,
          isFalse,
        );
        expect(find.text('已核對 0 / 2 張發票'), findsOneWidget);

        // 3. Light left swipe unverified doc-1 -> reveals trash button, tap trash deletes
        await tester.drag(doc1Card, const Offset(-80, 0));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('swipe-delete-btn-doc-1')), findsOneWidget);
        await tester.tap(find.byKey(const Key('swipe-delete-btn-doc-1')));
        await tester.pumpAndSettle();
        expect(controller.activeBatch!.documents.length, 1);

        // 4. Full left swipe unverified doc-2 -> deletes immediately without tapping trash
        await tester.drag(doc2Card, const Offset(-320, 0));
        await tester.pumpAndSettle();
        expect(controller.activeBatch!.documents, isEmpty);
      },
    );

    testWidgets(
      'Review Mode: non-overlapping top info panel respects enabled fields, eye toggle expands photo stage, async AI fix, approve toggle, 2-level menu, and 1s boundary HUD',
      (tester) async {
        await controller.saveInvoiceDocument(
          const InvoiceDocument(
            id: 'doc-ocr',
            invoiceNo: 'EF-33333333',
            date: '2026-12-20',
            sellerName: '大安文具行',
            sellerTaxId: '12345678',
            total: '504',
            recognitionSource: 'ocr',
            ocrOverlays: [
              OcrOverlayBox(
                text: 'EF-33333333',
                left: 0.2,
                top: 0.2,
                width: 0.3,
                height: 0.05,
                fieldKey: StandardFieldKeys.invoiceNo,
                fieldLabel: '發票號碼',
              ),
              OcrOverlayBox(
                text: '無關廣告文字',
                left: 0.2,
                top: 0.5,
                width: 0.4,
                height: 0.05,
              ),
            ],
            rawOcrBlocks: [
              OcrOverlayBox(
                text: 'EF-33333333',
                left: 0.2,
                top: 0.2,
                width: 0.3,
                height: 0.05,
              ),
              OcrOverlayBox(
                text: '28471920',
                left: 0.2,
                top: 0.4,
                width: 0.3,
                height: 0.05,
              ),
              OcrOverlayBox(
                text: '無關廣告文字',
                left: 0.2,
                top: 0.5,
                width: 0.4,
                height: 0.05,
              ),
            ],
          ),
        );
        await controller.saveInvoiceDocument(
          const InvoiceDocument(
            id: 'doc-qr',
            invoiceNo: 'GH-44444444',
            date: '2026-12-20',
            sellerName: '星巴克',
            total: '185',
            recognitionSource: 'qr',
          ),
        );

        await tester.pumpWidget(
          InvoxApp(controller: controller, scannerBridge: scannerBridge),
        );
        await tester.pumpAndSettle();

        // Activate Review Mode (middle button lights up; no top 校對模式 tag or per-card hints)
        await tester.tap(find.byKey(const Key('start-review-mode-btn')));
        await tester.pumpAndSettle();
        expect(find.text('校對中 ✓'), findsOneWidget);
        expect(find.text('校對模式'), findsNothing);
        expect(find.text('點此校對 ›'), findsNothing);
        expect(find.text('點擊編輯'), findsNothing);
        expect(find.text('✓ 已核對'), findsNothing);

        // Tap first item (doc-qr, inserted at index 0) -> opens fullscreen Review Screen
        await tester.tap(find.byKey(const Key('work-doc-card-doc-qr')));
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('review-exit-btn')), findsOneWidget);
        expect(find.text('1 / 2'), findsOneWidget);
        expect(find.byKey(const Key('review-info-panel')), findsOneWidget);
        expect(find.byKey(const Key('review-photo-stage')), findsOneWidget);
        expect(find.byKey(const Key('review-draggable-card')), findsNothing);
        expect(find.byKey(const Key('review-ocr-fixed-layer')), findsNothing);

        // Top info panel and bottom photo stage MUST NOT overlap
        final panelRect = tester.getRect(find.byKey(const Key('review-info-panel')));
        final stageRectWithPanel =
            tester.getRect(find.byKey(const Key('review-photo-stage')));
        expect(panelRect.bottom, lessThanOrEqualTo(stageRectWithPanel.top));

        // Default enabled fields are rendered; disabled fields (e.g. sellerName) are hidden
        expect(
          find.byKey(const Key('review-info-field-${StandardFieldKeys.invoiceNo}')),
          findsOneWidget,
        );
        expect(
          find.byKey(const Key('review-info-field-${StandardFieldKeys.total}')),
          findsOneWidget,
        );
        expect(
          find.byKey(const Key('review-info-field-${StandardFieldKeys.sellerName}')),
          findsNothing,
        );

        // Eye toggle hides info panel and photo stage expands to fill the space
        await tester.tap(find.byKey(const Key('review-eye-toggle-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('review-info-panel')), findsNothing);
        final stageRectFull =
            tester.getRect(find.byKey(const Key('review-photo-stage')));
        expect(stageRectFull.height, greaterThan(stageRectWithPanel.height));
        expect(stageRectFull.top, closeTo(panelRect.top, 0.5));

        // Eye toggle again restores info panel
        await tester.tap(find.byKey(const Key('review-eye-toggle-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('review-info-panel')), findsOneWidget);

        // Press Prev on index 0 -> shows centered 1s HUD '已是第一筆資料'
        await tester.tap(find.byKey(const Key('review-prev-btn')));
        await tester.pump();
        expect(find.text('已是第一筆資料'), findsOneWidget);
        await tester.pump(const Duration(milliseconds: 1100));
        expect(find.text('已是第一筆資料'), findsNothing);

        // Tap approve on unverified index 0 -> marks verified and immediately advances to index 1 (doc-ocr)!
        expect(find.text('未核可'), findsOneWidget);
        await tester.tap(find.byKey(const Key('review-approve-btn')));
        await tester.pumpAndSettle();
        expect(
          controller.activeBatch!.documents
              .firstWhere((d) => d.id == 'doc-qr')
              .verified,
          isTrue,
        );
        expect(find.text('2 / 2'), findsOneWidget);
        expect(find.byKey(const Key('review-info-panel')), findsOneWidget);
        expect(find.byKey(const Key('review-ocr-fixed-layer')), findsNothing);
        expect(find.text('OCR 辨識'), findsOneWidget);
        expect(
          find.descendant(
            of: find.byKey(const Key('review-info-panel')),
            matching: find.textContaining('EF-33333333'),
          ),
          findsOneWidget,
        );

        // Vertical swipe up/down does NOT switch invoices anymore (only right-edge arrows do)
        await tester.fling(
          find.byKey(const Key('review-image-gesture-layer')),
          const Offset(0, 260),
          1200,
        );
        await tester.pumpAndSettle();
        expect(find.text('2 / 2'), findsOneWidget);

        // Reset pan/zoom via Fit button so OCR blocks are centered inside the photo stage
        await tester.tap(find.byKey(const Key('review-fit-btn')));
        await tester.pumpAndSettle();

        // Always-on OCR text selection (no OCR toggle button needed!) -> tap selected text -> editable centered assign dialog
        expect(find.byKey(const Key('review-ocr-select-btn')), findsNothing);
        expect(find.byKey(const Key('review-ocr-selectable-layer')), findsOneWidget);
        await tester.tap(find.byKey(const Key('review-ocr-select-block-1')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('review-ocr-assign-dialog')), findsOneWidget);
        // Edit the selected text inside the centered dialog before assigning
        await tester.enterText(
          find.byKey(const Key('review-assign-text-input')),
          '28471929',
        );
        await tester.tap(
          find.byKey(const Key('review-assign-field-${StandardFieldKeys.sellerTaxId}')),
        );
        await tester.pump();
        expect(
          controller.activeBatch!.documents
              .firstWhere((d) => d.id == 'doc-ocr')
              .sellerTaxId,
          '28471929',
        );
        await tester.pump(const Duration(milliseconds: 1100));

        // Tap Fix -> opens 2-option fan (AI + 手動), tap AI -> vertical stack (圖片辨識 + OCR 文字)
        await tester.tap(find.byKey(const Key('review-fix-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('review-fan-ai')), findsOneWidget);
        expect(find.byKey(const Key('review-fan-manual')), findsOneWidget);

        await tester.tap(find.byKey(const Key('review-fan-ai')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('review-ai-img')), findsOneWidget);
        expect(find.byKey(const Key('review-ai-ocr')), findsOneWidget);

        // Trigger async AI fix (OCR 文字) -> shows AI 修正中… non-blockingly!
        await tester.tap(find.byKey(const Key('review-ai-ocr')));
        await tester.pump();
        expect(aiFixer.lastMode, AiFixMode.ocrText);
        expect(controller.isAiFixing('doc-ocr'), isTrue);
        expect(find.text('AI 修正中…'), findsOneWidget);

        // Complete async AI fix -> updates top info panel to AI 修正結果!
        aiFixer.pendingCompleter!.complete(
          controller.activeBatch!.documents
              .firstWhere((d) => d.id == 'doc-ocr')
              .copyWith(sellerTaxId: '28471920'),
        );
        await tester.pump(const Duration(milliseconds: 1100));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('review-info-panel')), findsOneWidget);
        expect(find.text('AI 修正結果'), findsOneWidget);

        // Approve the last remaining invoice (now ALL 2 invoices are verified!)
        // -> shows 「完成所有校對」 dialog and automatically exits Review Mode!
        await tester.tap(find.byKey(const Key('review-approve-btn')));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 100));
        expect(find.byKey(const Key('review-all-verified-dialog')), findsOneWidget);
        expect(find.text('完成所有校對'), findsOneWidget);

        await tester.pump(const Duration(milliseconds: 1200));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('review-all-verified-dialog')), findsNothing);
        expect(find.byKey(const Key('start-review-mode-btn')), findsOneWidget);
      },
    );

    testWidgets(
      'Review Mode top info panel dynamically reflects field settings (custom fields, toggling fields, and all-disabled edge case)',
      (tester) async {
        // Enable sellerName, disable note, add custom field with defaultValue
        await controller.toggleFieldEnabled(StandardFieldKeys.sellerName, true);
        await controller.toggleFieldEnabled(StandardFieldKeys.note, false);
        await controller.addCustomField(label: '專案代碼', defaultValue: 'PRJ-01');

        await controller.saveInvoiceDocument(
          const InvoiceDocument(
            id: 'doc-custom',
            invoiceNo: 'JK-55555555',
            date: '2026-12-20',
            sellerName: '測試科技公司',
            total: '999',
            recognitionSource: 'qr',
          ),
        );

        await tester.pumpWidget(
          InvoxApp(controller: controller, scannerBridge: scannerBridge),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('start-review-mode-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('work-doc-card-doc-custom')));
        await tester.pumpAndSettle();

        expect(
          find.byKey(const Key('review-info-field-${StandardFieldKeys.sellerName}')),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: find.byKey(const Key('review-info-panel')),
            matching: find.text('測試科技公司'),
          ),
          findsOneWidget,
        );
        expect(
          find.byKey(const Key('review-info-field-${StandardFieldKeys.note}')),
          findsNothing,
        );
        expect(find.byKey(const Key('review-info-field-custom_1')), findsOneWidget);
        expect(find.textContaining('PRJ-01'), findsOneWidget);

        // Panel height adapts dynamically to enabled field count without overlapping photo stage
        final panelRectMany = tester.getRect(find.byKey(const Key('review-info-panel')));
        final stageRectMany = tester.getRect(find.byKey(const Key('review-photo-stage')));
        expect(panelRectMany.bottom, lessThanOrEqualTo(stageRectMany.top));

        // Disable all except 2 fields -> panel shrinks and photo stage grows
        for (final field in controller.fieldSchema.fields) {
          final keep = field.key == StandardFieldKeys.invoiceNo ||
              field.key == StandardFieldKeys.total;
          await controller.toggleFieldEnabled(field.key, keep);
        }
        await controller.saveInvoiceDocument(
          const InvoiceDocument(
            id: 'doc-custom',
            invoiceNo: 'JK-55555555',
            date: '2026-12-20',
            sellerName: '測試科技公司',
            total: '\$999',
            recognitionSource: 'qr',
          ),
        );
        await tester.pumpAndSettle();

        final panelRectFew = tester.getRect(find.byKey(const Key('review-info-panel')));
        final stageRectFew = tester.getRect(find.byKey(const Key('review-photo-stage')));
        expect(panelRectFew.height, lessThan(panelRectMany.height));
        expect(stageRectFew.height, greaterThan(stageRectMany.height));
        expect(panelRectFew.bottom, lessThanOrEqualTo(stageRectFew.top));
        // Total already prefixed with '$' should not render '$$'
        expect(
          find.descendant(
            of: find.byKey(const Key('review-info-panel')),
            matching: find.text('總計 \$999'),
          ),
          findsOneWidget,
        );
        expect(find.textContaining('\$\$'), findsNothing);
        expect(find.text('\$\$999'), findsNothing);

        // Edge case: disable all fields -> shows empty hint without crashing
        for (final field in controller.fieldSchema.fields) {
          await controller.toggleFieldEnabled(field.key, false);
        }
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('review-info-panel')), findsOneWidget);
        expect(find.text('尚未於設定中開啟任何顯示欄位'), findsOneWidget);
      },
    );

    testWidgets(
      'Review Mode keeps info panel bounded and non-overlapping when all fields + custom fields are enabled on a compact portrait screen',
      (tester) async {
        tester.view.physicalSize = const Size(375, 667);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        for (final field in controller.fieldSchema.fields) {
          await controller.toggleFieldEnabled(field.key, true);
        }
        await controller.addCustomField(label: '部門', defaultValue: '研發部');
        await controller.addCustomField(label: '報銷人', defaultValue: 'Alice');

        await controller.saveInvoiceDocument(
          const InvoiceDocument(
            id: 'doc-many',
            invoiceNo: 'LM-66666666',
            date: '2026-12-20',
            sellerName: '超長名稱測試股份有限公司台北旗艦門市',
            sellerTaxId: '28471920',
            buyerTaxId: '87654321',
            subtotal: '1000',
            tax: '50',
            total: '1050',
            invoiceType: '電子發票',
            itemSummary: '辦公文具一批與影印紙',
            note: '12月報帳用',
            recognitionSource: 'ocr',
          ),
        );

        await tester.pumpWidget(
          InvoxApp(controller: controller, scannerBridge: scannerBridge),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('start-review-mode-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('work-doc-card-doc-many')));
        await tester.pumpAndSettle();

        final panelRect = tester.getRect(find.byKey(const Key('review-info-panel')));
        final stageRect = tester.getRect(find.byKey(const Key('review-photo-stage')));

        expect(panelRect.bottom, lessThanOrEqualTo(stageRect.top));
        // Photo stage must retain ample viewing height even with 13 enabled fields
        expect(stageRect.height, greaterThan(300));
        expect(tester.takeException(), isNull);
      },
    );
  });
}
