import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/invox_app_controller.dart';
import 'package:invox/application/pending_sync_queue.dart';
import 'package:invox/domain/field_schema.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/domain/ports.dart';
import 'package:invox/domain/recognition/recognition.dart';
import 'package:invox/services/google_sheets_client.dart';
import 'package:invox/services/lan_sync_service.dart';
import 'package:invox/services/share_service.dart';

import 'fakes.dart';
import 'pending_sync_queue_test.dart';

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

      await controller.togglePdfHeader(true);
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

    test('persists preferences, field schema changes, and spreadsheet target via LocalSettingsStore', () async {
      final settingsStore = InMemorySettingsStore();
      final transport = ToggleableSheetsTransport();
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: InMemoryLocalBatchStore(),
        settingsStore: settingsStore,
        sheetsService: GoogleSheetsService(
          transport: transport,
          accessTokenProvider: () async => 'token',
        ),
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.initialize();

      // Default preference states per PRD / Issue #348
      expect(controller.taxReverseEnabled, isFalse);
      expect(controller.pdfHeaderEnabled, isTrue);
      expect(controller.fieldSchema.fields.length, 11);
      expect(controller.fieldSchema.enabledFields.length, 7);

      await controller.toggleTaxReverse(true);
      await controller.togglePdfHeader(false);
      await controller.toggleFieldEnabled(StandardFieldKeys.sellerName, true);
      await controller.addCustomField(label: '類別', defaultValue: '差旅費');
      final created = await controller.createSpreadsheet(
        title: '2026_Invox_報帳',
        tabName: '12月',
      );

      expect(controller.taxReverseEnabled, isTrue);
      expect(controller.pdfHeaderEnabled, isFalse);
      expect(controller.fieldSchema.enabledHeaders, contains('賣方名稱'));
      expect(controller.fieldSchema.enabledHeaders, contains('類別'));
      expect(controller.sheetTarget?.spreadsheetId, created.spreadsheetId);

      final persisted = await settingsStore.loadPreferences();
      expect(persisted.taxReverseEnabled, isTrue);
      expect(persisted.pdfHeaderEnabled, isFalse);
      expect(persisted.sheetTarget?.spreadsheetTitle, '2026_Invox_報帳');
    });

    test('queues failed offline document write and auto-retries when connectivity returns', () async {
      final transport = ToggleableSheetsTransport()..offline = true;
      final sheets = GoogleSheetsService(
        transport: transport,
        accessTokenProvider: () async => 'token',
      );
      final batchStore = InMemoryLocalBatchStore();
      final pendingStore = InMemoryPendingSyncStore();
      final openedUrls = <Uri>[];
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: batchStore,
        settingsStore: InMemorySettingsStore(),
        sheetsService: sheets,
        pendingSyncQueue: PendingSyncQueue(
          sheetsService: sheets,
          store: pendingStore,
          clock: FixedClock(DateTime(2026, 12, 19)),
        ),
        urlLauncher: _RecordingUrlLauncher(openedUrls),
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.initialize();
      await controller.startBatch('2026-12-19');
      await controller.selectSpreadsheetTarget(
        const SpreadsheetTarget(
          spreadsheetId: 'demo-sheet-1',
          spreadsheetTitle: '2026_公司報帳',
          sheetTabName: '12月',
        ),
      );

      // Save while offline -> queued locally with synced = false
      await controller.setConnectivityOnline(false);
      await controller.saveInvoiceDocument(
        const InvoiceDocument(
          id: 'doc-offline-1',
          invoiceNo: 'AB-99887766',
          date: '2026-12-19',
          sellerName: '統一超商',
          total: '185',
          verified: true,
        ),
      );

      expect(controller.activeBatch?.documents.single.synced, isFalse);
      expect(controller.pendingSyncCount, 1);

      // Network recovers -> auto-retries and marks synced = true with sheetRowIndex
      transport.offline = false;
      await controller.setConnectivityOnline(true);

      expect(controller.pendingSyncCount, 0);
      expect(controller.activeBatch?.documents.single.synced, isTrue);
      expect(controller.activeBatch?.documents.single.sheetRowIndex, 2);

      // Open target spreadsheet delegates to ExternalUrlLauncher
      final launched = await controller.openTargetSpreadsheet();
      expect(launched, isTrue);
      expect(
        openedUrls.single.toString(),
        'https://docs.google.com/spreadsheets/d/demo-sheet-1',
      );
    });

    test('createDocumentFromRecognition maps fields, flattened JPEG, and custom defaults', () async {
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: InMemoryLocalBatchStore(),
        clock: FixedClock(DateTime(2026, 12, 19, 10, 30)),
      );
      await controller.initialize();
      await controller.addCustomField(label: '類別', defaultValue: '差旅費');

      final jpeg = Uint8List.fromList([0xFF, 0xD8, 0x01, 0xFF, 0xD9]);
      final doc = controller.createDocumentFromRecognition(
        const RecognizedInvoice(
          invoiceNo: 'AB-12345678',
          date: '2026-12-19',
          sellerName: '台灣中油股份有限公司',
          sellerTaxId: '53091822',
          preTaxAmount: 952,
          taxAmount: 48,
          totalAmount: 1000,
          invoiceType: '電子發票',
          itemsSummary: '95無鉛汽油',
          source: RecognitionSource.qr,
        ),
        flattenedJpeg: jpeg,
      );

      expect(doc.id, isNotEmpty);
      expect(doc.invoiceNo, 'AB-12345678');
      expect(doc.date, '2026-12-19');
      expect(doc.sellerName, '台灣中油股份有限公司');
      expect(doc.sellerTaxId, '53091822');
      expect(doc.subtotal, '952');
      expect(doc.tax, '48');
      expect(doc.total, '1000');
      expect(doc.invoiceType, '電子發票');
      expect(doc.itemSummary, '95無鉛汽油');
      expect(doc.imageBytes, jpeg);
      expect(doc.customFields.values, contains('差旅費'));
    });

    test('checkDuplicateInvoice uses DuplicateInvoiceDetector on activeBatch and supports excludeDocumentId', () async {
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: InMemoryLocalBatchStore(),
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.initialize();
      await controller.startBatch('2026-12-19');
      await controller.saveInvoiceDocument(
        const InvoiceDocument(
          id: 'doc-1',
          invoiceNo: 'AB-12345678',
          date: '2026-12-19',
          sellerName: '星巴克',
          total: '165',
        ),
      );

      final dup = controller.checkDuplicateInvoice('ab12345678');
      expect(dup.isDuplicate, isTrue);
      expect(dup.matchingDocument?.id, 'doc-1');

      final selfEdit = controller.checkDuplicateInvoice(
        'AB-12345678',
        excludeDocumentId: 'doc-1',
      );
      expect(selfEdit.isDuplicate, isFalse);

      final distinct = controller.checkDuplicateInvoice('CD-99998888');
      expect(distinct.isDuplicate, isFalse);
    });

    test('updating a synced document updates the original Google Sheets row in-place', () async {
      final transport = ToggleableSheetsTransport();
      final sheets = GoogleSheetsService(
        transport: transport,
        accessTokenProvider: () async => 'token',
      );
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: InMemoryLocalBatchStore(),
        sheetsService: sheets,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.initialize();
      await controller.startBatch('2026-12-19');
      await controller.selectSpreadsheetTarget(
        const SpreadsheetTarget(
          spreadsheetId: 'demo-sheet-1',
          spreadsheetTitle: '2026_公司報帳',
          sheetTabName: '12月',
        ),
      );

      final saved = await controller.saveInvoiceDocument(
        const InvoiceDocument(
          id: 'doc-edit-1',
          invoiceNo: 'EF-11223344',
          date: '2026-12-19',
          sellerName: '全聯',
          total: '320',
          note: '初版',
          verified: true,
        ),
      );
      expect(saved?.synced, isTrue);
      final originalRow = saved!.sheetRowIndex;
      expect(originalRow, 2);

      final updated = await controller.saveInvoiceDocument(
        saved.copyWith(total: '450', note: '已修正金額'),
      );
      expect(updated?.synced, isTrue);
      expect(updated?.sheetRowIndex, originalRow);
      expect(controller.activeBatch?.documents.length, 1);
      expect(controller.activeBatch?.documents.single.total, '450');
      expect(controller.activeBatch?.documents.single.note, '已修正金額');
    });

    test('unverified scanned document does NOT sync to Google Sheets until verified', () async {
      final transport = ToggleableSheetsTransport();
      final sheets = GoogleSheetsService(
        transport: transport,
        accessTokenProvider: () async => 'token',
      );
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: InMemoryLocalBatchStore(),
        sheetsService: sheets,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      await controller.initialize();
      await controller.startBatch('2026-12-19');
      await controller.selectSpreadsheetTarget(
        const SpreadsheetTarget(
          spreadsheetId: 'demo-sheet-1',
          spreadsheetTitle: '2026_公司報帳',
          sheetTabName: '12月',
        ),
      );

      // Saving an unverified draft keeps it local-only (not synced, not queued)
      final draft = await controller.saveInvoiceDocument(
        const InvoiceDocument(
          id: 'doc-unverified-1',
          invoiceNo: 'GH-55667788',
          date: '2026-12-19',
          sellerName: '全家便利商店',
          total: '95',
          verified: false,
        ),
      );
      expect(draft?.verified, isFalse);
      expect(draft?.synced, isFalse);
      expect(draft?.sheetRowIndex, isNull);
      expect(controller.pendingSyncCount, 0);

      // Verifying (核可) triggers Google Sheets sync immediately
      await controller.setDocumentVerified('doc-unverified-1', true);
      final verifiedDoc = controller.activeBatch!.documents.single;
      expect(verifiedDoc.verified, isTrue);
      expect(verifiedDoc.synced, isTrue);
      expect(verifiedDoc.sheetRowIndex, 2);
    });

    test('initialize(loadHistory: false) defers history and auto-retries pending sync', () async {
      final batchStore = InMemoryLocalBatchStore()
        ..history.add(
          Batch(
            id: 'h-1',
            name: '歷史批次',
            createdAt: DateTime(2026, 12, 18),
            isArchived: true,
            sheetTarget: const SpreadsheetTarget(
              spreadsheetId: 'demo-sheet-1',
              spreadsheetTitle: '2026_公司報帳',
              sheetTabName: '12月',
            ),
            documents: const [
              InvoiceDocument(
                id: 'doc-h1',
                invoiceNo: 'AB-11112222',
                date: '2026-12-18',
                sellerName: '商店',
                total: '100',
                verified: true,
              ),
            ],
          ),
        );
      final settingsStore = InMemorySettingsStore();
      await settingsStore.savePreferences(
        AppPreferences(
          sheetTarget: const SpreadsheetTarget(
            spreadsheetId: 'demo-sheet-1',
            spreadsheetTitle: '2026_公司報帳',
            sheetTabName: '12月',
          ),
        ),
      );
      final pendingStore = InMemoryPendingSyncStore();
      await pendingStore.savePendingEntries([
        PendingSyncEntry(
          documentId: 'doc-h1',
          batchId: 'h-1',
          operation: PendingSyncOperation.append,
          enqueuedAt: DateTime(2026, 12, 18),
        ),
      ]);
      final sheets = GoogleSheetsService(
        transport: ToggleableSheetsTransport(),
        accessTokenProvider: () async => 'token',
      );
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: batchStore,
        settingsStore: settingsStore,
        sheetsService: sheets,
        pendingSyncQueue: PendingSyncQueue(
          sheetsService: sheets,
          store: pendingStore,
          clock: FixedClock(DateTime(2026, 12, 19)),
        ),
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      addTearDown(controller.dispose);

      await controller.initialize(loadHistory: false);
      // Background retryPendingSync loads history and syncs doc-h1.
      for (var i = 0; i < 30 && controller.pendingSyncCount > 0; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 10));
      }
      expect(controller.isHistoryLoaded, isTrue);
      expect(controller.pendingSyncCount, 0);
      expect(controller.historyBatches.single.documents.single.synced, isTrue);
    });

    test('deleteDocument cleans PendingSyncQueue, deleteHistoryBatch protects activeBatch, reopenHistoryBatch preserves history images', () async {
      final transport = ToggleableSheetsTransport()..offline = true;
      final sheets = GoogleSheetsService(
        transport: transport,
        accessTokenProvider: () async => 'token',
      );
      final batchStore = InMemoryLocalBatchStore();
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: batchStore,
        sheetsService: sheets,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      addTearDown(controller.dispose);
      await controller.initialize();
      await controller.startBatch('B1');
      await controller.selectSpreadsheetTarget(
        const SpreadsheetTarget(
          spreadsheetId: 'demo-sheet-1',
          spreadsheetTitle: 't',
          sheetTabName: '12月',
        ),
      );
      final b1Id = controller.activeBatch!.id;
      await controller.saveInvoiceDocument(
        InvoiceDocument(
          id: 'd1',
          invoiceNo: 'AA-1',
          date: '2026-12-19',
          sellerName: 's',
          total: '50',
          verified: true,
          imageBytes: Uint8List.fromList([1, 2, 3]),
        ),
      );
      expect(controller.pendingSyncCount, 1);

      // Deleting the document also removes it from PendingSyncQueue.
      await controller.deleteDocument('d1');
      expect(controller.pendingSyncCount, 0);

      // Save another doc, archive B1, create B2, archive B2, reopen B1.
      await controller.saveInvoiceDocument(
        InvoiceDocument(
          id: 'd2',
          invoiceNo: 'AA-2',
          date: '2026-12-19',
          sellerName: 's',
          total: '60',
          imageBytes: Uint8List.fromList([4, 5, 6]),
        ),
      );
      await controller.endActiveBatch();
      await batchStore.saveHistoryBatch(
        Batch(
          id: 'b2-distinct',
          name: 'B2',
          createdAt: DateTime(2026, 12, 20),
          isArchived: true,
        ),
      );
      await controller.initialize();
      const b2Id = 'b2-distinct';

      await controller.reopenHistoryBatch(b1Id);
      // Guard: cannot delete active batch from history.
      await controller.deleteHistoryBatch(b1Id);
      expect(controller.historyBatches.any((b) => b.id == b1Id), isTrue);

      // Switching to B2 with saveCurrent=false must NOT wipe B1's history images.
      await controller.reopenHistoryBatch(b2Id, saveCurrent: false);
      final b1InHistory =
          controller.historyBatches.firstWhere((b) => b.id == b1Id);
      expect(b1InHistory.hasLocalImages, isTrue);

      // signOut clears active & history state.
      await controller.signOut();
      expect(controller.activeBatch, isNull);
      expect(controller.historyBatches, isEmpty);
      expect(controller.isHistoryLoaded, isFalse);
    });

    test('selectSpreadsheetTarget auto-retries pending sync and disconnectDesktop drains outbox to activeBatch', () async {
      final sheets = GoogleSheetsService(
        transport: ToggleableSheetsTransport(),
        accessTokenProvider: () async => 'token',
      );
      final lanClient = LanPairingClient();
      addTearDown(lanClient.dispose);
      final controller = InvoxAppController(
        authClient: FakeGoogleAuthClient(),
        batchStore: InMemoryLocalBatchStore(),
        sheetsService: sheets,
        lanPairingClient: lanClient,
        clock: FixedClock(DateTime(2026, 12, 19)),
      );
      addTearDown(controller.dispose);
      await controller.initialize();
      await controller.startBatch('B-auto');
      // Save verified doc with no sheetTarget -> queued in PendingSyncQueue.
      await controller.saveInvoiceDocument(
        const InvoiceDocument(
          id: 'd-pending',
          invoiceNo: 'CC-1',
          date: '2026-12-19',
          sellerName: 's',
          total: '80',
          verified: true,
        ),
      );
      expect(controller.pendingSyncCount, 1);

      // Selecting spreadsheet target triggers background retryPendingSync.
      await controller.selectSpreadsheetTarget(
        const SpreadsheetTarget(
          spreadsheetId: 'demo-sheet-1',
          spreadsheetTitle: 't',
          sheetTabName: '12月',
        ),
      );
      for (var i = 0; i < 30 && controller.pendingSyncCount > 0; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 10));
      }
      expect(controller.pendingSyncCount, 0);
      expect(controller.activeBatch!.documents.single.synced, isTrue);

      // Sending while disconnected queues into outbox; disconnectDesktop drains to local batch.
      final sent = await controller.sendDocumentToDesktop(
        const InvoiceDocument(
          id: 'd-outbox',
          invoiceNo: 'DD-2',
          date: '2026-12-19',
          sellerName: 's',
          total: '90',
        ),
      );
      expect(sent, isFalse);
      expect(controller.desktopOutboxCount, 1);
      await controller.disconnectDesktop();
      expect(controller.desktopOutboxCount, 0);
      expect(
        controller.activeBatch!.documents.any((d) => d.id == 'd-outbox'),
        isTrue,
      );
    });
  });
}

class _RecordingUrlLauncher implements ExternalUrlLauncher {
  _RecordingUrlLauncher(this.opened);
  final List<Uri> opened;

  @override
  Future<bool> launchExternalUrl(Uri uri) async {
    opened.add(uri);
    return true;
  }
}
