import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/application/pending_sync_queue.dart';
import 'package:invox/domain/field_schema.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/domain/ports.dart';
import 'package:invox/domain/recognition/recognition.dart';
import 'package:invox/presentation/invox_app.dart';
import 'package:invox/services/google_sheets_client.dart';
import 'package:invox/services/native_scanner_bridge.dart';
import 'package:material_ui/material_ui.dart';

import 'fakes.dart';
import 'pending_sync_queue_test.dart';

class _FakeScannerBridge implements NativeScannerBridge {
  final StreamController<ScannerFrame> _controller =
      StreamController<ScannerFrame>.broadcast();

  Uint8List? nextJpeg = Uint8List.fromList([0xFF, 0xD8, 0x10, 0xFF, 0xD9]);
  int startCalls = 0;
  int stopCalls = 0;
  int captureCalls = 0;

  @override
  bool get usesDocumentScanner => false;

  @override
  Future<ScannedDocumentCapture?> scanDocument() async => null;

  @override
  Future<List<ScannedDocumentCapture>> scanDocuments() async => const [];

  void emitFrame(ScannerFrame frame) => _controller.add(frame);

  @override
  Stream<ScannerFrame> frames() => _controller.stream;

  @override
  Future<void> start() async => startCalls++;

  @override
  Future<void> stop() async => stopCalls++;

  @override
  Future<Uint8List?> captureFlattenedJpeg() async {
    captureCalls++;
    return nextJpeg;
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

  const ocrOnlyBlocks = [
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
      text: '總計：NT\$ 1,260',
      boundingBox: NormalizedBoundingBox(
        left: 0.55,
        top: 0.80,
        width: 0.35,
        height: 0.07,
      ),
    ),
  ];

  late _FakeScannerBridge bridge;
  late ToggleableSheetsTransport transport;
  late InMemoryLocalBatchStore batchStore;
  late InvoxAppController controller;

  setUp(() async {
    bridge = _FakeScannerBridge();
    transport = ToggleableSheetsTransport();
    batchStore = InMemoryLocalBatchStore();
    final sheets = GoogleSheetsService(
      transport: transport,
      accessTokenProvider: () async => 'test-token',
    );
    controller = InvoxAppController(
      authClient: FakeGoogleAuthClient(
        initialUser: const GoogleUser(
          id: 'u1',
          email: 'alice@example.com',
          displayName: 'Alice',
        ),
      ),
      batchStore: batchStore,
      settingsStore: InMemorySettingsStore(),
      sheetsService: sheets,
      pendingSyncQueue: PendingSyncQueue(
        sheetsService: sheets,
        store: InMemoryPendingSyncStore(),
        clock: FixedClock(DateTime(2026, 12, 19, 10, 0)),
      ),
      clock: FixedClock(DateTime(2026, 12, 19, 10, 0)),
    );
    await controller.initialize();
    await controller.toggleFieldEnabled(StandardFieldKeys.sellerName, true);
    await controller.addCustomField(label: '類別');
    await controller.startBatch('2026-12-19');
    await controller.selectSpreadsheetTarget(
      const SpreadsheetTarget(
        spreadsheetId: 'demo-sheet-1',
        spreadsheetTitle: '2026_公司報帳',
        sheetTabName: '12月',
      ),
    );
  });

  tearDown(() async {
    await bridge.dispose();
  });

  group('Standalone Mobile Mode E2E flow (Issue #351)', () {
    testWidgets(
      'scan -> confirm writes JPEG + document to batch & Google Sheets, then duplicate scan prompts and allows 仍要寫入 override',
      (tester) async {
        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            scannerBridge: bridge,
          ),
        );
        await tester.pumpAndSettle();

        // 1. Tap 【掃描發票】 -> opens LiveScannerScreen
        await tester.tap(find.byKey(const Key('scan-invoice-btn')));
        await tester.pumpAndSettle();
        expect(bridge.startCalls, 1);

        // Emit QR + OCR frame and tap 【確認】
        bridge.emitFrame(
          const ScannerFrame(
            qrPayloads: [validB2cLeftQr],
            ocrBlocks: qrSupplementOcrBlocks,
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('scanner-confirm-btn')));
        await tester.pumpAndSettle();

        // Back on WorkTabScreen with 1 verified & synced invoice & captured JPEG
        expect(find.text('已核對 1 / 1 張發票'), findsOneWidget);
        expect(find.text('AB-12345678'), findsOneWidget);
        expect(find.text('待同步'), findsNothing);
        expect(find.text('已同步'), findsNothing);
        expect(controller.activeBatch!.documents.length, 1);
        final firstDoc = controller.activeBatch!.documents.single;
        expect(firstDoc.synced, isTrue);
        expect(firstDoc.sheetRowIndex, 2);
        expect(firstDoc.imageBytes, bridge.nextJpeg);

        // 2. Scan the SAME invoice again -> duplicate warning dialog
        await tester.tap(find.byKey(const Key('scan-invoice-btn')));
        await tester.pumpAndSettle();

        bridge.emitFrame(
          const ScannerFrame(
            qrPayloads: [validB2cLeftQr],
            ocrBlocks: qrSupplementOcrBlocks,
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('scanner-confirm-btn')));
        await tester.pumpAndSettle();

        // Duplicate warning dialog appears
        expect(find.text('偵測到重複發票號碼'), findsOneWidget);

        // Cancel prevents accidental double-write
        await tester.tap(find.byKey(const Key('duplicate-override-cancel-btn')));
        await tester.pumpAndSettle();
        expect(controller.activeBatch!.documents.length, 1);

        // Confirm again and explicitly tap 【仍要寫入】
        await tester.tap(find.byKey(const Key('scanner-confirm-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('duplicate-override-confirm-btn')));
        await tester.pumpAndSettle();

        expect(controller.activeBatch!.documents.length, 2);
        expect(find.text('已核對 2 / 2 張發票'), findsOneWidget);
      },
    );

    testWidgets(
      'scan -> 修正 -> edit form + wheel date picker -> offline save queues 待同步 -> reconnect auto-syncs -> tap card edits & updates original sheet row',
      (tester) async {
        // Simulate offline before scanning
        transport.offline = true;
        await controller.setConnectivityOnline(false);

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            scannerBridge: bridge,
          ),
        );
        await tester.pumpAndSettle();

        // 1. Open scanner, emit partial OCR frame, tap 【修正】
        await tester.tap(find.byKey(const Key('scan-invoice-btn')));
        await tester.pumpAndSettle();

        bridge.emitFrame(const ScannerFrame(ocrBlocks: ocrOnlyBlocks));
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('scanner-edit-btn')));
        await tester.pumpAndSettle();

        // Edit form opened with 【修正辨識資料】 and 【儲存】
        expect(find.text('修正辨識資料'), findsOneWidget);
        expect(find.byKey(const Key('edit-form-save-btn')), findsOneWidget);

        // Fill missing sellerName & pick date via wheel date picker
        await tester.enterText(
          find.byKey(const Key('edit-field-sellerName')),
          '大安文具行',
        );
        await tester.tap(find.byKey(const Key('edit-field-date')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('wheel-date-picker-drawer')), findsOneWidget);
        await tester.tap(find.byKey(const Key('wheel-date-picker-done-btn')));
        await tester.pumpAndSettle();

        // Save while offline -> queued in PendingSyncQueue with 待同步 badge
        await tester.tap(find.byKey(const Key('edit-form-save-btn')));
        await tester.pumpAndSettle();

        expect(find.text('已核對 1 / 1 張發票'), findsOneWidget);
        expect(find.text('CD-77310924'), findsOneWidget);
        expect(find.text('待同步'), findsOneWidget);
        expect(controller.pendingSyncCount, 1);

        // 2. Connectivity recovers -> auto-retries PendingSyncQueue
        transport.offline = false;
        await controller.setConnectivityOnline(true);
        await tester.pumpAndSettle();

        expect(controller.pendingSyncCount, 0);
        expect(find.text('待同步'), findsNothing);
        expect(find.text('已同步'), findsNothing);
        final syncedDoc = controller.activeBatch!.documents.single;
        expect(syncedDoc.synced, isTrue);
        expect(syncedDoc.sheetRowIndex, 2);
        expect(syncedDoc.date, '2026-12-19');

        // 3. Tap confirmed card in WorkTabScreen -> reopens edit form -> updates original row in-place
        await tester.tap(find.byKey(Key('work-doc-card-${syncedDoc.id}')));
        await tester.pumpAndSettle();

        expect(find.textContaining('編輯發票資料'), findsOneWidget);
        await tester.enterText(
          find.byKey(const Key('edit-field-total')),
          '1500',
        );
        await tester.tap(find.byKey(const Key('edit-note-expand-btn')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('edit-field-note')),
          '已補開收據',
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('edit-keyboard-done-bottom-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('edit-confirm-next-btn')));
        await tester.pumpAndSettle();

        final updatedDoc = controller.activeBatch!.documents.single;
        expect(controller.activeBatch!.documents.length, 1);
        expect(updatedDoc.id, syncedDoc.id);
        expect(updatedDoc.sheetRowIndex, 2); // Updated original row, not appended
        expect(updatedDoc.total, '1500');
        expect(updatedDoc.note, '已補開收據');
        expect(updatedDoc.synced, isTrue);
        expect(find.text('\$1500'), findsOneWidget);
      },
    );
  });
}
