import 'dart:io';

import 'package:flutter/gestures.dart'
    show kPrimaryMouseButton, kSecondaryMouseButton;
import 'package:flutter/services.dart' show LogicalKeyboardKey;
import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/domain/field_schema.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/domain/ports.dart';
import 'package:invox/presentation/invox_app.dart';
import 'package:invox/presentation/theme/invox_theme.dart';
import 'package:invox/services/google_sheets_client.dart';
import 'package:invox/services/lan_sync_service.dart';
import 'package:material_ui/material_ui.dart';

import 'fakes.dart';

Future<InvoxAppController> _createSignedInDesktopController({
  Batch? activeBatch,
  List<Batch> historyBatches = const [],
  AiInvoiceFixer? aiFixer,
}) async {
  final store = InMemoryLocalBatchStore()..activeBatch = activeBatch;
  for (final b in historyBatches) {
    await store.saveHistoryBatch(b);
  }
  final auth = FakeGoogleAuthClient(
    initialUser: const GoogleUser(
      id: 'u1',
      email: 'alice@example.com',
      displayName: 'Alice',
    ),
  );
  final controller = InvoxAppController(
    authClient: auth,
    batchStore: store,
    shareService: FakeShareService(),
    clock: FixedClock(DateTime(2026, 12, 20)),
    aiFixer: aiFixer ?? const LocalStubAiInvoiceFixer(),
  );
  await controller.initialize();
  await controller.createSpreadsheet(
    title: '2026_公司報帳',
    tabName: '12月報帳',
  );
  return controller;
}

Batch _sampleBatch() {
  return Batch(
    id: 'batch-1',
    name: '2026-12-20 報帳批次',
    createdAt: DateTime(2026, 12, 20),
    documents: const [
      InvoiceDocument(
        id: 'doc-1',
        invoiceNo: 'AB-48291035',
        date: '2026-12-19',
        sellerName: '統一超商股份有限公司',
        sellerTaxId: '24536806',
        total: '185',
        recognitionSource: 'qr',
        verified: false,
      ),
      InvoiceDocument(
        id: 'doc-2',
        invoiceNo: 'CD-77310924',
        date: '2026-12-19',
        sellerName: '大安文具行',
        sellerTaxId: '80192837',
        subtotal: '1200',
        tax: '60',
        total: '1260',
        recognitionSource: 'ocr',
        verified: false,
      ),
      InvoiceDocument(
        id: 'doc-3',
        invoiceNo: 'EF-11203948',
        date: '2026-12-18',
        sellerName: '台灣中油股份有限公司',
        sellerTaxId: '53091822',
        subtotal: '952',
        tax: '48',
        total: '1000',
        recognitionSource: 'qr',
        verified: true,
        synced: true,
        sheetRowIndex: 2,
      ),
    ],
  );
}

void main() {
  group('DesktopWorkbenchScreen', () {
    testWidgets('renders workbench, collapses sidebar, creates and switches batches', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final historyBatch = Batch(
        id: 'batch-hist',
        name: '2026-12-12 差旅發票',
        createdAt: DateTime(2026, 12, 12),
        isArchived: true,
        documents: const [
          InvoiceDocument(
            id: 'h-1',
            invoiceNo: 'TR-10293847',
            date: '2026-12-12',
            sellerName: '台灣高鐵台北站',
            total: '1490',
            verified: true,
            synced: true,
          ),
        ],
      );
      final controller = await _createSignedInDesktopController(
        activeBatch: _sampleBatch(),
        historyBatches: [historyBatch],
      );

      await tester.pumpWidget(
        InvoxApp(
          controller: controller,
          forceDesktop: true,
          autoStartLanServer: false,
        ),
      );
      await tester.pumpAndSettle();

      // Sidebar is open initially with 2 pending and 1 verified
      expect(find.byKey(const Key('desktop-sidebar')), findsOneWidget);
      expect(find.text('待確認佇列'), findsOneWidget);
      expect(find.text('已確認清單'), findsOneWidget);

      // Toggle sidebar closed and open again
      await tester.tap(find.byKey(const Key('desktop-sidebar-toggle-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('desktop-sidebar')), findsNothing);

      await tester.tap(find.byKey(const Key('desktop-sidebar-toggle-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('desktop-sidebar')), findsOneWidget);

      // Create new batch via Top Bar button
      await tester.tap(find.byKey(const Key('desktop-new-batch-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('desktop-new-batch-dialog')), findsOneWidget);

      await tester.enterText(
        find.byKey(const Key('desktop-new-batch-name-input')),
        '2026-12-20 新報帳',
      );
      await tester.tap(find.byKey(const Key('desktop-new-batch-confirm-btn')));
      await tester.pumpAndSettle();
      expect(controller.activeBatch?.name, '2026-12-20 新報帳');
      // New batch starts unlinked from any Google Sheet until manually linked
      expect(controller.sheetTarget, isNull);
      expect(controller.activeBatch?.sheetTarget, isNull);
      expect(find.text('連結試算表'), findsOneWidget);

      // Switch to history batch via dropdown
      await tester.tap(find.byKey(const Key('desktop-batch-dropdown')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('2026-12-12 差旅發票 (已封存)').last);
      await tester.pumpAndSettle();

      expect(controller.activeBatch?.id, 'batch-hist');
      expect(find.byKey(const Key('desktop-doc-tile-h-1')), findsOneWidget);
    });

    testWidgets('Enter confirms pending invoice, syncs, and auto-advances; Arrow keys navigate', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final controller = await _createSignedInDesktopController(
        activeBatch: _sampleBatch(),
      );

      await tester.pumpWidget(
        InvoxApp(
          controller: controller,
          forceDesktop: true,
          autoStartLanServer: false,
        ),
      );
      await tester.pumpAndSettle();

      // Initially doc-1 is selected
      final invoiceField = tester.widget<TextField>(
        find.byKey(const Key('desktop-field-invoiceNo')),
      );
      expect(invoiceField.controller?.text, 'AB-48291035');

      // Press Enter to confirm doc-1 and auto-advance to doc-2
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pumpAndSettle();

      final doc1After = controller.activeBatch!.documents.firstWhere(
        (d) => d.id == 'doc-1',
      );
      expect(doc1After.verified, isTrue);
      expect(doc1After.synced, isTrue);

      final advancedField = tester.widget<TextField>(
        find.byKey(const Key('desktop-field-invoiceNo')),
      );
      expect(advancedField.controller?.text, 'CD-77310924');

      // Shortcut hint footer is removed to keep the form clean
      expect(find.text('Enter'), findsNothing);
      expect(find.text('切換'), findsNothing);

      // ArrowDown at the bottom of 待確認佇列 stays on CD-77310924 (does NOT cross into 已確認清單) and notifies
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pumpAndSettle();
      final nextField = tester.widget<TextField>(
        find.byKey(const Key('desktop-field-invoiceNo')),
      );
      expect(nextField.controller?.text, 'CD-77310924');
      expect(find.text('已到待確認佇列最底部'), findsOneWidget);

      // Select verified doc-1 and move it back up to 待確認佇列 via ↑ control button
      await tester.tap(find.byKey(const Key('desktop-doc-tile-doc-1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('desktop-move-to-pending-btn')));
      await tester.pumpAndSettle();
      final movedUpDoc = controller.activeBatch!.documents.firstWhere(
        (d) => d.id == 'doc-1',
      );
      expect(movedUpDoc.verified, isFalse);

      // Moving pending invoice back down to 已確認清單 via ↓ control button
      await tester.tap(find.byKey(const Key('desktop-move-to-verified-btn')));
      await tester.pumpAndSettle();
      final movedDownDoc = controller.activeBatch!.documents.firstWhere(
        (d) => d.id == 'doc-1',
      );
      expect(movedDownDoc.verified, isTrue);

      // ArrowUp navigates back up in the list
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
      await tester.pumpAndSettle();
      final backField = tester.widget<TextField>(
        find.byKey(const Key('desktop-field-invoiceNo')),
      );
      expect(backField.controller?.text, isNotEmpty);
    });

    testWidgets('rotates invoice 90 degrees and resets view', (tester) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final controller = await _createSignedInDesktopController(
        activeBatch: _sampleBatch(),
      );

      await tester.pumpWidget(
        InvoxApp(
          controller: controller,
          forceDesktop: true,
          autoStartLanServer: false,
        ),
      );
      await tester.pumpAndSettle();

      RotatedBox rotatedBox() => tester.widget<RotatedBox>(
        find.byKey(const Key('desktop-invoice-rotated-box')),
      );

      expect(rotatedBox().quarterTurns, 0);

      await tester.tap(find.byKey(const Key('desktop-rotate-right-btn')));
      await tester.pumpAndSettle();
      expect(rotatedBox().quarterTurns, 1);

      // Switching away to doc-2 and returning to doc-1 preserves saved rotation
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pumpAndSettle();
      expect(rotatedBox().quarterTurns, 0);

      await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
      await tester.pumpAndSettle();
      expect(rotatedBox().quarterTurns, 1);

      await tester.tap(find.byKey(const Key('desktop-rotate-left-btn')));
      await tester.pumpAndSettle();
      expect(rotatedBox().quarterTurns, 0);

      await tester.tap(find.byKey(const Key('desktop-rotate-right-btn')));
      await tester.pumpAndSettle();
      expect(rotatedBox().quarterTurns, 1);

      await tester.tap(find.byKey(const Key('desktop-reset-view-btn')));
      await tester.pumpAndSettle();
      expect(rotatedBox().quarterTurns, 0);
    });

    testWidgets('shows duplicate warning banner when invoiceNo matches another doc', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final controller = await _createSignedInDesktopController(
        activeBatch: _sampleBatch(),
      );

      await tester.pumpWidget(
        InvoxApp(
          controller: controller,
          forceDesktop: true,
          autoStartLanServer: false,
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('desktop-duplicate-banner')), findsNothing);

      // Edit doc-1's invoiceNo to duplicate doc-3's EF-11203948
      await tester.enterText(
        find.byKey(const Key('desktop-field-invoiceNo')),
        'EF-11203948',
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('desktop-duplicate-banner')), findsOneWidget);
      expect(find.text('偵測到重複發票號碼'), findsOneWidget);
    });

    testWidgets('opens Pairing QR dialog and displays LAN pairing info', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final server = LanPairingServer(
        bindAddress: InternetAddress.loopbackIPv4,
        port: 0,
        initialToken: '246810',
      );
      addTearDown(() async => server.stop());

      final controller = await _createSignedInDesktopController(
        activeBatch: _sampleBatch(),
      );

      await tester.pumpWidget(
        InvoxApp(
          controller: controller,
          forceDesktop: true,
          lanPairingServer: server,
          autoStartLanServer: false,
        ),
      );
      await tester.pumpAndSettle();

      // Start server before opening dialog so testWidgets doesn't wait on real IO
      await tester.runAsync(() => server.start());
      await tester.tap(find.byKey(const Key('desktop-pair-capsule')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('desktop-pairing-dialog')), findsOneWidget);
      expect(find.byKey(const Key('pairing-qr-code-box')), findsOneWidget);
      expect(find.byKey(const Key('pairing-lan-info-text')), findsNothing);
    });

    testWidgets('supports multi-select in both lists and batch move via ↑ / ↓ controls', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final controller = await _createSignedInDesktopController(
        activeBatch: _sampleBatch(),
      );

      await tester.pumpWidget(
        InvoxApp(
          controller: controller,
          forceDesktop: true,
          autoStartLanServer: false,
        ),
      );
      await tester.pumpAndSettle();

      // No per-row checkboxes; multi-select uses Cmd/Ctrl + click or Shift + click
      expect(find.byKey(const Key('desktop-doc-check-doc-1')), findsNothing);

      await tester.sendKeyDownEvent(LogicalKeyboardKey.metaLeft);
      await tester.tap(find.byKey(const Key('desktop-doc-tile-doc-2')));
      await tester.sendKeyUpEvent(LogicalKeyboardKey.metaLeft);
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('desktop-move-to-verified-btn')));
      await tester.pumpAndSettle();

      expect(
        controller.activeBatch!.documents.where((d) => !d.verified),
        isEmpty,
      );
      expect(
        controller.activeBatch!.documents.where((d) => d.verified).length,
        3,
      );

      // Select all verified docs and move all 3 back up to 待確認佇列
      await tester.tap(
        find.byKey(const Key('desktop-select-all-verified-btn')),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('desktop-move-to-pending-btn')));
      await tester.pumpAndSettle();

      expect(
        controller.activeBatch!.documents.where((d) => !d.verified).length,
        3,
      );
      expect(
        controller.activeBatch!.documents.where((d) => d.verified),
        isEmpty,
      );
    });

    testWidgets('toggles scan order badges and supports reordering items while preserving scan order', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final controller = await _createSignedInDesktopController(
        activeBatch: _sampleBatch(),
      );

      await tester.pumpWidget(
        InvoxApp(
          controller: controller,
          forceDesktop: true,
          autoStartLanServer: false,
        ),
      );
      await tester.pumpAndSettle();

      // Hidden by default
      expect(find.byKey(const Key('desktop-doc-order-doc-1')), findsNothing);

      // Toggle scan order icon ON -> shows leftmost sequence numbers
      await tester.tap(find.byKey(const Key('desktop-toggle-scan-order-btn')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('desktop-doc-order-doc-1')), findsOneWidget);
      expect(find.byKey(const Key('desktop-doc-order-doc-2')), findsOneWidget);

      // Reorder doc-1 below doc-2 in pending list
      await controller.reorderDocumentsInSection(
        verified: false,
        oldIndex: 0,
        newIndex: 1,
      );
      await tester.pumpAndSettle();

      final pendingAfter = controller.activeBatch!.documents
          .where((d) => !d.verified)
          .toList();
      expect(pendingAfter.map((d) => d.id).toList(), ['doc-2', 'doc-1']);

      // Reverse order via shared swap_vert button in top control bar
      await tester.tap(find.byKey(const Key('desktop-reverse-order-btn')));
      await tester.pumpAndSettle();

      final pendingReversed = controller.activeBatch!.documents
          .where((d) => !d.verified)
          .toList();
      expect(pendingReversed.map((d) => d.id).toList(), ['doc-1', 'doc-2']);
    });

    testWidgets('enforces required fields with * and 待填, blocks Enter when empty, and ignores optional empty fields', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final batchWithEmptyInvoiceNo = Batch(
        id: 'batch-req',
        name: '2026-12-21',
        createdAt: DateTime(2026, 12, 21),
        documents: const [
          InvoiceDocument(
            id: 'req-doc-1',
            invoiceNo: '',
            date: '2026-12-21',
            sellerName: '',
            total: '500',
            note: '',
            verified: false,
          ),
        ],
      );
      final controller = await _createSignedInDesktopController(
        activeBatch: batchWithEmptyInvoiceNo,
      );

      await tester.pumpWidget(
        InvoxApp(
          controller: controller,
          forceDesktop: true,
          autoStartLanServer: false,
        ),
      );
      await tester.pumpAndSettle();

      // invoiceNo is required by default and empty -> shows * and exactly one 待填
      // (optional empty fields like note/subtotal/tax do NOT show 待填)
      expect(find.text(' *'), findsAtLeastNWidgets(2));
      expect(find.text('待填'), findsOneWidget);

      // Pressing Enter when required invoiceNo is empty opens confirmation dialog
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('desktop-missing-required-dialog')),
        findsOneWidget,
      );

      // Cancel keeps invoice pending
      await tester.tap(
        find.byKey(const Key('desktop-missing-required-cancel-btn')),
      );
      await tester.pumpAndSettle();
      expect(controller.activeBatch!.documents.single.verified, isFalse);

      // Pressing Enter again while dialog is focused on 仍要確認 confirms immediately
      await tester.tap(find.byKey(const Key('desktop-confirm-btn')));
      await tester.pumpAndSettle();
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pumpAndSettle();
      expect(controller.activeBatch!.documents.single.verified, isTrue);
    });

    testWidgets('supports Shift + Up/Down arrow keys for range multi-selection', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final controller = await _createSignedInDesktopController(
        activeBatch: _sampleBatch(),
      );

      await tester.pumpWidget(
        InvoxApp(
          controller: controller,
          forceDesktop: true,
          autoStartLanServer: false,
        ),
      );
      await tester.pumpAndSettle();

      // Press Shift + ArrowDown from doc-1 -> selects both doc-1 and doc-2
      await tester.sendKeyDownEvent(LogicalKeyboardKey.shiftLeft);
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.shiftLeft);
      await tester.pumpAndSettle();

      // Move both selected pending docs down to 已確認清單
      await tester.tap(find.byKey(const Key('desktop-move-to-verified-btn')));
      await tester.pumpAndSettle();

      expect(
        controller.activeBatch!.documents.where((d) => !d.verified),
        isEmpty,
      );
      expect(
        controller.activeBatch!.documents.where((d) => d.verified).length,
        3,
      );
    });

    testWidgets('desktop date field supports both manual typing and calendar date picker', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final controller = await _createSignedInDesktopController(
        activeBatch: _sampleBatch(),
      );

      await tester.pumpWidget(
        InvoxApp(
          controller: controller,
          forceDesktop: true,
          autoStartLanServer: false,
        ),
      );
      await tester.pumpAndSettle();

      // Manual typing works
      await tester.enterText(
        find.byKey(const Key('desktop-field-date')),
        '2026-11-05',
      );
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('desktop-field-date')))
            .controller
            ?.text,
        '2026-11-05',
      );

      // Clicking calendar icon opens inline mobile-style wheel picker
      await tester.tap(find.byKey(const Key('desktop-date-picker-btn')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('desktop-wheel-date-picker')),
        findsOneWidget,
      );

      // Drag day wheel up by 1 item (05 -> 06): text field updates immediately in real time
      await tester.drag(
        find.byKey(const Key('desktop-wheel-day')),
        const Offset(0, -50),
      );
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('desktop-field-date')))
            .controller
            ?.text,
        '2026-11-06',
      );

      // Typing a new date in the text field syncs the open wheel immediately (2025-08-14)
      await tester.enterText(
        find.byKey(const Key('desktop-field-date')),
        '2025-08-14',
      );
      await tester.pumpAndSettle();
      expect(find.text('2025年'), findsOneWidget);
      expect(find.text('08月'), findsOneWidget);
      expect(find.text('14日'), findsOneWidget);

      await tester.tap(find.byKey(const Key('desktop-wheel-date-done-btn')));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('desktop-wheel-date-picker')),
        findsNothing,
      );
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('desktop-field-date')))
            .controller
            ?.text,
        '2025-08-14',
      );

      // Pressing ArrowDown inside date field opens the wheel picker focused on Year;
      // ArrowUp/Down adjusts the active column, ArrowLeft/Right switches Year/Month/Day,
      // Enter confirms & closes, and Escape reverts & closes.
      await tester.tap(find.byKey(const Key('desktop-field-date')));
      await tester.pumpAndSettle();
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('desktop-wheel-date-picker')),
        findsOneWidget,
      );

      // Year column focused by default: ArrowDown increments 2025 -> 2026
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('desktop-field-date')))
            .controller
            ?.text,
        '2026-08-14',
      );

      // ArrowRight -> Month column: ArrowUp decrements 08 -> 07
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
      await tester.pumpAndSettle();
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('desktop-field-date')))
            .controller
            ?.text,
        '2026-07-14',
      );

      // ArrowRight -> Day column: ArrowDown increments 14 -> 15
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
      await tester.pumpAndSettle();
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('desktop-field-date')))
            .controller
            ?.text,
        '2026-07-15',
      );

      // ArrowLeft -> back to Month column: ArrowDown increments 07 -> 08
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowLeft);
      await tester.pumpAndSettle();
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('desktop-field-date')))
            .controller
            ?.text,
        '2026-08-15',
      );

      // Enter confirms and closes the wheel picker
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('desktop-wheel-date-picker')), findsNothing);
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('desktop-field-date')))
            .controller
            ?.text,
        '2026-08-15',
      );

      // Reopen via ArrowDown, change year to 2027, then press Escape -> reverts to 2026-08-15 & closes
      await tester.tap(find.byKey(const Key('desktop-field-date')));
      await tester.pumpAndSettle();
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('desktop-wheel-date-picker')),
        findsOneWidget,
      );
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('desktop-field-date')))
            .controller
            ?.text,
        '2027-08-15',
      );
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('desktop-wheel-date-picker')), findsNothing);
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('desktop-field-date')))
            .controller
            ?.text,
        '2026-08-15',
      );
    });

    test('InvoiceDateFormat parses and formats Gregorian and ROC dates', () {
      final dt = DateTime(2026, 4, 15);
      expect(InvoiceDateFormat.isoDash.format(dt), '2026-04-15');
      expect(InvoiceDateFormat.isoSlash.format(dt), '2026/04/15');
      expect(InvoiceDateFormat.compact.format(dt), '20260415');
      expect(InvoiceDateFormat.rocSlash.format(dt), '115/04/15');
      expect(InvoiceDateFormat.rocDash.format(dt), '115-04-15');

      expect(InvoiceDateFormat.tryParse('2026-04-15'), dt);
      expect(InvoiceDateFormat.tryParse('2026/4/15'), dt);
      expect(InvoiceDateFormat.tryParse('20260415'), dt);
      expect(InvoiceDateFormat.tryParse('115/04/15'), dt);
      expect(InvoiceDateFormat.tryParse('115-04-15'), dt);
      expect(InvoiceDateFormat.tryParse('1150415'), dt);
      expect(InvoiceDateFormat.tryParse('not-a-date'), isNull);

      expect(InvoiceDateFormat.rocSlash.formatString('2026-04-15'), '115/04/15');
      expect(InvoiceDateFormat.isoSlash.formatString('115/04/15'), '2026/04/15');
      expect(InvoiceDateFormat.isoDash.formatString(''), '');
    });

    testWidgets(
      'Settings date format selector updates form display and date picker output',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final controller = await _createSignedInDesktopController(
          activeBatch: _sampleBatch(),
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // Open settings dialog and switch date format to ROC slash (YYY/MM/DD)
        await tester.tap(find.byKey(const Key('desktop-settings-btn')));
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('settings-date-format-dropdown')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('民國 YYY/MM/DD (115/12/21)').last);
        await tester.pumpAndSettle();

        expect(controller.dateFormat, InvoiceDateFormat.rocSlash);

        // Close settings dialog
        await tester.tap(find.byKey(const Key('desktop-settings-close-btn')));
        await tester.pumpAndSettle();

        // Form date field reformatted immediately to ROC slash
        expect(
          tester
              .widget<TextField>(find.byKey(const Key('desktop-field-date')))
              .controller
              ?.text,
          '115/12/19',
        );

        // Wheel date picker parses ROC date, shows ROC year, and writes back in ROC slash format
        await tester.tap(find.byKey(const Key('desktop-date-picker-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('desktop-wheel-date-picker')),
          findsOneWidget,
        );
        expect(find.text('民國年 / 月 / 日'), findsOneWidget);
        expect(find.text('民國 115年'), findsOneWidget);

        await tester.drag(
          find.byKey(const Key('desktop-wheel-day')),
          const Offset(0, -50),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-wheel-date-done-btn')));
        await tester.pumpAndSettle();

        expect(
          tester
              .widget<TextField>(find.byKey(const Key('desktop-field-date')))
              .controller
              ?.text,
          '115/12/20',
        );
      },
    );

    testWidgets(
      'pressing Tab once moves focus directly to the next input field and Shift+Tab moves back',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final controller = await _createSignedInDesktopController(
          activeBatch: _sampleBatch(),
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        bool isFocused(String fieldKey) {
          final tf = tester.widget<TextField>(
            find.byKey(Key('desktop-field-$fieldKey')),
          );
          return tf.focusNode?.hasFocus ?? false;
        }

        // Focus Date field
        await tester.tap(find.byKey(const Key('desktop-field-date')));
        await tester.pumpAndSettle();
        expect(isFocused(StandardFieldKeys.date), isTrue);

        // Clicking an invoice in sidebar clears input focus; pressing Tab focuses the first field
        await tester.tap(find.byKey(const Key('desktop-doc-tile-doc-1')));
        await tester.pumpAndSettle();
        expect(isFocused(StandardFieldKeys.date), isFalse);

        await tester.sendKeyEvent(LogicalKeyboardKey.tab);
        await tester.pumpAndSettle();
        expect(isFocused(StandardFieldKeys.date), isTrue);

        // Single Tab -> Invoice No (skips calendar button & sidebar)
        await tester.sendKeyEvent(LogicalKeyboardKey.tab);
        await tester.pumpAndSettle();
        expect(isFocused(StandardFieldKeys.invoiceNo), isTrue);

        // Single Tab -> Seller Tax ID
        await tester.sendKeyEvent(LogicalKeyboardKey.tab);
        await tester.pumpAndSettle();
        expect(isFocused(StandardFieldKeys.sellerTaxId), isTrue);

        // Single Tab -> Subtotal
        await tester.sendKeyEvent(LogicalKeyboardKey.tab);
        await tester.pumpAndSettle();
        expect(isFocused(StandardFieldKeys.subtotal), isTrue);

        // Shift+Tab -> back to Seller Tax ID in one press
        await tester.sendKeyDownEvent(LogicalKeyboardKey.shiftLeft);
        await tester.sendKeyEvent(LogicalKeyboardKey.tab);
        await tester.sendKeyUpEvent(LogicalKeyboardKey.shiftLeft);
        await tester.pumpAndSettle();
        expect(isFocused(StandardFieldKeys.sellerTaxId), isTrue);
      },
    );

    testWidgets(
      'pressing Enter inside a text field exits editing first; a second Enter confirms and advances',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final controller = await _createSignedInDesktopController(
          activeBatch: _sampleBatch(),
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // Focus sellerTaxId field and type an edit
        await tester.tap(find.byKey(const Key('desktop-field-sellerTaxId')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('desktop-field-sellerTaxId')),
          '87654321',
        );
        await tester.pumpAndSettle();

        final taxIdField = tester.widget<TextField>(
          find.byKey(const Key('desktop-field-sellerTaxId')),
        );
        expect(taxIdField.focusNode?.hasFocus, isTrue);

        // 1st Enter: exits text field editing, does NOT confirm yet
        await tester.sendKeyEvent(LogicalKeyboardKey.enter);
        await tester.pumpAndSettle();

        expect(taxIdField.focusNode?.hasFocus, isFalse);
        expect(
          controller.activeBatch!.documents
              .firstWhere((d) => d.id == 'doc-1')
              .verified,
          isFalse,
        );

        // 2nd Enter (outside input): confirms and advances to doc-2
        await tester.sendKeyEvent(LogicalKeyboardKey.enter);
        await tester.pumpAndSettle();

        final doc1 = controller.activeBatch!.documents.firstWhere(
          (d) => d.id == 'doc-1',
        );
        expect(doc1.verified, isTrue);
        expect(doc1.sellerTaxId, '87654321');
        expect(
          tester
              .widget<TextField>(
                find.byKey(const Key('desktop-field-invoiceNo')),
              )
              .controller
              ?.text,
          'CD-77310924',
        );
      },
    );

    testWidgets(
      'pressing Escape while editing a field reverts to its previous value and exits input; verified list has scan-order toggle',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final controller = await _createSignedInDesktopController(
          activeBatch: _sampleBatch(),
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // Shared control bar scan-order toggle shows badges on both pending and verified lists
        final scanOrderToggle = find.byKey(
          const Key('desktop-toggle-scan-order-btn'),
        );
        expect(scanOrderToggle, findsOneWidget);
        await tester.tap(scanOrderToggle);
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-order-doc-3')), findsOneWidget);

        final fieldFinder = find.byKey(const Key('desktop-field-invoiceNo'));
        expect(
          tester.widget<TextField>(fieldFinder).controller?.text,
          'AB-48291035',
        );

        // Enter field, modify halfway, then press Escape -> reverts to AB-12345678
        await tester.tap(fieldFinder);
        await tester.pumpAndSettle();
        await tester.enterText(fieldFinder, 'ZZ-9999');
        await tester.pumpAndSettle();
        expect(
          tester.widget<TextField>(fieldFinder).controller?.text,
          'ZZ-9999',
        );

        await tester.sendKeyEvent(LogicalKeyboardKey.escape);
        await tester.pumpAndSettle();

        final tf = tester.widget<TextField>(fieldFinder);
        expect(tf.controller?.text, 'AB-48291035');
        expect(tf.focusNode?.hasFocus, isFalse);
      },
    );

    testWidgets(
      'zooms around viewport center and supports OCR toggle, double-click select, handle adjust, right-click assign, and right-drag pan',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final ocrDoc = InvoiceDocument(
          id: 'doc-ocr',
          invoiceNo: 'AB-48291035',
          date: '2026-12-19',
          sellerName: '統一超商',
          sellerTaxId: '22555003',
          subtotal: '100',
          tax: '5',
          total: '105',
          recognitionSource: 'ocr',
          rawOcrBlocks: const [
            OcrOverlayBox(
              text: 'ZX-88776655',
              left: 0.1,
              top: 0.2,
              width: 0.8,
              height: 0.22,
            ),
            OcrOverlayBox(
              text: '總計 999',
              left: 0.1,
              top: 0.55,
              width: 0.8,
              height: 0.09,
            ),
          ],
        );

        final controller = await _createSignedInDesktopController(
          activeBatch: Batch(
            id: 'batch-ocr',
            name: '2026-12-21',
            createdAt: DateTime(2026, 12, 21),
            documents: [ocrDoc],
          ),
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // 1. Center-anchored zoom: zooming in sets negative translation proportional to viewport center
        final ivFinder = find.byKey(
          const Key('desktop-invoice-interactive-viewer'),
        );
        final ivRect = tester.getRect(ivFinder);
        await tester.tap(find.byKey(const Key('desktop-zoom-in-btn')));
        await tester.pumpAndSettle();
        final iv = tester.widget<InteractiveViewer>(ivFinder);
        final m = iv.transformationController!.value;
        expect(m.getMaxScaleOnAxis(), closeTo(1.2, 0.01));
        expect(m.storage[12], closeTo(-ivRect.width * 0.1, 1.5));
        expect(m.storage[13], closeTo(-ivRect.height * 0.1, 1.5));

        // Reset zoom before OCR interaction
        await tester.tap(find.byKey(const Key('desktop-reset-view-btn')));
        await tester.pumpAndSettle();

        // Zoom percentage label is removed; OCR toggle sits right of source badge
        expect(find.byKey(const Key('desktop-zoom-label')), findsNothing);
        final badgeRect = tester.getRect(
          find.byKey(const Key('desktop-source-badge')),
        );
        final ocrBtnRect = tester.getRect(
          find.byKey(const Key('desktop-ocr-toggle-btn')),
        );
        expect(ocrBtnRect.left, greaterThan(badgeRect.right));

        // 2. Toggle OCR mode ON
        await tester.tap(find.byKey(const Key('desktop-ocr-toggle-btn')));
        await tester.pumpAndSettle();
        final canvasFinder = find.byKey(
          const Key('desktop-ocr-overlay-canvas'),
        );
        expect(canvasFinder, findsOneWidget);

        // 2b. Fluid cross-line drag from tall block 1 into shorter block 2 adapts handle heights
        final canvasRect = tester.getRect(canvasFinder);
        final block1Start = Offset(
          canvasRect.left + canvasRect.width * 0.12,
          canvasRect.top + canvasRect.height * 0.31,
        );
        final block2End = Offset(
          canvasRect.left + canvasRect.width * 0.88,
          canvasRect.top + canvasRect.height * 0.59,
        );
        final sweep = await tester.startGesture(
          block1Start,
          buttons: kPrimaryMouseButton,
        );
        await sweep.moveTo(block2End);
        await sweep.up();
        await tester.pumpAndSettle();

        final startHandleSize = tester.getSize(
          find.byKey(const Key('desktop-ocr-start-handle')),
        );
        final endHandleSize = tester.getSize(
          find.byKey(const Key('desktop-ocr-end-handle')),
        );
        expect(startHandleSize.height, greaterThan(endHandleSize.height));

        // 3. Left double-click on first OCR block ('ZX-88776655') selects it and shows start/end handles
        final block1Center = Offset(
          canvasRect.left + canvasRect.width * 0.5,
          canvasRect.top + canvasRect.height * 0.31,
        );
        final g1 = await tester.startGesture(
          block1Center,
          buttons: kPrimaryMouseButton,
        );
        await g1.up();
        await tester.pump(const Duration(milliseconds: 50));
        final g2 = await tester.startGesture(
          block1Center,
          buttons: kPrimaryMouseButton,
        );
        await g2.up();
        await tester.pumpAndSettle();

        expect(
          find.byKey(const Key('desktop-ocr-start-handle')),
          findsOneWidget,
        );
        expect(find.byKey(const Key('desktop-ocr-end-handle')), findsOneWidget);

        // 4. Right-click (no drag) opens context menu with 複製文字 and field assignment options
        final rClick = await tester.startGesture(
          block1Center,
          buttons: kSecondaryMouseButton,
        );
        await rClick.up();
        await tester.pumpAndSettle();

        expect(find.text('複製文字'), findsOneWidget);
        expect(
          find.byKey(const Key('desktop-ocr-assign-invoiceNo')),
          findsOneWidget,
        );

        // Assign selected text to 發票號碼 field
        await tester.tap(find.byKey(const Key('desktop-ocr-assign-invoiceNo')));
        await tester.pumpAndSettle();
        expect(
          tester
              .widget<TextField>(
                find.byKey(const Key('desktop-field-invoiceNo')),
              )
              .controller
              ?.text,
          'ZX-88776655',
        );

        // 5. Right-drag pans the photo without opening context menu
        final beforeTx = iv.transformationController!.value.storage[12];
        final rDrag = await tester.startGesture(
          block1Center,
          buttons: kSecondaryMouseButton,
        );
        await rDrag.moveBy(const Offset(40, 20));
        await rDrag.up();
        await tester.pumpAndSettle();

        expect(
          iv.transformationController!.value.storage[12],
          closeTo(beforeTx + 40, 2.0),
        );
        expect(find.text('複製文字'), findsNothing);
      },
    );

    testWidgets(
      'Batch Manager supports multi-select export to single Google Sheet with per-batch tabs, PDF export, and history batch deletion',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final hist1 = Batch(
          id: 'hist-1',
          name: '2026-12-10 差旅',
          createdAt: DateTime(2026, 12, 10),
          isArchived: true,
          documents: const [
            InvoiceDocument(
              id: 'h1-doc',
              invoiceNo: 'AA-11111111',
              date: '2026-12-10',
              sellerName: '高鐵',
              total: '1490',
              verified: true,
            ),
          ],
        );
        final hist2 = Batch(
          id: 'hist-2',
          name: '2026-12-11 辦公',
          createdAt: DateTime(2026, 12, 11),
          isArchived: true,
          documents: const [
            InvoiceDocument(
              id: 'h2-doc',
              invoiceNo: 'BB-22222222',
              date: '2026-12-11',
              sellerName: '文具行',
              total: '350',
              verified: true,
            ),
          ],
        );

        final store = InMemoryLocalBatchStore()..activeBatch = _sampleBatch();
        await store.saveHistoryBatch(hist1);
        await store.saveHistoryBatch(hist2);

        final transport = LocalDemoGoogleSheetsTransport();
        final sheetsService = GoogleSheetsService(
          accessTokenProvider: () async => 'demo-token',
          transport: transport,
        );
        final shareService = FakeShareService();

        final controller = InvoxAppController(
          authClient: FakeGoogleAuthClient(
            initialUser: const GoogleUser(
              id: 'u1',
              email: 'alice@example.com',
              displayName: 'Alice',
            ),
          ),
          batchStore: store,
          sheetsService: sheetsService,
          shareService: shareService,
          clock: FixedClock(DateTime(2026, 12, 20)),
        );
        await controller.initialize();

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // Open Batch Manager dialog
        await tester.tap(find.byKey(const Key('desktop-batch-manager-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('desktop-batch-manager-dialog')),
          findsOneWidget,
        );

        // Only 作業中 badge is shown (no 歷史 badge)
        expect(find.text('作業中'), findsOneWidget);
        expect(find.text('歷史'), findsNothing);

        // Clicking checkbox toggles selection ON and OFF cleanly
        await tester.tap(find.byKey(const Key('batch-manager-check-hist-1')));
        await tester.pumpAndSettle();
        expect(find.text('已選取 1 個批次'), findsOneWidget);
        await tester.tap(find.byKey(const Key('batch-manager-check-hist-1')));
        await tester.pumpAndSettle();
        expect(find.text('已選取 1 個批次'), findsNothing);

        // Clicking batch name enters inline rename without selecting the row
        await tester.tap(find.byKey(const Key('batch-manager-name-hist-1')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('batch-manager-rename-input-hist-1')),
          '2026-12-10 差旅（已改名）',
        );
        await tester.tap(
          find.byKey(const Key('batch-manager-rename-confirm-btn')),
        );
        await tester.pumpAndSettle();
        expect(find.text('2026-12-10 差旅（已改名）'), findsOneWidget);
        expect(find.text('已選取 1 個批次'), findsNothing);

        // Rename back so subsequent tab-name expectation stays clean
        await tester.tap(find.byKey(const Key('batch-manager-name-hist-1')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('batch-manager-rename-input-hist-1')),
          '2026-12-10 差旅',
        );
        await tester.tap(
          find.byKey(const Key('batch-manager-rename-confirm-btn')),
        );
        await tester.pumpAndSettle();

        // Drag-select checkboxes across both history batches
        final h1Center = tester.getCenter(
          find.byKey(const Key('batch-manager-check-hist-1')),
        );
        final h2Center = tester.getCenter(
          find.byKey(const Key('batch-manager-check-hist-2')),
        );
        final drag = await tester.startGesture(h1Center);
        await tester.pump();
        await drag.moveTo(h2Center);
        await tester.pump();
        await drag.up();
        await tester.pumpAndSettle();
        expect(find.text('已選取 2 個批次'), findsOneWidget);

        // 1. Export both selected batches to 1 Google Sheet with 2 tabs
        await tester.tap(
          find.byKey(const Key('batch-manager-export-sheets-btn')),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('batch-manager-sheets-name-dialog')),
          findsOneWidget,
        );
        await tester.enterText(
          find.byKey(const Key('batch-manager-sheets-title-input')),
          '十二月彙總報帳',
        );
        await tester.tap(
          find.byKey(const Key('batch-manager-sheets-confirm-btn')),
        );
        await tester.pumpAndSettle();

        final sheets = await sheetsService.listAccessibleSpreadsheets();
        final exportedSheet = sheets.firstWhere(
          (s) => s.spreadsheetTitle == '十二月彙總報帳',
        );
        final tabs = await sheetsService.listSheetTabs(
          exportedSheet.spreadsheetId,
        );
        expect(tabs, unorderedEquals(['2026-12-10 差旅', '2026-12-11 辦公']));

        final tab1Rows = transport.rowsOf(
          exportedSheet.spreadsheetId,
          '2026-12-10 差旅',
        );
        final tab2Rows = transport.rowsOf(
          exportedSheet.spreadsheetId,
          '2026-12-11 辦公',
        );
        expect(tab1Rows.length, 2); // header + 1 invoice
        expect(tab1Rows[1], contains('AA-11111111'));
        expect(tab2Rows.length, 2); // header + 1 invoice
        expect(tab2Rows[1], contains('BB-22222222'));

        // 2. Export PDF for selected batches -> merged into 1 single PDF
        await tester.tap(find.byKey(const Key('batch-manager-export-pdf-btn')));
        await tester.pumpAndSettle();
        expect(shareService.requests.length, 1);

        // 3. Delete selected history batches
        await tester.tap(find.byKey(const Key('batch-manager-delete-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('batch-manager-delete-confirm-dialog')),
          findsOneWidget,
        );
        await tester.tap(
          find.byKey(const Key('batch-manager-delete-confirm-btn')),
        );
        await tester.pumpAndSettle();

        expect(controller.historyBatches, isEmpty);
        expect(controller.activeBatch?.id, 'batch-1');
      },
    );

    test(
      'Google Sheets sync inserts rows by scanOrder after existing rows and deletes row on unverify with row-index shift',
      () async {
        final transport = LocalDemoGoogleSheetsTransport();
        final sheetsService = GoogleSheetsService(
          accessTokenProvider: () async => 'demo-token',
          transport: transport,
        );
        final doc1 = const InvoiceDocument(
          id: 's-1',
          invoiceNo: 'AA-10000001',
          date: '2026-12-20',
          sellerName: '店家一',
          total: '100',
          scanOrder: 1,
        );
        final doc2 = const InvoiceDocument(
          id: 's-2',
          invoiceNo: 'BB-20000002',
          date: '2026-12-20',
          sellerName: '店家二',
          total: '200',
          scanOrder: 2,
        );
        final doc3 = const InvoiceDocument(
          id: 's-3',
          invoiceNo: 'CC-30000003',
          date: '2026-12-20',
          sellerName: '店家三',
          total: '300',
          scanOrder: 3,
        );

        final store = InMemoryLocalBatchStore()
          ..activeBatch = Batch(
            id: 'batch-order',
            name: '2026-12-20',
            createdAt: DateTime(2026, 12, 20),
            documents: [doc1, doc2, doc3],
          );

        final controller = InvoxAppController(
          authClient: FakeGoogleAuthClient(
            initialUser: const GoogleUser(
              id: 'u1',
              email: 'alice@example.com',
              displayName: 'Alice',
            ),
          ),
          batchStore: store,
          sheetsService: sheetsService,
          shareService: FakeShareService(),
          clock: FixedClock(DateTime(2026, 12, 20)),
        );
        await controller.initialize();
        final target = await controller.createSpreadsheet(
          title: '掃描順序測試',
          tabName: '12月',
        );

        // Seed a pre-existing row in the sheet (Row 2) before this batch starts
        await sheetsService.appendDocumentRow(
          target: target,
          schema: controller.fieldSchema,
          document: const InvoiceDocument(
            id: 'old-0',
            invoiceNo: 'OLD-00000000',
            date: '2026-12-01',
            sellerName: '舊資料',
            total: '50',
          ),
        );

        // Confirm OUT OF ORDER: doc3 (order 3) -> doc1 (order 1) -> doc2 (order 2)
        await controller.setDocumentVerified('s-3', true);
        await controller.setDocumentVerified('s-1', true);
        await controller.setDocumentVerified('s-2', true);

        List<String> sheetInvoiceNos() {
          final rows = transport.rowsOf(
            target.spreadsheetId,
            target.sheetTabName,
          );
          final noCol = rows.first.indexOf('發票號碼');
          return [for (final r in rows.skip(1)) r[noCol]];
        }

        // Appended after OLD-00000000 and strictly sorted by scanOrder (1, 2, 3)
        expect(sheetInvoiceNos(), [
          'OLD-00000000',
          'AA-10000001',
          'BB-20000002',
          'CC-30000003',
        ]);

        // Unverify doc2 -> deletes its row from Google Sheet & shifts doc3 rowIndex up by 1
        await controller.setDocumentVerified('s-2', false);
        expect(sheetInvoiceNos(), [
          'OLD-00000000',
          'AA-10000001',
          'CC-30000003',
        ]);
        final d2AfterUnverify = controller.activeBatch!.documents.firstWhere(
          (d) => d.id == 's-2',
        );
        final d3AfterUnverify = controller.activeBatch!.documents.firstWhere(
          (d) => d.id == 's-3',
        );
        expect(d2AfterUnverify.verified, isFalse);
        expect(d2AfterUnverify.synced, isFalse);
        expect(d2AfterUnverify.sheetRowIndex, isNull);
        expect(d3AfterUnverify.sheetRowIndex, 4); // Row 1 header, 2 OLD, 3 doc1, 4 doc3

        // Dragging s-3 above s-1 updates scanOrder slots; verifying out of order writes in the new order
        await controller.setDocumentVerified('s-1', false);
        await controller.setDocumentVerified('s-2', false);
        await controller.setDocumentVerified('s-3', false);
        expect(sheetInvoiceNos(), ['OLD-00000000']);

        // Move s-3 (index 2) to index 0 -> new order: [s-3 (1), s-1 (2), s-2 (3)]
        await controller.reorderDocumentsInSection(
          verified: false,
          oldIndex: 2,
          newIndex: 0,
        );
        expect(
          controller.activeBatch!.documents
              .map((d) => '${d.id}:${d.scanOrder}')
              .toList(),
          ['s-3:1', 's-1:2', 's-2:3'],
        );

        // Confirm s-2 first, then s-3 -> Sheet inserts s-3 before s-2!
        await controller.setDocumentVerified('s-2', true);
        await controller.setDocumentVerified('s-3', true);
        expect(sheetInvoiceNos(), [
          'OLD-00000000',
          'CC-30000003',
          'BB-20000002',
        ]);
      },
    );

    testWidgets(
      'Google Sheets dialog lets user edit worksheet tab name on create and switch or add tabs on existing sheet',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final controller = await _createSignedInDesktopController(
          activeBatch: _sampleBatch(),
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // Open Google Sheets manager dialog
        await tester.tap(find.byKey(const Key('desktop-sheets-btn')));
        await tester.pumpAndSettle();

        // Open create form -> worksheet tab defaults to 發票紀錄 and is editable
        await tester.tap(find.byKey(const Key('create-invox-sheet-btn')));
        await tester.pumpAndSettle();
        final tabInput = find.byKey(const Key('create-sheet-tab-input'));
        expect(tabInput, findsOneWidget);
        expect(tester.widget<TextField>(tabInput).controller?.text, '發票紀錄');

        await tester.enterText(
          find.byKey(const Key('create-sheet-name-input')),
          '2026 專案報帳',
        );
        await tester.enterText(tabInput, 'Q4差旅');
        await tester.tap(find.byKey(const Key('confirm-create-sheet-btn')));
        await tester.pumpAndSettle();

        expect(controller.sheetTarget?.spreadsheetTitle, '2026 專案報帳');
        expect(controller.sheetTarget?.sheetTabName, 'Q4差旅');

        // Reopen dialog -> switch to existing spreadsheet and add a new worksheet tab
        await tester.tap(find.byKey(const Key('desktop-sheets-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('toggle-existing-sheets-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('2026_公司報帳').first);
        await tester.pumpAndSettle();

        expect(find.text('12月'), findsOneWidget);
        expect(find.text('11月'), findsOneWidget);

        await tester.tap(find.byKey(const Key('add-tab-btn-demo-sheet-1')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('add-tab-dialog-input')),
          '01月補報',
        );
        await tester.tap(find.byKey(const Key('add-tab-dialog-confirm-btn')));
        await tester.pumpAndSettle();

        expect(find.text('01月補報'), findsOneWidget);
        await tester.tap(find.byKey(const Key('tab-chip-01月補報')));
        await tester.pumpAndSettle();

        expect(controller.sheetTarget?.spreadsheetTitle, '2026_公司報帳');
        expect(controller.sheetTarget?.sheetTabName, '01月補報');
        // Dialog stays open so user can verify updated linked card
        expect(find.byKey(const Key('google-sheets-manager-dialog')), findsOneWidget);
        expect(find.text('檔名：2026_公司報帳'), findsOneWidget);
        expect(find.text('工作表：01月補報'), findsOneWidget);
      },
    );

    testWidgets(
      'sort-by-date button sorts invoices chronologically (including ROC dates) and updates scanOrder; LAN server syncs full desktop list to paired mobile',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final batch = Batch(
          id: 'b-date-sort',
          name: '日期排序測試',
          createdAt: DateTime(2026, 12, 20),
          documents: const [
            InvoiceDocument(
              id: 'd-late',
              invoiceNo: 'CC-33333333',
              date: '2026-12-25',
              sellerName: '晚',
              total: '300',
              recognitionSource: 'qr',
              scanOrder: 1,
            ),
            InvoiceDocument(
              id: 'd-early',
              invoiceNo: 'AA-11111111',
              date: '115/12/05',
              sellerName: '早',
              total: '100',
              recognitionSource: 'qr',
              scanOrder: 2,
            ),
            InvoiceDocument(
              id: 'd-mid',
              invoiceNo: 'BB-22222222',
              date: '2026-12-12',
              sellerName: '中',
              total: '200',
              note: '餐費',
              recognitionSource: 'ocr',
              scanOrder: 3,
            ),
          ],
        );

        final controller = await _createSignedInDesktopController(
          activeBatch: batch,
        );
        final lanServer = LanPairingServer();
        addTearDown(lanServer.dispose);

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            lanPairingServer: lanServer,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // Sort by date via shared Sort control bar (no redundant header date-sort icons)
        expect(
          find.byKey(const Key('desktop-sort-date-pending-btn')),
          findsNothing,
        );
        expect(
          find.byKey(const Key('desktop-sort-date-verified-btn')),
          findsNothing,
        );
        await tester.tap(find.byKey(const Key('desktop-sidebar-sort-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-sort-date-asc')));
        await tester.pumpAndSettle();

        final sorted = controller.activeBatch!.documents;
        expect(
          sorted.map((d) => '${d.id}:${d.scanOrder}').toList(),
          ['d-early:1', 'd-mid:2', 'd-late:3'],
        );

        // Test sidebar expand/collapse toggles
        await tester.tap(find.byKey(const Key('desktop-expand-pending-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('desktop-pending-reorder-list')),
          findsOneWidget,
        );
        expect(find.text('尚無已確認單據'), findsNothing);
        expect(find.text('已確認清單'), findsOneWidget);

        // Expand verified list -> hides pending body, keeps pending header
        await tester.tap(find.byKey(const Key('desktop-expand-verified-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('desktop-pending-reorder-list')),
          findsNothing,
        );
        expect(find.text('待確認佇列'), findsOneWidget);
        expect(find.text('尚無已確認單據'), findsOneWidget);

        // Tap again -> restores 50/50 split
        await tester.tap(find.byKey(const Key('desktop-expand-verified-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('desktop-pending-reorder-list')),
          findsOneWidget,
        );
        expect(find.text('尚無已確認單據'), findsOneWidget);

        // Test shared Sort & Filter control bar above 待確認佇列
        expect(
          find.byKey(const Key('desktop-sidebar-control-bar')),
          findsOneWidget,
        );
        await tester.tap(find.byKey(const Key('desktop-sidebar-sort-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-sort-amount-desc')));
        await tester.pumpAndSettle();
        expect(
          controller.activeBatch!.documents.map((d) => d.id).toList(),
          ['d-late', 'd-mid', 'd-early'],
        );

        // Verify control bar left-to-right order: ScanOrder -> Reverse -> Sort -> Filter -> Search
        final scanOrderX = tester
            .getTopLeft(find.byKey(const Key('desktop-toggle-scan-order-btn')))
            .dx;
        final reverseX = tester
            .getTopLeft(find.byKey(const Key('desktop-reverse-order-btn')))
            .dx;
        final sortX = tester
            .getTopLeft(find.byKey(const Key('desktop-sidebar-sort-btn')))
            .dx;
        final filterX = tester
            .getTopLeft(find.byKey(const Key('desktop-sidebar-filter-btn')))
            .dx;
        final searchX = tester
            .getTopLeft(find.byKey(const Key('desktop-sidebar-search-btn')))
            .dx;
        expect(scanOrderX, lessThan(reverseX));
        expect(reverseX, lessThan(sortX));
        expect(sortX, lessThan(filterX));
        expect(filterX, lessThan(searchX));

        // Search input is hidden until magnifying glass icon is clicked
        expect(
          find.byKey(const Key('desktop-sidebar-filter-input')),
          findsNothing,
        );
        await tester.tap(find.byKey(const Key('desktop-sidebar-search-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('desktop-sidebar-filter-input')),
          findsOneWidget,
        );
        await tester.enterText(
          find.byKey(const Key('desktop-sidebar-filter-input')),
          'BB-22222222',
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-tile-d-mid')), findsOneWidget);
        expect(find.byKey(const Key('desktop-doc-tile-d-early')), findsNothing);

        // Open Filter panel (separate from search input): 快速篩選 at top (no 全部 chip), ＋ 新增篩選條件 below
        await tester.tap(find.byKey(const Key('desktop-sidebar-filter-btn')));
        await tester.pumpAndSettle();
        expect(find.text('快速篩選'), findsOneWidget);
        expect(find.text('全部'), findsNothing);
        expect(find.byKey(const Key('desktop-filter-add-rule-btn')), findsOneWidget);
        expect(find.text('清除篩選'), findsOneWidget);

        await tester.tap(
          find.byKey(const Key('desktop-sidebar-filter-clear-btn')),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-tile-d-early')), findsOneWidget);

        // Quick filter chips are single-select and toggleable (tapping active chip clears it back to all)
        await tester.tap(find.byKey(const Key('desktop-filter-chip-ocr')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-tile-d-mid')), findsOneWidget);
        expect(find.byKey(const Key('desktop-doc-tile-d-early')), findsNothing);

        // Switching to QR Code replaces OCR (single-select)
        await tester.tap(find.byKey(const Key('desktop-filter-chip-qrCode')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-tile-d-mid')), findsNothing);
        expect(find.byKey(const Key('desktop-doc-tile-d-early')), findsOneWidget);
        expect(find.byKey(const Key('desktop-doc-tile-d-late')), findsOneWidget);

        // Tapping QR Code again toggles it OFF -> shows all items
        await tester.tap(find.byKey(const Key('desktop-filter-chip-qrCode')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-tile-d-mid')), findsOneWidget);
        expect(find.byKey(const Key('desktop-doc-tile-d-early')), findsOneWidget);

        // Condition builder: click ＋ 新增篩選條件 -> Date 介於 (between 2026-12-10 and 2026-12-20 -> only d-mid 2026-12-12)
        await tester.tap(find.byKey(const Key('desktop-filter-add-rule-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-filter-rule-op-0')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('介於').last);
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('desktop-filter-rule-value-0')),
          '2026-12-10',
        );
        await tester.enterText(
          find.byKey(const Key('desktop-filter-rule-value2-0')),
          '2026-12-20',
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-tile-d-mid')), findsOneWidget);
        expect(find.byKey(const Key('desktop-doc-tile-d-early')), findsNothing);
        expect(find.byKey(const Key('desktop-doc-tile-d-late')), findsNothing);

        // Switch rule 0 field to 總計金額 -> 大於 150 -> shows d-mid (200) and d-late (300)
        await tester.tap(find.byKey(const Key('desktop-filter-rule-field-0')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('總計金額').last);
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('desktop-filter-rule-value-0')),
          '150',
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-tile-d-early')), findsNothing);
        expect(find.byKey(const Key('desktop-doc-tile-d-mid')), findsOneWidget);
        expect(find.byKey(const Key('desktop-doc-tile-d-late')), findsOneWidget);

        // Switch rule 0 field to 備註 -> default 未填 hides d-mid ('餐費'), 已填 shows only d-mid
        await tester.tap(find.byKey(const Key('desktop-filter-rule-field-0')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('備註').last);
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-tile-d-mid')), findsNothing);
        expect(find.byKey(const Key('desktop-doc-tile-d-early')), findsOneWidget);

        await tester.tap(find.byKey(const Key('desktop-filter-rule-op-0')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('已填').last);
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-tile-d-mid')), findsOneWidget);
        expect(find.byKey(const Key('desktop-doc-tile-d-early')), findsNothing);

        // Clear filter
        await tester.tap(
          find.byKey(const Key('desktop-sidebar-filter-clear-btn')),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-tile-d-early')), findsOneWidget);
        expect(find.byKey(const Key('desktop-doc-tile-d-mid')), findsOneWidget);

        // Selecting dateAsc marks Sort active; manual reorder breaking date order resets Sort to manual
        await tester.tap(find.byKey(const Key('desktop-sidebar-sort-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-sort-date-asc')));
        await tester.pumpAndSettle();
        expect(find.text('Sort ↑'), findsOneWidget);

        // Invoke ReorderableListView.onReorderItem to move d-late (index 2) to index 0 -> prompts dialog
        final reorderList = tester.widget<ReorderableListView>(
          find.byKey(const Key('desktop-pending-reorder-list')),
        );
        reorderList.onReorderItem!(2, 0);
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('desktop-sort-violation-dialog')),
          findsOneWidget,
        );

        // Choosing 取消 keeps dateAsc active and cancels the move
        await tester.tap(
          find.byKey(const Key('desktop-sort-violation-cancel-btn')),
        );
        await tester.pumpAndSettle();
        expect(find.text('Sort ↑'), findsOneWidget);
        expect(
          controller.activeBatch!.documents.map((d) => d.id).toList(),
          ['d-early', 'd-mid', 'd-late'],
        );

        // Trigger again and choose 取消排序 -> clears Sort and applies the move
        reorderList.onReorderItem!(2, 0);
        await tester.pumpAndSettle();
        await tester.tap(
          find.byKey(const Key('desktop-sort-violation-confirm-btn')),
        );
        await tester.pumpAndSettle();
        expect(find.text('Sort'), findsOneWidget);
        expect(
          controller.activeBatch!.documents.map((d) => d.id).toList(),
          ['d-late', 'd-early', 'd-mid'],
        );

        // Restore amount_desc so subsequent LAN check matches ['d-late', 'd-mid', 'd-early']
        await tester.tap(find.byKey(const Key('desktop-sidebar-sort-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-sort-amount-desc')));
        await tester.pumpAndSettle();

        // Start loopback LAN server and connect mobile client inside runAsync -> mirrors full desktop list
        await tester.runAsync(() async {
          final info = await lanServer.start();
          final client = LanPairingClient();
          try {
            await client.connect(
              LanPairingInfo(
                host: '127.0.0.1',
                port: info.port,
                token: info.token,
              ),
            );
            for (var i = 0; i < 40 && client.sentDocuments.length < 3; i++) {
              await Future<void>.delayed(const Duration(milliseconds: 25));
            }
            expect(client.batchName, '日期排序測試');
            expect(
              client.sentDocuments.map((d) => d.id).toList(),
              ['d-late', 'd-mid', 'd-early'],
            );
          } finally {
            client.dispose();
            await lanServer.stop();
          }
        });
      },
    );

    testWidgets(
      'hides inline delete X button and supports single and multi-select right-click delete with confirmation',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final batch = Batch(
          id: 'b-ctx-delete',
          name: '右鍵刪除測試',
          createdAt: DateTime(2026, 12, 21),
          documents: const [
            InvoiceDocument(
              id: 'doc-a',
              invoiceNo: 'AA-11111111',
              date: '2026-12-21',
              sellerName: '商店 A',
              total: '100',
              scanOrder: 1,
            ),
            InvoiceDocument(
              id: 'doc-b',
              invoiceNo: 'BB-22222222',
              date: '2026-12-21',
              sellerName: '商店 B',
              total: '200',
              scanOrder: 2,
            ),
            InvoiceDocument(
              id: 'doc-c',
              invoiceNo: 'CC-33333333',
              date: '2026-12-21',
              sellerName: '商店 C',
              total: '300',
              verified: true,
              scanOrder: 3,
            ),
          ],
        );

        final controller = await _createSignedInDesktopController(
          activeBatch: batch,
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // Inline X delete button is no longer shown on any tile
        expect(find.byKey(const Key('desktop-doc-delete-doc-a')), findsNothing);
        expect(find.byKey(const Key('desktop-doc-delete-doc-c')), findsNothing);

        // Single right-click on verified item -> shows context menu -> confirm dialog -> deletes doc-c
        await tester.tap(
          find.byKey(const Key('desktop-doc-tile-doc-c')),
          buttons: kSecondaryMouseButton,
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('desktop-doc-context-delete')),
          findsOneWidget,
        );
        expect(find.text('刪除發票'), findsOneWidget);

        await tester.tap(find.byKey(const Key('desktop-doc-context-delete')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-delete-doc-dialog')), findsOneWidget);
        await tester.tap(
          find.byKey(const Key('desktop-delete-doc-confirm-btn')),
        );
        await tester.pumpAndSettle();
        expect(
          controller.activeBatch!.documents.map((d) => d.id).toList(),
          ['doc-a', 'doc-b'],
        );

        // Multi-select pending items via Select All -> right-click shows batch delete -> confirm deletes both
        await tester.tap(
          find.byKey(const Key('desktop-select-all-pending-btn')),
        );
        await tester.pumpAndSettle();
        await tester.tap(
          find.byKey(const Key('desktop-doc-tile-doc-a')),
          buttons: kSecondaryMouseButton,
        );
        await tester.pumpAndSettle();
        expect(find.text('刪除已選取的 2 筆發票'), findsOneWidget);

        await tester.tap(find.byKey(const Key('desktop-doc-context-delete')));
        await tester.pumpAndSettle();
        expect(find.text('批次刪除發票'), findsOneWidget);
        await tester.tap(
          find.byKey(const Key('desktop-delete-doc-confirm-btn')),
        );
        await tester.pumpAndSettle();
        expect(controller.activeBatch!.documents, isEmpty);
      },
    );

    testWidgets(
      'confirming a pending invoice under filter advances to next visible pending item or previous if last',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final batch = Batch(
          id: 'b-filter-advance',
          name: '篩選自動跳轉測試',
          createdAt: DateTime(2026, 12, 21),
          documents: const [
            InvoiceDocument(
              id: 'qr-0',
              invoiceNo: 'QR-00000000',
              date: '2026-12-21',
              sellerName: 'QR 商店',
              total: '50',
              recognitionSource: 'qr',
              scanOrder: 1,
            ),
            InvoiceDocument(
              id: 'ocr-1',
              invoiceNo: 'OC-11111111',
              date: '2026-12-21',
              sellerName: 'OCR 一',
              total: '100',
              recognitionSource: 'ocr',
              scanOrder: 2,
            ),
            InvoiceDocument(
              id: 'ocr-2',
              invoiceNo: 'OC-22222222',
              date: '2026-12-21',
              sellerName: 'OCR 二',
              total: '200',
              recognitionSource: 'ocr',
              scanOrder: 3,
            ),
            InvoiceDocument(
              id: 'ocr-3',
              invoiceNo: 'OC-33333333',
              date: '2026-12-21',
              sellerName: 'OCR 三',
              total: '300',
              recognitionSource: 'ocr',
              scanOrder: 4,
            ),
          ],
        );

        final controller = await _createSignedInDesktopController(
          activeBatch: batch,
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // Enable OCR filter so visible pending list is [ocr-1, ocr-2, ocr-3] (qr-0 is hidden)
        await tester.tap(find.byKey(const Key('desktop-sidebar-filter-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-filter-chip-ocr')));
        await tester.pumpAndSettle();

        // Select middle visible item ocr-2 and confirm -> advances to next visible item ocr-3 (NOT qr-0 or ocr-1)
        await tester.tap(find.byKey(const Key('desktop-doc-tile-ocr-2')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-confirm-btn')));
        await tester.pumpAndSettle();
        expect(
          tester
              .widget<TextField>(find.byKey(const Key('desktop-field-invoiceNo')))
              .controller
              ?.text,
          'OC-33333333',
        );

        // Confirm last visible item ocr-3 -> steps up to previous visible item ocr-1
        await tester.tap(find.byKey(const Key('desktop-confirm-btn')));
        await tester.pumpAndSettle();
        expect(
          tester
              .widget<TextField>(find.byKey(const Key('desktop-field-invoiceNo')))
              .controller
              ?.text,
          'OC-11111111',
        );
      },
    );

    testWidgets(
      'AI 辨識 button next to OCR 辨識 and sidebar right-click menu offer 3 modes with hover tooltips and trigger AI recognition',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final recordedCalls = <(String, AiFixMode)>[];
        final batch = Batch(
          id: 'b-ai-fix',
          name: 'AI 辨識測試',
          createdAt: DateTime(2026, 12, 21),
          documents: const [
            InvoiceDocument(
              id: 'ai-1',
              invoiceNo: 'AA-11111111',
              date: '2026-12-21',
              sellerName: '商家一',
              total: '100',
              recognitionSource: 'ocr',
              scanOrder: 1,
            ),
            InvoiceDocument(
              id: 'ai-2',
              invoiceNo: 'BB-22222222',
              date: '2026-12-21',
              sellerName: '商家二',
              total: '200',
              recognitionSource: 'ocr',
              scanOrder: 2,
            ),
          ],
        );

        final controller = await _createSignedInDesktopController(
          activeBatch: batch,
          aiFixer: _RecordingAiFixer((doc, mode) {
            recordedCalls.add((doc.id, mode));
            return doc.copyWith(total: '1050', recognitionSource: 'ai');
          }),
        );
        await controller.toggleTaxReverse(true);

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // AI 辨識 button sits to the right of OCR 辨識
        final ocrRight = tester
            .getTopRight(find.byKey(const Key('desktop-ocr-toggle-btn')))
            .dx;
        final aiLeft = tester
            .getTopLeft(find.byKey(const Key('desktop-ai-fix-btn')))
            .dx;
        expect(aiLeft, greaterThanOrEqualTo(ocrRight));

        // Open toolbar AI 辨識 dropdown -> verify 3 exact labels & hover tooltip hints
        await tester.tap(find.byKey(const Key('desktop-ai-fix-btn')));
        await tester.pumpAndSettle();
        expect(find.text('以 OCR 文字進行辨識'), findsOneWidget);
        expect(find.text('以圖片進行辨識'), findsOneWidget);
        expect(find.text('自動先文字後圖片'), findsOneWidget);
        expect(
          tester
              .widget<Tooltip>(
                find.descendant(
                  of: find.byKey(const Key('desktop-ai-fix-mode-ocrText')),
                  matching: find.byType(Tooltip),
                ),
              )
              .message,
          '較節省 tokens',
        );
        expect(
          tester
              .widget<Tooltip>(
                find.descendant(
                  of: find.byKey(const Key('desktop-ai-fix-mode-fullImage')),
                  matching: find.byType(Tooltip),
                ),
              )
              .message,
          '較耗費 tokens',
        );
        expect(
          tester
              .widget<Tooltip>(
                find.descendant(
                  of: find.byKey(
                    const Key('desktop-ai-fix-mode-autoTextThenImage'),
                  ),
                  matching: find.byType(Tooltip),
                ),
              )
              .message,
          '先嘗試文字辨識，無法辨識則自動改用圖片',
        );

        // Select 自動先文字後圖片 -> triggers AI recognition on selected doc ai-1, badge shows AI 辨識
        await tester.tap(
          find.byKey(const Key('desktop-ai-fix-mode-autoTextThenImage')),
        );
        await tester.pumpAndSettle();
        expect(recordedCalls, [('ai-1', AiFixMode.autoTextThenImage)]);
        final ai1 = controller.activeBatch!.documents.firstWhere(
          (d) => d.id == 'ai-1',
        );
        expect(ai1.recognitionSource, 'ai');
        expect(ai1.total, '1050');
        expect(ai1.subtotal, '1000');
        expect(ai1.tax, '50');
        expect(find.text('AI 辨識'), findsWidgets);

        // Quick filter AI 辨識 shows only ai-1 (ai-2 is still ocr)
        await tester.tap(find.byKey(const Key('desktop-sidebar-filter-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-filter-chip-ai')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-doc-tile-ai-1')), findsOneWidget);
        expect(find.byKey(const Key('desktop-doc-tile-ai-2')), findsNothing);
        // Toggle AI 辨識 chip off to show both again
        await tester.tap(find.byKey(const Key('desktop-filter-chip-ai')));
        await tester.pumpAndSettle();

        // Multi-select both pending invoices -> clicking toolbar AI 辨識 button recognizes ALL selected docs!
        await tester.tap(
          find.byKey(const Key('desktop-select-all-pending-btn')),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-ai-fix-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-ai-fix-mode-ocrText')));
        await tester.pumpAndSettle();
        expect(recordedCalls, [
          ('ai-1', AiFixMode.autoTextThenImage),
          ('ai-1', AiFixMode.ocrText),
          ('ai-2', AiFixMode.ocrText),
        ]);

        // Right-click on multi-selected invoices -> shows AI 辨識（2 筆）-> select 以圖片進行辨識
        await tester.tap(
          find.byKey(const Key('desktop-doc-tile-ai-1')),
          buttons: kSecondaryMouseButton,
        );
        await tester.pumpAndSettle();
        expect(find.text('AI 辨識（2 筆）'), findsOneWidget);
        await tester.tap(find.byKey(const Key('desktop-doc-context-ai-fix')));
        await tester.pumpAndSettle();
        await tester.tap(
          find.byKey(const Key('desktop-doc-context-ai-mode-fullImage')),
        );
        await tester.pumpAndSettle();
        expect(recordedCalls, [
          ('ai-1', AiFixMode.autoTextThenImage),
          ('ai-1', AiFixMode.ocrText),
          ('ai-2', AiFixMode.ocrText),
          ('ai-1', AiFixMode.fullImage),
          ('ai-2', AiFixMode.fullImage),
        ]);
      },
    );

    testWidgets(
      'arrow keys navigate only within the active filtered section, stop at top/bottom with notice, and ignore empty filtered lists',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final batch = Batch(
          id: 'b-arrow-bounds',
          name: '方向鍵邊界與篩選測試',
          createdAt: DateTime(2026, 12, 21),
          documents: const [
            InvoiceDocument(
              id: 'p-qr',
              invoiceNo: 'PQ-11111111',
              date: '2026-12-21',
              sellerName: '待確認 QR',
              total: '100',
              recognitionSource: 'qr',
              scanOrder: 1,
            ),
            InvoiceDocument(
              id: 'p-ocr-1',
              invoiceNo: 'PO-22222222',
              date: '2026-12-21',
              sellerName: '待確認 OCR 1',
              total: '200',
              recognitionSource: 'ocr',
              scanOrder: 2,
            ),
            InvoiceDocument(
              id: 'p-ocr-2',
              invoiceNo: 'PO-33333333',
              date: '2026-12-21',
              sellerName: '待確認 OCR 2',
              total: '300',
              recognitionSource: 'ocr',
              scanOrder: 3,
            ),
            InvoiceDocument(
              id: 'v-ocr-1',
              invoiceNo: 'VO-44444444',
              date: '2026-12-21',
              sellerName: '已確認 OCR 1',
              total: '400',
              recognitionSource: 'ocr',
              verified: true,
              scanOrder: 4,
            ),
          ],
        );

        final controller = await _createSignedInDesktopController(
          activeBatch: batch,
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        String currentInvoiceNo() =>
            tester
                .widget<TextField>(
                  find.byKey(const Key('desktop-field-invoiceNo')),
                )
                .controller
                ?.text ??
            '';

        // Enable OCR filter -> pending has [p-ocr-1, p-ocr-2], verified has [v-ocr-1]
        await tester.tap(find.byKey(const Key('desktop-sidebar-filter-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('desktop-filter-chip-ocr')));
        await tester.pumpAndSettle();

        // Select p-ocr-1
        await tester.tap(find.byKey(const Key('desktop-doc-tile-p-ocr-1')));
        await tester.pumpAndSettle();
        expect(currentInvoiceNo(), 'PO-22222222');

        // ArrowUp at top of filtered 待確認佇列 -> stays on p-ocr-1 (never jumps to hidden p-qr) & shows notice
        await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
        await tester.pumpAndSettle();
        expect(currentInvoiceNo(), 'PO-22222222');
        expect(find.text('已到待確認佇列最上方'), findsOneWidget);

        // ArrowDown moves to p-ocr-2
        await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
        await tester.pumpAndSettle();
        expect(currentInvoiceNo(), 'PO-33333333');

        // ArrowDown at bottom of 待確認佇列 -> stays on p-ocr-2 (does NOT cross into v-ocr-1) & shows notice
        await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
        await tester.pumpAndSettle();
        expect(currentInvoiceNo(), 'PO-33333333');
        expect(find.text('已到待確認佇列最底部'), findsOneWidget);

        // Click v-ocr-1 in 已確認清單 -> ArrowUp stays at top of 已確認清單 (does NOT cross into 待確認佇列)
        await tester.tap(find.byKey(const Key('desktop-doc-tile-v-ocr-1')));
        await tester.pumpAndSettle();
        expect(currentInvoiceNo(), 'VO-44444444');
        await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
        await tester.pumpAndSettle();
        expect(currentInvoiceNo(), 'VO-44444444');
        expect(find.text('已到已確認清單最上方'), findsOneWidget);

        // Filter to a query matching 0 items -> clears selected doc so form is NOT editable, and ArrowDown does nothing
        await tester.tap(find.byKey(const Key('desktop-sidebar-search-btn')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('desktop-sidebar-filter-input')),
          'NO-MATCH-ZZZZ',
        );
        await tester.pumpAndSettle();
        // Close search bar so focus returns to workbench
        await tester.tap(find.byKey(const Key('desktop-sidebar-search-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-field-invoiceNo')), findsNothing);
        expect(find.text('目前沒有可檢視的發票'), findsOneWidget);
        await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('desktop-field-invoiceNo')), findsNothing);
      },
    );

    testWidgets(
      'auto-saves field edits immediately on Enter or focus blur while keeping Escape revert intact',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final controller = await _createSignedInDesktopController(
          activeBatch: _sampleBatch(),
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // 1. Edit note on pending doc-1 and press Enter -> saved immediately without marking verified
        await tester.tap(find.byKey(const Key('desktop-field-note')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('desktop-field-note')),
          '按 Enter 自動儲存',
        );
        await tester.sendKeyEvent(LogicalKeyboardKey.enter);
        await tester.pumpAndSettle();

        var doc1 = controller.activeBatch!.documents.firstWhere(
          (d) => d.id == 'doc-1',
        );
        expect(doc1.note, '按 Enter 自動儲存');
        expect(doc1.verified, isFalse);

        // 2. Edit total on doc-1 and click away to doc-2 -> saved immediately on blur
        await tester.tap(find.byKey(const Key('desktop-field-total')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('desktop-field-total')),
          '999',
        );
        await tester.tap(find.byKey(const Key('desktop-doc-tile-doc-2')));
        await tester.pumpAndSettle();

        doc1 = controller.activeBatch!.documents.firstWhere(
          (d) => d.id == 'doc-1',
        );
        expect(doc1.total, '999');
        expect(doc1.verified, isFalse);

        // 3. Edit note on doc-2 and press Escape -> reverts and does NOT save cancelled text
        await tester.tap(find.byKey(const Key('desktop-field-note')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('desktop-field-note')),
          '這段要取消',
        );
        await tester.sendKeyEvent(LogicalKeyboardKey.escape);
        await tester.pumpAndSettle();

        final doc2 = controller.activeBatch!.documents.firstWhere(
          (d) => d.id == 'doc-2',
        );
        expect(doc2.note, isNot('這段要取消'));
      },
    );

    testWidgets(
      'arrow key navigation automatically scrolls the sidebar list to keep the selected invoice visible',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final docs = [
          for (var i = 1; i <= 16; i++)
            InvoiceDocument(
              id: 'scroll-$i',
              invoiceNo: 'SC-${i.toString().padLeft(8, '0')}',
              date: '2026-12-22',
              sellerName: '商家 $i',
              total: '${i * 100}',
              scanOrder: i,
            ),
        ];
        final controller = await _createSignedInDesktopController(
          activeBatch: Batch(
            id: 'b-scroll',
            name: '自動捲動測試',
            createdAt: DateTime(2026, 12, 22),
            documents: docs,
          ),
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        final listFinder = find.byKey(
          const Key('desktop-pending-reorder-list'),
        );
        final listView = tester.widget<ReorderableListView>(listFinder);
        expect(listView.scrollController, isNotNull);
        expect(listView.scrollController!.offset, 0.0);

        // Press ArrowDown 10 times to reach scroll-11 (well below initial viewport)
        for (var i = 0; i < 10; i++) {
          await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
          await tester.pumpAndSettle();
        }

        expect(listView.scrollController!.offset, greaterThan(0.0));
        expect(
          find.byKey(const Key('desktop-doc-tile-scroll-11')),
          findsOneWidget,
        );
      },
    );

    testWidgets(
      'Cmd+Click toggles selection off on an already-selected invoice',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final controller = await _createSignedInDesktopController(
          activeBatch: _sampleBatch(),
        );

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        bool isTileSelected(String id) {
          final inkWell = find.byKey(Key('desktop-doc-tile-$id'));
          final container = tester.widget<Container>(
            find
                .descendant(of: inkWell, matching: find.byType(Container))
                .first,
          );
          final dec = container.decoration as BoxDecoration?;
          return dec?.color == InvoxTheme.inkPrimary;
        }

        // Initially doc-1 is selected
        expect(isTileSelected('doc-1'), isTrue);
        expect(isTileSelected('doc-2'), isFalse);

        // Cmd+Click doc-2 -> both doc-1 and doc-2 are selected
        await tester.sendKeyDownEvent(LogicalKeyboardKey.metaLeft);
        await tester.tap(find.byKey(const Key('desktop-doc-tile-doc-2')));
        await tester.pumpAndSettle();
        expect(isTileSelected('doc-1'), isTrue);
        expect(isTileSelected('doc-2'), isTrue);

        // Cmd+Click doc-2 again -> deselects doc-2 while doc-1 remains selected
        await tester.tap(find.byKey(const Key('desktop-doc-tile-doc-2')));
        await tester.pumpAndSettle();
        expect(isTileSelected('doc-1'), isTrue);
        expect(isTileSelected('doc-2'), isFalse);

        // Cmd+Click doc-1 -> deselects last item too
        await tester.tap(find.byKey(const Key('desktop-doc-tile-doc-1')));
        await tester.sendKeyUpEvent(LogicalKeyboardKey.metaLeft);
        await tester.pumpAndSettle();
        expect(isTileSelected('doc-1'), isFalse);
        expect(isTileSelected('doc-2'), isFalse);
      },
    );

    testWidgets(
      'Google Sheets dialog supports disconnect confirmation, manage mode drag-select removal, and inline rename for sheets and tabs',
      (tester) async {
        await tester.binding.setSurfaceSize(const Size(1440, 900));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final transport = LocalDemoGoogleSheetsTransport();
        final sheetsService = GoogleSheetsService(
          transport: transport,
          accessTokenProvider: () async => 'demo-token',
        );
        final sheet2 = await sheetsService.createSpreadsheet(
          title: '2026_差旅報帳',
          tabName: '發票紀錄',
        );
        final sheet3 = await sheetsService.createSpreadsheet(
          title: '2026_專案採購',
          tabName: '發票紀錄',
        );

        final store = InMemoryLocalBatchStore()
          ..activeBatch = _sampleBatch().copyWith(
            sheetTarget: const SpreadsheetTarget(
              spreadsheetId: 'demo-sheet-1',
              spreadsheetTitle: '2026_公司報帳',
              sheetTabName: '12月',
            ),
          );
        final controller = InvoxAppController(
          authClient: FakeGoogleAuthClient(
            initialUser: const GoogleUser(
              id: 'u1',
              email: 'alice@example.com',
              displayName: 'Alice',
            ),
          ),
          batchStore: store,
          sheetsService: sheetsService,
          shareService: FakeShareService(),
          clock: FixedClock(DateTime(2026, 12, 22)),
        );
        await controller.initialize();

        await tester.pumpWidget(
          InvoxApp(
            controller: controller,
            forceDesktop: true,
            autoStartLanServer: false,
          ),
        );
        await tester.pumpAndSettle();

        // Open Google Sheets dialog from top bar
        await tester.tap(find.byKey(const Key('desktop-sheets-btn')));
        await tester.pumpAndSettle();

        // 1. Linked card shows 已連結, 檔名：... & 工作表：..., green 開啟 button, red 斷開連結 button
        expect(find.text('已連結'), findsOneWidget);
        expect(find.text('檔名：2026_公司報帳'), findsOneWidget);
        expect(find.text('工作表：12月'), findsOneWidget);
        expect(find.byKey(const Key('open-target-sheet-btn')), findsOneWidget);
        expect(find.text('開啟'), findsOneWidget);
        expect(
          find.byKey(const Key('disconnect-target-sheet-btn')),
          findsOneWidget,
        );
        expect(find.text('既有試算表'), findsOneWidget);

        // 2. Expand 既有試算表 and enter 管理 mode
        await tester.tap(find.byKey(const Key('toggle-existing-sheets-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('manage-existing-sheets-btn')),
          findsOneWidget,
        );
        await tester.tap(find.byKey(const Key('manage-existing-sheets-btn')));
        await tester.pumpAndSettle();

        // 3. Inline rename spreadsheet title in manage mode
        await tester.tap(
          find.byKey(const Key('rename-sheet-title-demo-sheet-1')),
        );
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('rename-sheet-input-demo-sheet-1')),
          '2026_年度報帳',
        );
        await tester.tap(find.byKey(const Key('confirm-rename-sheet-btn')));
        await tester.pumpAndSettle();
        expect(find.text('檔名：2026_年度報帳'), findsOneWidget);
        expect(controller.sheetTarget?.spreadsheetTitle, '2026_年度報帳');

        // 4. Expand tabs downward in-place via right toggle and inline rename worksheet tab
        await tester.tap(find.byKey(const Key('enter-sheet-tabs-demo-sheet-1')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('add-tab-btn-demo-sheet-1')), findsOneWidget);
        // Other spreadsheets remain visible while expanded
        expect(find.text('2026_差旅報帳'), findsOneWidget);

        await tester.tap(find.byKey(const Key('tab-chip-12月')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('rename-tab-input-12月')),
          '12月發票',
        );
        await tester.tap(find.byKey(const Key('confirm-rename-tab-btn')));
        await tester.pumpAndSettle();
        expect(find.text('工作表：12月發票'), findsOneWidget);
        expect(controller.sheetTarget?.sheetTabName, '12月發票');

        // Collapse expanded sheet
        await tester.tap(find.byKey(const Key('enter-sheet-tabs-demo-sheet-1')));
        await tester.pumpAndSettle();

        // 5. Drag-select checkboxes for sheet2 and sheet3 -> red trash icon appears
        final box2Center = tester.getCenter(
          find.byKey(Key('manage-sheet-checkbox-${sheet2.spreadsheetId}')),
        );
        final box3Center = tester.getCenter(
          find.byKey(Key('manage-sheet-checkbox-${sheet3.spreadsheetId}')),
        );
        final gesture = await tester.startGesture(box2Center);
        await tester.pump();
        await gesture.moveTo(box3Center);
        await tester.pump();
        await gesture.up();
        await tester.pumpAndSettle();

        expect(
          find.byKey(const Key('delete-selected-sheets-btn')),
          findsOneWidget,
        );

        // Tap red trash icon -> shows 3 options; choose 僅在程式中移除
        await tester.tap(find.byKey(const Key('delete-selected-sheets-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('cancel-remove-sheets-btn')),
          findsOneWidget,
        );
        expect(
          find.byKey(const Key('remove-sheets-app-only-btn')),
          findsOneWidget,
        );
        expect(
          find.byKey(const Key('remove-sheets-with-drive-btn')),
          findsOneWidget,
        );
        await tester.tap(find.byKey(const Key('remove-sheets-app-only-btn')));
        await tester.pumpAndSettle();

        // Both removed from list, still exist in Drive transport
        expect(find.text('2026_差旅報帳'), findsNothing);
        expect(find.text('2026_專案採購'), findsNothing);
        final remainingInDrive = await sheetsService
            .listAccessibleSpreadsheets();
        expect(
          remainingInDrive.map((s) => s.spreadsheetId),
          containsAll([sheet2.spreadsheetId, sheet3.spreadsheetId]),
        );

        // 6. Disconnect linked spreadsheet -> confirmation dialog -> unlinked card
        await tester.tap(find.byKey(const Key('disconnect-target-sheet-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('confirm-disconnect-sheet-btn')));
        await tester.pumpAndSettle();
        expect(controller.sheetTarget, isNull);
        expect(find.byKey(const Key('unlinked-sheet-card')), findsOneWidget);
        expect(find.text('尚未連結試算表'), findsOneWidget);
      },
    );
  });
}

class _RecordingAiFixer implements AiInvoiceFixer {
  _RecordingAiFixer(this._handler);

  final InvoiceDocument Function(InvoiceDocument doc, AiFixMode mode) _handler;

  @override
  Future<InvoiceDocument> fixInvoice(
    InvoiceDocument document, {
    required AiFixMode mode,
  }) async {
    return _handler(document, mode);
  }

  @override
  Future<String> testConnection() async => '連線成功（測試）';
}
