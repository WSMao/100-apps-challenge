import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/presentation/invox_app.dart';
import 'package:invox/services/lan_sync_service.dart';

import 'fakes.dart';

void main() {
  InvoxAppController createSignedInController({
    InMemoryLocalBatchStore? store,
  }) {
    return InvoxAppController(
      authClient: FakeGoogleAuthClient(
        initialUser: const GoogleUser(
          id: 'user-1',
          email: 'alice@example.com',
          displayName: 'Alice',
        ),
      ),
      batchStore: store ?? InMemoryLocalBatchStore(),
      clock: FixedClock(DateTime(2026, 12, 19)),
    );
  }

  group('Pre-session and active batch workflow on Work tab', () {
    testWidgets(
      'pre-session screen pre-fills today date without extra label/helper text and transitions to empty active screen',
      (tester) async {
        final store = InMemoryLocalBatchStore();
        final controller = createSignedInController(store: store);
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        // Pre-session UI aligned with invox-wireframe-prototype.html
        expect(find.byKey(const Key('work-pair-icon-btn')), findsOneWidget);
        expect(find.text('建立本次作業批次'), findsOneWidget);
        expect(find.text('批次名稱'), findsNothing);
        expect(find.textContaining('填寫批次名稱後'), findsNothing);

        final nameField = tester.widget<TextField>(
          find.byKey(const Key('pre-batch-name-input')),
        );
        expect(nameField.controller?.text, '2026-12-19');

        // Start session
        await tester.tap(find.text('開始作業'));
        await tester.pumpAndSettle();

        // Active work screen: batch name top-left, 3 icons top-right, empty state, 3-step bottom bar
        expect(find.byKey(const Key('active-batch-name-btn')), findsOneWidget);
        expect(find.text('2026-12-19'), findsOneWidget);
        expect(find.text('已核對 0 / 0 張發票'), findsOneWidget);
        expect(find.byKey(const Key('work-pair-icon-btn')), findsOneWidget);
        expect(find.byKey(const Key('work-sheets-icon-btn')), findsOneWidget);
        expect(find.byKey(const Key('work-share-icon-btn')), findsOneWidget);
        expect(find.text('尚無發票紀錄'), findsOneWidget);
        expect(find.text('掃描發票'), findsOneWidget);
        expect(find.text('開始校對'), findsOneWidget);
        expect(find.text('結束作業'), findsOneWidget);
        expect(store.activeBatch?.name, '2026-12-19');
      },
    );

    testWidgets(
      'tapping top-left batch name enables inline rename and persists updated name',
      (tester) async {
        final store = InMemoryLocalBatchStore();
        final controller = createSignedInController(store: store);
        await controller.initialize();
        await controller.startBatch('2026-12-19');

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('active-batch-name-btn')));
        await tester.pumpAndSettle();

        final renameInput = find.byKey(const Key('inline-batch-rename-input'));
        expect(renameInput, findsOneWidget);

        await tester.enterText(renameInput, '12月差旅報帳');
        await tester.testTextInput.receiveAction(TextInputAction.done);
        await tester.pumpAndSettle();

        expect(find.text('12月差旅報帳'), findsOneWidget);
        expect(store.activeBatch?.name, '12月差旅報帳');
      },
    );

    testWidgets(
      'ending active session confirms, saves batch to History tab, and returns to pre-session screen',
      (tester) async {
        final store = InMemoryLocalBatchStore();
        final controller = createSignedInController(store: store);
        await controller.initialize();
        await controller.startBatch('12月差旅報帳');

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        await tester.tap(find.text('結束作業'));
        await tester.pumpAndSettle();

        expect(find.text('結束本次作業？'), findsOneWidget);
        await tester.tap(find.byKey(const Key('confirm-end-session-btn')));
        await tester.pumpAndSettle();

        // Returned to pre-session screen with no linked sheetTarget
        expect(find.text('建立本次作業批次'), findsOneWidget);
        expect(find.text('尚未建立批次'), findsOneWidget);
        expect(store.activeBatch, isNull);
        expect(controller.sheetTarget, isNull);
        expect(store.history.map((b) => b.name), contains('12月差旅報帳'));

        // Top-left Batch Manager shows the ended batch
        await tester.tap(find.byKey(const Key('mobile-batch-switcher-btn')));
        await tester.pumpAndSettle();
        expect(find.text('12月差旅報帳'), findsOneWidget);
      },
    );

    testWidgets(
      'mobile batch manager supports creating new batch, ending active batch to 尚未建立批次, and edit sheet 3-button navigation',
      (tester) async {
        final store = InMemoryLocalBatchStore();
        final controller = createSignedInController(store: store);
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        // Top-left shows 尚未建立批次 before any batch is active
        expect(find.text('尚未建立批次'), findsOneWidget);

        // Open Batch Manager sheet -> tap ＋ 建立新批次 next to close X
        await tester.tap(find.byKey(const Key('mobile-batch-switcher-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('mobile-batch-manager-sheet')),
          findsOneWidget,
        );
        expect(find.byKey(const Key('mobile-batch-create-btn')), findsOneWidget);
        await tester.tap(find.byKey(const Key('mobile-batch-create-btn')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('mobile-create-batch-input')),
          '手機新批次',
        );
        await tester.tap(
          find.byKey(const Key('mobile-create-batch-confirm-btn')),
        );
        await tester.pumpAndSettle();

        expect(store.activeBatch?.name, '手機新批次');

        // Seed 2 invoices and verify segmented tabs & 3-button edit footer
        await controller.saveInvoiceDocument(
          const InvoiceDocument(
            id: 'm1',
            invoiceNo: 'AA-11111111',
            date: '2026-12-20',
            sellerName: '商店A',
            total: '100',
            recognitionSource: 'qr',
            verified: false,
          ),
        );
        await controller.saveInvoiceDocument(
          const InvoiceDocument(
            id: 'm2',
            invoiceNo: 'BB-22222222',
            date: '2026-12-21',
            sellerName: '商店B',
            total: '200',
            recognitionSource: 'ocr',
            verified: false,
          ),
        );
        await tester.pumpAndSettle();

        // Tap first invoice (m2 is newest -> index 0) -> 3-button footer (上一張 / 確認並下一張 / 下一張)
        await tester.tap(find.byKey(const Key('work-doc-card-m2')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('edit-prev-doc-btn')), findsOneWidget);
        expect(find.byKey(const Key('edit-confirm-next-btn')), findsOneWidget);
        expect(find.byKey(const Key('edit-next-doc-btn')), findsOneWidget);

        // Tap 確認並下一張 -> verifies m2 and advances to m1 (2/2)
        await tester.tap(find.byKey(const Key('edit-confirm-next-btn')));
        await tester.pumpAndSettle();
        expect(
          controller.activeBatch!.documents
              .firstWhere((d) => d.id == 'm2')
              .verified,
          isTrue,
        );
        expect(find.textContaining('2/2'), findsOneWidget);

        // Dismiss sheet via cancel button
        await tester.tap(find.byKey(const Key('edit-form-cancel-btn')));
        await tester.pumpAndSettle();

        // Open Batch Manager and end active batch -> returns to 尚未建立批次
        await tester.tap(find.byKey(const Key('mobile-batch-switcher-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('mobile-batch-end-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('mobile-batch-close-btn')));
        await tester.pumpAndSettle();

        expect(store.activeBatch, isNull);
        expect(find.text('尚未建立批次'), findsOneWidget);
      },
    );

    testWidgets(
      'when paired with desktop, hides segmented tabs and control bar and shows scan-and-send mode even with active batch',
      (tester) async {
        final server = LanPairingServer(
          bindAddress: InternetAddress.loopbackIPv4,
          port: 0,
        );
        final store = InMemoryLocalBatchStore();
        final controller = createSignedInController(store: store);
        await tester.runAsync(() async {
          final info = await server.start();
          await controller.initialize();
          await controller.startBatch('共用批次');
          await controller.pairWithDesktop(info);
        });

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('paired-status-bar')), findsOneWidget);
        expect(find.byKey(const Key('paired-scan-send-btn')), findsOneWidget);
        expect(find.text('極簡掃描傳送模式'), findsOneWidget);
        expect(find.text('共用批次'), findsOneWidget);

        // Segmented tabs and mobile control bar must not appear while paired
        expect(find.byKey(const Key('mobile-tab-all')), findsNothing);
        expect(find.byKey(const Key('mobile-tab-pending')), findsNothing);
        expect(find.byKey(const Key('mobile-tab-verified')), findsNothing);
        expect(find.byKey(const Key('mobile-scan-order-btn')), findsNothing);
        expect(find.byKey(const Key('mobile-sort-btn')), findsNothing);
        expect(find.byKey(const Key('mobile-filter-btn')), findsNothing);

        await tester.runAsync(() async {
          await controller.disconnectDesktop();
          await server.stop();
        });
      },
    );
  });
}
