import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/field_schema.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/services/google_sheets_client.dart';

class RecordedHttpCall {
  const RecordedHttpCall({
    required this.method,
    required this.uri,
    this.headers,
    this.body,
  });

  final String method;
  final Uri uri;
  final Map<String, String>? headers;
  final Map<String, dynamic>? body;
}

class StubGoogleSheetsTransport implements GoogleSheetsTransport {
  final List<RecordedHttpCall> calls = [];
  final List<Future<SheetsHttpResponse> Function(RecordedHttpCall call)>
  handlers = [];

  void enqueue(
    Future<SheetsHttpResponse> Function(RecordedHttpCall call) handler,
  ) {
    handlers.add(handler);
  }

  void enqueueResponse(int statusCode, Map<String, dynamic> body) {
    enqueue((_) async => SheetsHttpResponse(statusCode: statusCode, body: body));
  }

  Future<SheetsHttpResponse> _dispatch(RecordedHttpCall call) {
    calls.add(call);
    if (handlers.isEmpty) {
      throw StateError('No stubbed HTTP response for ${call.method} ${call.uri}');
    }
    return handlers.removeAt(0)(call);
  }

  @override
  Future<SheetsHttpResponse> get(Uri uri, {Map<String, String>? headers}) {
    return _dispatch(RecordedHttpCall(method: 'GET', uri: uri, headers: headers));
  }

  @override
  Future<SheetsHttpResponse> post(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) {
    return _dispatch(
      RecordedHttpCall(method: 'POST', uri: uri, headers: headers, body: body),
    );
  }

  @override
  Future<SheetsHttpResponse> put(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) {
    return _dispatch(
      RecordedHttpCall(method: 'PUT', uri: uri, headers: headers, body: body),
    );
  }

  @override
  Future<SheetsHttpResponse> patch(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) {
    return _dispatch(
      RecordedHttpCall(method: 'PATCH', uri: uri, headers: headers, body: body),
    );
  }
}

void main() {
  a1RangeTests();
  group('GoogleSheetsService HTTP contract (drive.file scope)', () {
    test('exposes only non-sensitive drive.file scope per ADR-0003', () {
      expect(
        GoogleSheetsService.requiredScopes,
        const ['https://www.googleapis.com/auth/drive.file'],
      );
    });

    test('createSpreadsheet creates a new Invox spreadsheet and returns SpreadsheetTarget', () async {
      final transport = StubGoogleSheetsTransport()
        ..enqueueResponse(200, {
          'spreadsheetId': 'sheet-new-001',
          'properties': {'title': '2026 公司報帳'},
          'sheets': [
            {
              'properties': {'title': '12月'},
            },
          ],
        });

      final service = GoogleSheetsService(
        transport: transport,
        accessTokenProvider: () async => 'test-token',
      );

      final target = await service.createSpreadsheet(
        title: '2026 公司報帳',
        tabName: '12月',
      );

      expect(target.spreadsheetId, 'sheet-new-001');
      expect(target.spreadsheetTitle, '2026 公司報帳');
      expect(target.sheetTabName, '12月');
      expect(
        target.spreadsheetUrl,
        'https://docs.google.com/spreadsheets/d/sheet-new-001',
      );
      expect(transport.calls.single.method, 'POST');
      expect(
        transport.calls.single.headers?['Authorization'],
        'Bearer test-token',
      );
    });

    test('listAccessibleSpreadsheets and listSheetTabs allow picking existing sheet and tab', () async {
      final transport = StubGoogleSheetsTransport()
        ..enqueueResponse(200, {
          'files': [
            {'id': 'sp-1', 'name': '2026_公司報帳'},
            {'id': 'sp-2', 'name': '差旅費明細'},
          ],
        })
        ..enqueueResponse(200, {
          'sheets': [
            {
              'properties': {'title': '11月'},
            },
            {
              'properties': {'title': '12月'},
            },
          ],
        });

      final service = GoogleSheetsService(
        transport: transport,
        accessTokenProvider: () async => 'test-token',
      );

      final files = await service.listAccessibleSpreadsheets();
      expect(files.map((f) => f.spreadsheetId), ['sp-1', 'sp-2']);
      expect(files.map((f) => f.spreadsheetTitle), ['2026_公司報帳', '差旅費明細']);

      final tabs = await service.listSheetTabs('sp-1');
      expect(tabs, ['11月', '12月']);
    });

    test('appendDocumentRow auto-writes Row 1 headers when sheet is empty and returns parsed row index', () async {
      final transport = StubGoogleSheetsTransport()
        // 1. GET Row 1 headers -> empty sheet
        ..enqueueResponse(200, {'range': '12月!1:1'})
        // 2. PUT Row 1 headers
        ..enqueueResponse(200, {'updatedRange': '12月!A1:G1'})
        // 3. POST append row
        ..enqueueResponse(200, {
          'updates': {'updatedRange': "'12月'!A2:G2"},
        });

      final service = GoogleSheetsService(
        transport: transport,
        accessTokenProvider: () async => 'test-token',
      );
      final target = const SpreadsheetTarget(
        spreadsheetId: 'sp-1',
        spreadsheetTitle: '2026_公司報帳',
        sheetTabName: '12月',
      );
      final schema = FieldSchema.defaults();
      const doc = InvoiceDocument(
        id: 'doc-1',
        invoiceNo: 'AB-48291035',
        date: '2026-12-19',
        sellerName: '統一超商',
        sellerTaxId: '24536806',
        total: '185',
        note: '會議咖啡',
      );

      final rowIndex = await service.appendDocumentRow(
        target: target,
        schema: schema,
        document: doc,
      );

      expect(rowIndex, 2);
      expect(transport.calls.length, 3);
      expect(transport.calls[1].method, 'PUT');
      expect(transport.calls[1].body?['values'], [
        ['日期', '發票號碼', '賣方統編', '未稅金額', '稅額', '總計金額', '備註'],
      ]);
      expect(transport.calls[2].method, 'POST');
      expect(
        transport.calls[2].uri.queryParameters['valueInputOption'],
        'RAW',
      );
      expect(transport.calls[2].body?['values'], [
        ['2026-12-19', 'AB-48291035', '24536806', '', '', 185, '會議咖啡'],
      ]);
    });

    test('updateDocumentRow aligns to existing headers, appends new column on rightmost, and PUTs exact row', () async {
      final transport = StubGoogleSheetsTransport()
        // 1. GET Row 1 headers (existing order differs from schema, missing 類別)
        ..enqueueResponse(200, {
          'values': [
            ['發票號碼', '日期', '總計金額', '備註'],
          ],
        })
        // 2. PUT Row 1 headers with newly added columns on rightmost
        ..enqueueResponse(200, {'updatedRange': '12月!A1:H1'})
        // 3. PUT row 14
        ..enqueueResponse(200, {'updatedRange': '12月!A14:H14'});

      final service = GoogleSheetsService(
        transport: transport,
        accessTokenProvider: () async => 'test-token',
      );
      final target = const SpreadsheetTarget(
        spreadsheetId: 'sp-1',
        spreadsheetTitle: '2026_公司報帳',
        sheetTabName: '12月',
      );
      final schema = FieldSchema.defaults().addCustomField(
        label: '類別',
        defaultValue: '交際費',
      );
      const doc = InvoiceDocument(
        id: 'doc-14',
        invoiceNo: 'EF-11203948',
        date: '2026-12-18',
        sellerName: '台灣中油',
        sellerTaxId: '53091822',
        subtotal: '952',
        tax: '48',
        total: '1000',
        note: '公務車加油（已修正）',
        sheetRowIndex: 14,
      );

      final updatedRow = await service.updateDocumentRow(
        target: target,
        schema: schema,
        document: doc,
        rowIndex: 14,
      );

      expect(updatedRow, 14);
      expect(transport.calls[1].body?['values'], [
        ['發票號碼', '日期', '總計金額', '備註', '賣方統編', '未稅金額', '稅額', '類別'],
      ]);
      expect(transport.calls[2].method, 'PUT');
      expect(transport.calls[2].uri.toString(), contains('A14'));
      expect(
        transport.calls[2].uri.queryParameters['valueInputOption'],
        'RAW',
      );
      expect(transport.calls[2].body?['values'], [
        [
          'EF-11203948',
          '2026-12-18',
          1000,
          '公務車加油（已修正）',
          '53091822',
          952,
          48,
          '交際費',
        ],
      ]);
    });

    test('maps 401, 429, 500, and offline transport errors to typed GoogleSheetsException', () async {
      final target = const SpreadsheetTarget(
        spreadsheetId: 'sp-1',
        spreadsheetTitle: '2026_公司報帳',
        sheetTabName: '12月',
      );

      for (final scenario in [
        (401, SheetsErrorKind.unauthorized),
        (429, SheetsErrorKind.rateLimited),
        (500, SheetsErrorKind.serverError),
      ]) {
        final transport = StubGoogleSheetsTransport()
          ..enqueueResponse(scenario.$1, {
            'error': {'message': 'HTTP ${scenario.$1}'},
          });
        final service = GoogleSheetsService(
          transport: transport,
          accessTokenProvider: () async => 'test-token',
        );

        await expectLater(
          () => service.readHeaderRow(target),
          throwsA(
            isA<GoogleSheetsException>()
                .having((e) => e.kind, 'kind', scenario.$2)
                .having((e) => e.statusCode, 'statusCode', scenario.$1),
          ),
        );
      }

      // Offline / network transport failure
      final offlineTransport = StubGoogleSheetsTransport()
        ..enqueue((_) => Future.error(Exception('SocketException: Offline')));
      final offlineService = GoogleSheetsService(
        transport: offlineTransport,
        accessTokenProvider: () async => 'test-token',
      );
      await expectLater(
        () => offlineService.readHeaderRow(target),
        throwsA(
          isA<GoogleSheetsException>().having(
            (e) => e.kind,
            'kind',
            SheetsErrorKind.networkOffline,
          ),
        ),
      );
    });
  });
}

void a1RangeTests() {
  group('A1 range handling', () {
    test('parseRowIndexFromRange throws on unparseable range', () {
      expect(
        () => GoogleSheetsService.parseRowIndexFromRange('garbage'),
        throwsA(isA<GoogleSheetsException>()),
      );
      expect(
        GoogleSheetsService.parseRowIndexFromRange("'12月'!A14:G14"),
        14,
      );
    });

    test('formatA1Range quotes and escapes tab names', () {
      expect(GoogleSheetsService.formatA1Range('12月', 'A1'), "'12月'!A1");
      expect(
        GoogleSheetsService.formatA1Range("O'Brien", '1:1'),
        "'O''Brien'!1:1",
      );
      expect(
        GoogleSheetsService.splitA1Range("'O''Brien'!1:1"),
        ("O'Brien", '1:1'),
      );
    });
  });
}
