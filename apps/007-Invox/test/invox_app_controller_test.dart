import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/services/share_service.dart';

import 'fakes.dart';

void main() {
  group('InvoxAppController integration seam', () {
    test('initialize restores persisted user, active batch, and history', () async {
      final auth = FakeGoogleAuthClient(
        initialUser: const GoogleUser(
          id: 'u1',
          email: 'alice@example.com',
          displayName: 'Alice',
        ),
      );
      final store = InMemoryLocalBatchStore()
        ..activeBatch = Batch(
          id: 'b-active',
          name: '2026-12-19',
          createdAt: DateTime(2026, 12, 19),
        )
        ..history.add(
          Batch(
            id: 'b-old',
            name: '2026-12-12 差旅',
            createdAt: DateTime(2026, 12, 12),
          ),
        );

      final controller = InvoxAppController(
        authClient: auth,
        batchStore: store,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.initialize();

      expect(controller.isSignedIn, isTrue);
      expect(controller.activeBatch?.name, '2026-12-19');
      expect(controller.historyBatches.map((b) => b.name), ['2026-12-12 差旅']);
    });

    test('startBatch falls back to default YYYY-MM-DD name when input is blank', () async {
      final store = InMemoryLocalBatchStore();
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: store,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );

      await controller.startBatch('   ');

      expect(controller.activeBatch?.name, '2026-12-19');
      expect(store.activeBatch?.name, '2026-12-19');
    });

    test('renameActiveBatch ignores blank input and preserves existing name', () async {
      final store = InMemoryLocalBatchStore();
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: store,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.startBatch('12月報帳');

      await controller.renameActiveBatch('   ');

      expect(controller.activeBatch?.name, '12月報帳');
      expect(store.activeBatch?.name, '12月報帳');
    });

    test('signOut clears active batch state so re-signing in returns to pre-session screen', () async {
      final store = InMemoryLocalBatchStore();
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(
          initialUser: const GoogleUser(
            id: 'u1',
            email: 'alice@example.com',
            displayName: 'Alice',
          ),
        ),
        batchStore: store,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.initialize();
      await controller.startBatch('2026-12-19');

      await controller.signOut();

      expect(controller.isSignedIn, isFalse);
      expect(controller.activeBatch, isNull);
    });

    test('endActiveBatch archives batch into history and resets activeBatch', () async {
      final store = InMemoryLocalBatchStore();
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: store,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.startBatch('12月報帳');

      await controller.endActiveBatch();

      expect(controller.activeBatch, isNull);
      expect(controller.historyBatches.length, 1);
      expect(controller.historyBatches.first.name, '12月報帳');
      expect(controller.historyBatches.first.isArchived, isTrue);
    });

    test('reopenHistoryBatch loads selected batch into Work tab and preserves previous active batch', () async {
      final store = InMemoryLocalBatchStore()
        ..history.add(
          Batch(
            id: 'b-old',
            name: '11月差旅',
            createdAt: DateTime(2026, 11, 20),
            isArchived: true,
            documents: const [
              InvoiceDocument(
                id: 'd1',
                invoiceNo: 'AB-11112222',
                date: '2026-11-20',
                sellerName: '台灣高鐵',
                sellerTaxId: '16446274',
                total: '1490',
              ),
            ],
          ),
        );
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: store,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.initialize();
      await controller.startBatch('12月現行');
      controller.selectTab(MobileTab.history);

      await controller.reopenHistoryBatch('b-old');

      expect(controller.activeTab, MobileTab.work);
      expect(controller.activeBatch?.id, 'b-old');
      expect(controller.activeBatch?.isArchived, isFalse);
      expect(controller.activeBatch?.documents.length, 1);
      expect(
        controller.historyBatches.map((b) => b.name),
        contains('12月現行'),
      );
    });

    test('exportBatchPdf generates real PDF bytes respecting pdfHeaderEnabled and invokes ShareService', () async {
      final share = FakeShareService();
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: InMemoryLocalBatchStore(),
        shareService: share,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      final batch = Batch(
        id: 'b-pdf',
        name: '2026-12-19 報帳',
        createdAt: DateTime(2026, 12, 19),
        documents: const [
          InvoiceDocument(
            id: 'd1',
            invoiceNo: 'CD-33445566',
            date: '2026-12-19',
            sellerName: '星巴克',
            sellerTaxId: '16097091',
            total: '165',
          ),
        ],
      );

      controller.setPdfHeaderEnabled(true);
      final bytes = await controller.exportBatchPdf(
        batch,
        destination: ShareDestination.files,
      );

      expect(latin1.decode(bytes.sublist(0, 5)), '%PDF-');
      expect(share.requests.length, 1);
      expect(share.requests.first.fileName, '2026-12-19 報帳.pdf');
      expect(share.requests.first.destination, ShareDestination.files);
      expect(share.requests.first.pdfBytes, bytes);
    });

    test('clearBatchLocalImages removes local image references in store and refreshes history', () async {
      final store = InMemoryLocalBatchStore()
        ..history.add(
          Batch(
            id: 'b-img',
            name: '含圖批次',
            createdAt: DateTime(2026, 12, 18),
            isArchived: true,
            documents: [
              InvoiceDocument(
                id: 'd1',
                invoiceNo: 'EF-55667788',
                date: '2026-12-18',
                sellerName: '全聯',
                total: '320',
                imagePath: '/tmp/fake.jpg',
                imageBytes: Uint8List.fromList([1, 2, 3]),
              ),
            ],
          ),
        );
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: store,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.initialize();
      expect(controller.historyBatches.first.hasLocalImages, isTrue);

      await controller.clearBatchLocalImages('b-img');

      expect(controller.historyBatches.first.hasLocalImages, isFalse);
      expect(controller.historyBatches.first.documents.first.invoiceNo, 'EF-55667788');
    });
  });
}
