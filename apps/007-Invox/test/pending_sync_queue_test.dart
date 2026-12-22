import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/pending_sync_queue.dart';
import 'package:invox/domain/field_schema.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/services/google_sheets_client.dart';

import 'fakes.dart';

class ToggleableSheetsTransport implements GoogleSheetsTransport {
  ToggleableSheetsTransport({GoogleSheetsTransport? delegate})
    : _delegate = delegate ?? LocalDemoGoogleSheetsTransport();

  final GoogleSheetsTransport _delegate;
  int? failWithStatusCode;
  bool offline = false;
  int appendCalls = 0;
  int updateRowCalls = 0;

  Future<SheetsHttpResponse> _guard(
    Future<SheetsHttpResponse> Function() fn,
  ) async {
    if (offline) {
      throw Exception('SocketException: Network unreachable');
    }
    if (failWithStatusCode != null) {
      return SheetsHttpResponse(
        statusCode: failWithStatusCode!,
        body: {
          'error': {'message': 'Simulated HTTP $failWithStatusCode'},
        },
      );
    }
    return fn();
  }

  @override
  Future<SheetsHttpResponse> get(Uri uri, {Map<String, String>? headers}) {
    return _guard(() => _delegate.get(uri, headers: headers));
  }

  @override
  Future<SheetsHttpResponse> post(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) {
    return _guard(() {
      if (uri.pathSegments.isNotEmpty &&
          uri.pathSegments.last.endsWith(':append')) {
        appendCalls++;
      }
      return _delegate.post(uri, headers: headers, body: body);
    });
  }

  @override
  Future<SheetsHttpResponse> put(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) {
    return _guard(() {
      if (!uri.path.contains('1%3A1') && !uri.path.contains('1:1')) {
        updateRowCalls++;
      }
      return _delegate.put(uri, headers: headers, body: body);
    });
  }

  @override
  Future<SheetsHttpResponse> patch(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) {
    return _guard(() => _delegate.patch(uri, headers: headers, body: body));
  }
}

void main() {
  targetScopedTests();
  const target = SpreadsheetTarget(
    spreadsheetId: 'demo-sheet-1',
    spreadsheetTitle: '2026_公司報帳',
    sheetTabName: '12月',
  );

  group('PendingSyncQueue', () {
    test('syncs immediately when online and stores returned sheetRowIndex', () async {
      final transport = ToggleableSheetsTransport();
      final sheets = GoogleSheetsService(
        transport: transport,
        accessTokenProvider: () async => 'token',
      );
      final store = InMemoryPendingSyncStore();
      final queue = PendingSyncQueue(
        sheetsService: sheets,
        store: store,
        clock: FixedClock(DateTime(2026, 12, 19, 10, 0)),
      );
      await queue.initialize();

      const doc = InvoiceDocument(
        id: 'doc-1',
        invoiceNo: 'AB-12345678',
        date: '2026-12-19',
        sellerName: '統一超商',
        total: '185',
      );

      final result = await queue.syncDocument(
        target: target,
        schema: FieldSchema.defaults(),
        batchId: 'batch-1',
        document: doc,
      );

      expect(result.synced, isTrue);
      expect(result.sheetRowIndex, 2);
      expect(queue.pendingCount, 0);
      expect(transport.appendCalls, 1);
    });

    test('queues idempotently on offline/500 failure and retries successfully when online', () async {
      final transport = ToggleableSheetsTransport()..offline = true;
      final sheets = GoogleSheetsService(
        transport: transport,
        accessTokenProvider: () async => 'token',
      );
      final store = InMemoryPendingSyncStore();
      final queue = PendingSyncQueue(
        sheetsService: sheets,
        store: store,
        clock: FixedClock(DateTime(2026, 12, 19, 10, 0)),
      );
      await queue.initialize();

      final docs = <String, InvoiceDocument>{
        'doc-1': const InvoiceDocument(
          id: 'doc-1',
          invoiceNo: 'AB-11111111',
          date: '2026-12-19',
          sellerName: '全家',
          total: '120',
        ),
      };

      // First offline write queues doc-1
      docs['doc-1'] = await queue.syncDocument(
        target: target,
        schema: FieldSchema.defaults(),
        batchId: 'batch-1',
        document: docs['doc-1']!,
      );
      expect(docs['doc-1']!.synced, isFalse);
      expect(docs['doc-1']!.sheetRowIndex, isNull);
      expect(queue.pendingCount, 1);

      // Editing doc-1 again while still offline updates queue idempotently (still 1 entry)
      transport.offline = false;
      transport.failWithStatusCode = 500;
      docs['doc-1'] = await queue.syncDocument(
        target: target,
        schema: FieldSchema.defaults(),
        batchId: 'batch-1',
        document: docs['doc-1']!.copyWith(total: '150'),
      );
      expect(queue.pendingCount, 1);

      // Network recovers -> retryAll flushes queue and updates document
      transport.failWithStatusCode = null;
      final retryResult = await queue.retryAll(
        target: target,
        schema: FieldSchema.defaults(),
        resolveDocument: (id) => docs[id],
        onDocumentSynced: (updated) async {
          docs[updated.id] = updated;
        },
      );

      expect(retryResult.succeededCount, 1);
      expect(retryResult.failedCount, 0);
      expect(retryResult.remainingCount, 0);
      expect(queue.pendingCount, 0);
      expect(docs['doc-1']!.synced, isTrue);
      expect(docs['doc-1']!.sheetRowIndex, 2);
      expect(transport.appendCalls, 1);
    });

    test('subsequent edit of synced document updates original row in-place and retries as update if offline', () async {
      final transport = ToggleableSheetsTransport();
      final sheets = GoogleSheetsService(
        transport: transport,
        accessTokenProvider: () async => 'token',
      );
      final store = InMemoryPendingSyncStore();
      final queue = PendingSyncQueue(
        sheetsService: sheets,
        store: store,
        clock: FixedClock(DateTime(2026, 12, 19, 10, 0)),
      );
      await queue.initialize();

      // 1. Initial sync -> appends row 2
      var doc = await queue.syncDocument(
        target: target,
        schema: FieldSchema.defaults(),
        batchId: 'batch-1',
        document: const InvoiceDocument(
          id: 'doc-1',
          invoiceNo: 'CD-22222222',
          date: '2026-12-19',
          sellerName: '大安文具行',
          total: '500',
        ),
      );
      expect(doc.sheetRowIndex, 2);
      expect(transport.appendCalls, 1);

      // 2. Edit while offline -> queues update operation, keeps sheetRowIndex = 2
      transport.failWithStatusCode = 429;
      doc = await queue.syncDocument(
        target: target,
        schema: FieldSchema.defaults(),
        batchId: 'batch-1',
        document: doc.copyWith(total: '520'),
      );
      expect(doc.synced, isFalse);
      expect(doc.sheetRowIndex, 2);
      expect(queue.pendingEntries.single.operation, PendingSyncOperation.update);

      // 3. Recover -> retryAll calls PUT on row 2 instead of appending a duplicate row
      transport.failWithStatusCode = null;
      await queue.retryAll(
        target: target,
        schema: FieldSchema.defaults(),
        resolveDocument: (_) => doc,
        onDocumentSynced: (updated) async {
          doc = updated;
        },
      );

      expect(doc.synced, isTrue);
      expect(doc.sheetRowIndex, 2);
      expect(transport.appendCalls, 1);
      expect(transport.updateRowCalls, 1);
      expect(queue.pendingCount, 0);
    });
  });
}

void targetScopedTests() {
  const tabA = SpreadsheetTarget(
    spreadsheetId: 'demo-sheet-1',
    spreadsheetTitle: 't',
    sheetTabName: '12月',
  );
  const tabB = SpreadsheetTarget(
    spreadsheetId: 'demo-sheet-1',
    spreadsheetTitle: 't',
    sheetTabName: '11月',
  );
  const doc = InvoiceDocument(
    id: 'doc-1',
    invoiceNo: 'AB-12345678',
    date: '2026-12-19',
    sellerName: 's',
    total: '185',
  );

  PendingSyncQueue build(ToggleableSheetsTransport t) => PendingSyncQueue(
        sheetsService: GoogleSheetsService(
          transport: t,
          accessTokenProvider: () async => 'token',
        ),
        store: InMemoryPendingSyncStore(),
        clock: FixedClock(DateTime(2026, 12, 19)),
      );

  group('PendingSyncQueue target-scoped writes', () {
    test('changing target appends instead of updating the old row index', () async {
      final transport = ToggleableSheetsTransport();
      final queue = build(transport);
      await queue.initialize();
      final first = await queue.syncDocument(
        target: tabA,
        schema: FieldSchema.defaults(),
        batchId: 'b',
        document: doc,
      );
      expect(first.syncedSheetTabName, '12月');
      final again = await queue.syncDocument(
        target: tabA,
        schema: FieldSchema.defaults(),
        batchId: 'b',
        document: first,
      );
      expect(transport.appendCalls, 1);
      expect(again.sheetRowIndex, first.sheetRowIndex);
      final moved = await queue.syncDocument(
        target: tabB,
        schema: FieldSchema.defaults(),
        batchId: 'b',
        document: again,
      );
      expect(transport.appendCalls, 2);
      expect(moved.syncedSheetTabName, '11月');
    });

    test('removeEntry drops the queued document; retryAll resolves per-batch target', () async {
      final transport = ToggleableSheetsTransport()..offline = true;
      final queue = build(transport);
      await queue.initialize();
      await queue.syncDocument(
        target: tabA,
        schema: FieldSchema.defaults(),
        batchId: 'b1',
        document: doc,
      );
      expect(queue.pendingCount, 1);
      transport.offline = false;
      final synced = <InvoiceDocument>[];
      final result = await queue.retryAll(
        target: null,
        schema: FieldSchema.defaults(),
        resolveDocument: (_) => doc,
        resolveTarget: (batchId) => batchId == 'b1' ? tabB : null,
        onDocumentSynced: (d) async => synced.add(d),
      );
      expect(result.succeededCount, 1);
      expect(synced.single.syncedSheetTabName, '11月');

      transport.offline = true;
      await queue.syncDocument(
        target: tabA,
        schema: FieldSchema.defaults(),
        batchId: 'b1',
        document: const InvoiceDocument(
          id: 'doc-2',
          invoiceNo: 'X',
          date: '2026-12-19',
          sellerName: 's',
          total: '1',
        ),
      );
      expect(queue.pendingCount, 1);
      await queue.removeEntry('doc-2');
      expect(queue.pendingCount, 0);
    });
  });
}
