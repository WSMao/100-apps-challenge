import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/presentation/invox_app.dart';
import 'package:invox/services/share_service.dart';
import 'package:material_ui/material_ui.dart';

import 'fakes.dart';

final Uint8List _validPngBytes = Uint8List.fromList([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xDE,
  0x00, 0x00, 0x00, 0x0C, 0x49, 0x44, 0x41, 0x54,
  0x08, 0xD7, 0x63, 0xF8, 0xCF, 0xC0, 0x00, 0x00,
  0x03, 0x01, 0x01, 0x00, 0x18, 0xDD, 0x8D, 0xB0,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44,
  0xAE, 0x42, 0x60, 0x82,
]);

void main() {
  Batch createSampleBatch({
    String id = 'batch-1',
    String name = '2026-12-19 差旅報帳',
    bool isArchived = false,
  }) {
    return Batch(
      id: id,
      name: name,
      createdAt: DateTime(2026, 12, 19),
      isArchived: isArchived,
      documents: [
        InvoiceDocument(
          id: 'doc-1',
          invoiceNo: 'AB-12345678',
          date: '2026-12-19',
          sellerName: '統一超商',
          sellerTaxId: '22555003',
          total: '165',
          imagePath: '/tmp/doc1.png',
          imageBytes: _validPngBytes,
        ),
        InvoiceDocument(
          id: 'doc-2',
          invoiceNo: 'CD-87654321',
          date: '2026-12-18',
          sellerName: '台灣高鐵',
          sellerTaxId: '16446274',
          total: '1490',
          imagePath: '/tmp/doc2.png',
          imageBytes: _validPngBytes,
        ),
      ],
    );
  }

  InvoxAppController createSignedInController({
    InMemoryLocalBatchStore? store,
    FakeShareService? shareService,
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
      shareService: shareService ?? FakeShareService(),
      clock: FixedClock(DateTime(2026, 12, 19)),
    );
  }

  group('Work Share Sheet, History Batch preview/reopen, and PDF header toggle', () {
    testWidgets(
      'Work tab top-right Share icon opens share sheet and exports real merged PDF',
      (tester) async {
        final store = InMemoryLocalBatchStore()
          ..activeBatch = createSampleBatch();
        final share = FakeShareService();
        final controller = createSignedInController(
          store: store,
          shareService: share,
        );
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('work-share-icon-btn')));
        await tester.pumpAndSettle();

        expect(find.text('2026-12-19 差旅報帳.pdf'), findsOneWidget);
        expect(find.text('A4 直式合併 PDF · 共 2 張 · 頁眉摘要開啟'), findsOneWidget);
        expect(find.text('儲存到「檔案」…'), findsOneWidget);
        expect(find.text('分享到其他裝置（AirDrop / App）'), findsOneWidget);

        await tester.tap(find.text('儲存到「檔案」…'));
        await tester.pumpAndSettle();

        expect(share.requests.length, 1);
        expect(share.requests.first.fileName, '2026-12-19 差旅報帳.pdf');
        expect(share.requests.first.destination, ShareDestination.files);
        expect(
          latin1.decode(share.requests.first.pdfBytes.sublist(0, 5)),
          '%PDF-',
        );
      },
    );

    testWidgets(
      'History tab shows batch card with count/total, previews invoices on tap, and reopens into Work tab via 開啟',
      (tester) async {
        final store = InMemoryLocalBatchStore()
          ..history.add(createSampleBatch(id: 'hist-1', isArchived: true));
        final controller = createSignedInController(store: store);
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        await tester.tap(find.text('歷史批次'));
        await tester.pumpAndSettle();

        // History list card matches updated spec (no archive badges, trash icon instead of 清理空間)
        expect(find.text('2026-12-19 差旅報帳'), findsOneWidget);
        expect(find.text('已封存'), findsNothing);
        expect(find.text('作業紀錄'), findsNothing);
        expect(find.text('共 2 張發票 · NT\$ 1,655'), findsOneWidget);
        expect(find.text('匯出 / 分享 PDF'), findsOneWidget);
        expect(find.text('清理空間'), findsNothing);
        expect(
          find.byKey(const Key('history-delete-btn-hist-1')),
          findsOneWidget,
        );

        // Tap card -> History Batch Preview screen
        await tester.tap(find.byKey(const Key('history-batch-card-hist-1')));
        await tester.pumpAndSettle();

        expect(find.text('共 2 張 · NT\$ 1,655'), findsOneWidget);
        expect(find.text('AB-12345678'), findsOneWidget);
        expect(find.text('CD-87654321'), findsOneWidget);
        expect(find.byKey(const Key('history-preview-reopen-btn')), findsOneWidget);

        // Tap top-right 【開啟】 -> reopens batch in Work tab
        await tester.tap(find.byKey(const Key('history-preview-reopen-btn')));
        await tester.pumpAndSettle();

        expect(controller.activeTab, MobileTab.work);
        expect(controller.activeBatch?.id, 'hist-1');
        expect(find.text('已核對 0 / 2 張發票'), findsOneWidget);
        expect(find.text('AB-12345678'), findsOneWidget);
      },
    );

    testWidgets(
      'History card omits archive tags, supports re-exporting PDF, and deletes batch after confirmation',
      (tester) async {
        final store = InMemoryLocalBatchStore()
          ..history.add(createSampleBatch(id: 'hist-2', isArchived: true));
        final share = FakeShareService();
        final controller = createSignedInController(
          store: store,
          shareService: share,
        );
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        await tester.tap(find.text('歷史批次'));
        await tester.pumpAndSettle();

        // Archive / status tags and 清理空間 are removed
        expect(find.text('已封存'), findsNothing);
        expect(find.text('作業紀錄'), findsNothing);
        expect(find.text('清理空間'), findsNothing);

        // Re-export PDF from History card
        await tester.tap(find.text('匯出 / 分享 PDF'));
        await tester.pumpAndSettle();

        await tester.tap(find.text('分享到其他裝置（AirDrop / App）'));
        await tester.pumpAndSettle();

        expect(share.requests.length, 1);
        expect(share.requests.first.destination, ShareDestination.shareSheet);

        // Tap trash icon -> opens confirm dialog -> cancel keeps batch, confirm deletes batch
        await tester.tap(find.byKey(const Key('history-delete-btn-hist-2')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('history-delete-confirm-dialog')),
          findsOneWidget,
        );
        await tester.tap(find.byKey(const Key('history-delete-cancel-btn')));
        await tester.pumpAndSettle();
        expect(controller.historyBatches.length, 1);

        await tester.tap(find.byKey(const Key('history-delete-btn-hist-2')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('history-delete-confirm-btn')));
        await tester.pumpAndSettle();

        expect(controller.historyBatches, isEmpty);
      },
    );

    testWidgets(
      'Reopening history batch while active session is unsaved prompts with 取消 / 儲存後打開 / 不儲存',
      (tester) async {
        final store = InMemoryLocalBatchStore()
          ..activeBatch = createSampleBatch(
            id: 'active-unsaved',
            name: '進行中批次',
          )
          ..history.add(
            createSampleBatch(
              id: 'hist-old',
              name: '11月報帳',
              isArchived: true,
            ),
          );
        final controller = createSignedInController(store: store);
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        await tester.tap(find.text('歷史批次'));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('history-batch-card-hist-old')));
        await tester.pumpAndSettle();

        // Tap 開啟 -> shows unsaved confirmation dialog with all 3 choices
        await tester.tap(find.byKey(const Key('history-preview-reopen-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('reopen-unsaved-confirm-dialog')),
          findsOneWidget,
        );
        expect(find.text('取消'), findsOneWidget);
        expect(find.text('儲存後打開'), findsOneWidget);
        expect(find.text('不儲存'), findsOneWidget);

        // 1. Cancel stays in preview without changing active batch
        await tester.tap(find.byKey(const Key('reopen-choice-cancel')));
        await tester.pumpAndSettle();
        expect(controller.activeBatch?.id, 'active-unsaved');

        // 2. 不儲存 discards active batch (not added to history) and opens hist-old
        await tester.tap(find.byKey(const Key('history-preview-reopen-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('reopen-choice-discard-open')));
        await tester.pumpAndSettle();
        expect(controller.activeTab, MobileTab.work);
        expect(controller.activeBatch?.id, 'hist-old');
        expect(
          controller.historyBatches.any((b) => b.id == 'active-unsaved'),
          isFalse,
        );
      },
    );

    testWidgets(
      'Settings PDF header toggle updates share sheet subtitle to 頁眉摘要關閉',
      (tester) async {
        final store = InMemoryLocalBatchStore()
          ..activeBatch = createSampleBatch();
        final controller = createSignedInController(store: store);
        await controller.initialize();

        await tester.pumpWidget(InvoxApp(controller: controller));
        await tester.pumpAndSettle();

        await tester.tap(find.text('設定'));
        await tester.pumpAndSettle();

        expect(find.text('PDF 頁眉開關'), findsOneWidget);
        await tester.tap(find.byKey(const Key('settings-pdf-header-checkbox')));
        await tester.pumpAndSettle();
        expect(controller.pdfHeaderEnabled, isFalse);

        await tester.tap(find.text('作業'));
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('work-share-icon-btn')));
        await tester.pumpAndSettle();

        expect(find.text('A4 直式合併 PDF · 共 2 張 · 頁眉摘要關閉'), findsOneWidget);
      },
    );
  });
}
