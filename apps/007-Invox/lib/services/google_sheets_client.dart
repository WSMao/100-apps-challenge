import '../domain/field_schema.dart';
import '../domain/models.dart';

/// Non-sensitive Google OAuth scope required by ADR-0003.
const String kGoogleDriveFileScope =
    'https://www.googleapis.com/auth/drive.file';

enum SheetsErrorKind {
  unauthorized,
  rateLimited,
  serverError,
  networkOffline,
  badRequest,
  notFound,
}

class GoogleSheetsException implements Exception {
  const GoogleSheetsException({
    required this.kind,
    required this.message,
    this.statusCode,
  });

  final SheetsErrorKind kind;
  final String message;
  final int? statusCode;

  @override
  String toString() =>
      'GoogleSheetsException($kind, status=$statusCode, message=$message)';
}

class SheetsHttpResponse {
  const SheetsHttpResponse({required this.statusCode, required this.body});

  final int statusCode;
  final Map<String, dynamic> body;
}

/// External HTTP transport boundary for Google Sheets & Drive APIs.
abstract interface class GoogleSheetsTransport {
  Future<SheetsHttpResponse> get(Uri uri, {Map<String, String>? headers});
  Future<SheetsHttpResponse> post(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  });
  Future<SheetsHttpResponse> put(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  });
  Future<SheetsHttpResponse> patch(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  });
}

/// Google Sheets API v4 + Drive API v3 (`drive.file` scope) client.
class GoogleSheetsService {
  GoogleSheetsService({
    required this._transport,
    required this._accessTokenProvider,
  });

  /// Only non-sensitive `drive.file` scope is requested (ADR-0003).
  static const List<String> requiredScopes = [kGoogleDriveFileScope];

  static const String _sheetsBaseUrl =
      'https://sheets.googleapis.com/v4/spreadsheets';
  static const String _driveFilesUrl =
      'https://www.googleapis.com/drive/v3/files';

  final GoogleSheetsTransport _transport;
  final Future<String?> Function() _accessTokenProvider;

  Future<Map<String, String>> _authHeaders() async {
    final token = await _accessTokenProvider();
    return {
      'Content-Type': 'application/json',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  Future<SheetsHttpResponse> _execute(
    Future<SheetsHttpResponse> Function() request,
  ) async {
    final SheetsHttpResponse response;
    try {
      response = await request();
    } on GoogleSheetsException {
      rethrow;
    } catch (error) {
      throw GoogleSheetsException(
        kind: SheetsErrorKind.networkOffline,
        message: error.toString(),
      );
    }

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return response;
    }

    final errorObj = response.body['error'];
    final message = errorObj is Map<String, dynamic>
        ? (errorObj['message']?.toString() ?? 'HTTP ${response.statusCode}')
        : 'HTTP ${response.statusCode}';

    final kind = switch (response.statusCode) {
      401 || 403 => SheetsErrorKind.unauthorized,
      404 => SheetsErrorKind.notFound,
      429 => SheetsErrorKind.rateLimited,
      >= 500 => SheetsErrorKind.serverError,
      _ => SheetsErrorKind.badRequest,
    };

    throw GoogleSheetsException(
      kind: kind,
      statusCode: response.statusCode,
      message: message,
    );
  }

  Future<SpreadsheetTarget> createSpreadsheet({
    required String title,
    String tabName = 'Invox',
  }) async {
    final headers = await _authHeaders();
    final response = await _execute(
      () => _transport.post(
        Uri.parse(_sheetsBaseUrl),
        headers: headers,
        body: {
          'properties': {'title': title},
          'sheets': [
            {
              'properties': {'title': tabName},
            },
          ],
        },
      ),
    );

    final id = response.body['spreadsheetId']?.toString() ?? '';
    final props = response.body['properties'] as Map<String, dynamic>?;
    final resolvedTitle = props?['title']?.toString() ?? title;
    final sheets = response.body['sheets'] as List<dynamic>?;
    String? firstTab;
    if (sheets != null &&
        sheets.isNotEmpty &&
        sheets.first is Map<String, dynamic>) {
      final sheetProps =
          (sheets.first as Map<String, dynamic>)['properties']
              as Map<String, dynamic>?;
      firstTab = sheetProps?['title']?.toString();
    }

    return SpreadsheetTarget(
      spreadsheetId: id,
      spreadsheetTitle: resolvedTitle,
      sheetTabName: firstTab ?? tabName,
    );
  }

  /// Sanitizes a Google Sheet tab title (removes forbidden `: \ / ? * [ ]`,
  /// trims, caps at 100 chars, and deduplicates against [usedTitles]).
  static String sanitizeSheetTabName(String raw, Set<String> usedTitles) {
    var base = raw.replaceAll(RegExp(r'[:\\/?*\[\]]'), ' ').trim();
    if (base.isEmpty) base = '批次';
    if (base.length > 90) base = base.substring(0, 90).trim();
    var candidate = base;
    var suffix = 2;
    while (usedTitles.contains(candidate)) {
      candidate = '$base ($suffix)';
      suffix++;
    }
    usedTitles.add(candidate);
    return candidate;
  }

  /// Creates a single Google Spreadsheet containing one tab per batch in
  /// [batches], writing the enabled [schema] header row and all invoice rows
  /// (with dates formatted using [dateFormat]) into each batch's dedicated tab.
  Future<SpreadsheetTarget> exportBatchesToSpreadsheet({
    required String title,
    required List<Batch> batches,
    required FieldSchema schema,
    InvoiceDateFormat dateFormat = InvoiceDateFormat.isoDash,
  }) async {
    if (batches.isEmpty) {
      return createSpreadsheet(title: title);
    }

    final usedTabs = <String>{};
    final tabNames = [
      for (final batch in batches) sanitizeSheetTabName(batch.name, usedTabs),
    ];

    final headers = await _authHeaders();
    final response = await _execute(
      () => _transport.post(
        Uri.parse(_sheetsBaseUrl),
        headers: headers,
        body: {
          'properties': {'title': title},
          'sheets': [
            for (final tab in tabNames)
              {
                'properties': {'title': tab},
              },
          ],
        },
      ),
    );

    final id = response.body['spreadsheetId']?.toString() ?? '';
    final props = response.body['properties'] as Map<String, dynamic>?;
    final resolvedTitle = props?['title']?.toString() ?? title;
    final enabledFields = schema.enabledFields;
    final headerLabels = [for (final f in enabledFields) f.label];

    for (var i = 0; i < batches.length; i++) {
      final batch = batches[i];
      final tabName = tabNames[i];
      final tabTarget = SpreadsheetTarget(
        spreadsheetId: id,
        spreadsheetTitle: resolvedTitle,
        sheetTabName: tabName,
      );

      await writeHeaderRow(tabTarget, headerLabels);

      if (batch.documents.isEmpty) continue;

      final indexedDocs = [
        for (var idx = 0; idx < batch.documents.length; idx++)
          (idx, batch.documents[idx]),
      ];
      indexedDocs.sort((a, b) {
        final oa = a.$2.scanOrder;
        final ob = b.$2.scanOrder;
        if (oa != null && ob != null && oa != ob) {
          return oa.compareTo(ob);
        }
        if (oa != null && ob == null) return -1;
        if (oa == null && ob != null) return 1;
        return a.$1.compareTo(b.$1);
      });

      final rowValuesList = <List<Object>>[
        for (final (_, doc) in indexedDocs)
          () {
            final map = doc.toFieldValueMap(dateFormat: dateFormat);
            return [
              for (final f in enabledFields)
                _encodeCellValue(f.key, map[f.key] ?? ''),
            ];
          }(),
      ];

      final range = GoogleSheetsService.formatA1Range(tabName, 'A1');
      final uri =
          Uri.parse(
            '$_sheetsBaseUrl/${Uri.encodeComponent(id)}'
            '/values/${Uri.encodeComponent(range)}:append',
          ).replace(
            queryParameters: {
              'valueInputOption': 'RAW',
              'insertDataOption': 'INSERT_ROWS',
            },
          );
      await _execute(
        () => _transport.post(
          uri,
          headers: headers,
          body: {'values': rowValuesList},
        ),
      );
    }

    return SpreadsheetTarget(
      spreadsheetId: id,
      spreadsheetTitle: resolvedTitle,
      sheetTabName: tabNames.first,
    );
  }

  Future<List<SpreadsheetTarget>> listAccessibleSpreadsheets() async {
    final headers = await _authHeaders();
    final uri = Uri.parse(_driveFilesUrl).replace(
      queryParameters: {
        'q': "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
        'fields': 'files(id,name)',
        'orderBy': 'modifiedTime desc',
      },
    );
    final response = await _execute(
      () => _transport.get(uri, headers: headers),
    );
    final files = response.body['files'] as List<dynamic>? ?? const [];
    return [
      for (final entry in files)
        if (entry is Map<String, dynamic>)
          SpreadsheetTarget(
            spreadsheetId: entry['id']?.toString() ?? '',
            spreadsheetTitle: entry['name']?.toString() ?? '未命名試算表',
            sheetTabName: 'Sheet1',
          ),
    ];
  }

  Future<List<String>> listSheetTabs(String spreadsheetId) async {
    final headers = await _authHeaders();
    final uri = Uri.parse(
      '$_sheetsBaseUrl/${Uri.encodeComponent(spreadsheetId)}',
    ).replace(queryParameters: {'fields': 'sheets.properties.title'});
    final response = await _execute(
      () => _transport.get(uri, headers: headers),
    );
    final sheets = response.body['sheets'] as List<dynamic>? ?? const [];
    return [
      for (final sheet in sheets)
        if (sheet is Map<String, dynamic>)
          if ((sheet['properties'] as Map<String, dynamic>?)?['title'] != null)
            (sheet['properties'] as Map<String, dynamic>)['title'].toString(),
    ];
  }

  Future<List<String>> readHeaderRow(SpreadsheetTarget target) async {
    final headers = await _authHeaders();
    final range = GoogleSheetsService.formatA1Range(target.sheetTabName, '1:1');
    final uri = Uri.parse(
      '$_sheetsBaseUrl/${Uri.encodeComponent(target.spreadsheetId)}'
      '/values/${Uri.encodeComponent(range)}',
    );
    final response = await _execute(
      () => _transport.get(uri, headers: headers),
    );
    final values = response.body['values'] as List<dynamic>?;
    if (values == null || values.isEmpty || values.first is! List<dynamic>) {
      return const [];
    }
    return [
      for (final cell in (values.first as List<dynamic>)) cell.toString(),
    ];
  }

  Future<void> writeHeaderRow(
    SpreadsheetTarget target,
    List<String> headerValues,
  ) async {
    final headers = await _authHeaders();
    final range = GoogleSheetsService.formatA1Range(target.sheetTabName, '1:1');
    final uri = Uri.parse(
      '$_sheetsBaseUrl/${Uri.encodeComponent(target.spreadsheetId)}'
      '/values/${Uri.encodeComponent(range)}',
    ).replace(queryParameters: {'valueInputOption': 'RAW'});
    await _execute(
      () => _transport.put(
        uri,
        headers: headers,
        body: {
          'values': [headerValues],
        },
      ),
    );
  }

  /// Appends [document] aligned by Row 1 header names and returns the 1-based row index.
  Future<int> appendDocumentRow({
    required SpreadsheetTarget target,
    required FieldSchema schema,
    required InvoiceDocument document,
  }) async {
    final existingHeaders = await readHeaderRow(target);
    final alignment = alignRowToHeaders(
      existingHeaders: existingHeaders,
      schema: schema,
      valuesByKey: document.toFieldValueMap(),
    );

    if (alignment.headersChanged) {
      await writeHeaderRow(target, alignment.updatedHeaders);
    }

    final headers = await _authHeaders();
    final range = GoogleSheetsService.formatA1Range(target.sheetTabName, 'A1');
    final uri =
        Uri.parse(
          '$_sheetsBaseUrl/${Uri.encodeComponent(target.spreadsheetId)}'
          '/values/${Uri.encodeComponent(range)}:append',
        ).replace(
          queryParameters: {
            'valueInputOption': 'RAW',
            'insertDataOption': 'INSERT_ROWS',
          },
        );

    final response = await _execute(
      () => _transport.post(
        uri,
        headers: headers,
        body: {
          'values': [
            _encodeAlignedRow(
              headers: alignment.updatedHeaders,
              schema: schema,
              rowValues: alignment.rowValues,
            ),
          ],
        },
      ),
    );

    final updates = response.body['updates'] as Map<String, dynamic>?;
    final updatedRange = updates?['updatedRange']?.toString() ?? '';
    return parseRowIndexFromRange(updatedRange);
  }

  /// Updates an existing row [rowIndex] aligned by Row 1 header names.
  Future<int> updateDocumentRow({
    required SpreadsheetTarget target,
    required FieldSchema schema,
    required InvoiceDocument document,
    required int rowIndex,
  }) async {
    final existingHeaders = await readHeaderRow(target);
    final alignment = alignRowToHeaders(
      existingHeaders: existingHeaders,
      schema: schema,
      valuesByKey: document.toFieldValueMap(),
    );

    if (alignment.headersChanged) {
      await writeHeaderRow(target, alignment.updatedHeaders);
    }

    final headers = await _authHeaders();
    final range = GoogleSheetsService.formatA1Range(
      target.sheetTabName,
      'A$rowIndex',
    );
    final uri = Uri.parse(
      '$_sheetsBaseUrl/${Uri.encodeComponent(target.spreadsheetId)}'
      '/values/${Uri.encodeComponent(range)}',
    ).replace(queryParameters: {'valueInputOption': 'RAW'});

    await _execute(
      () => _transport.put(
        uri,
        headers: headers,
        body: {
          'values': [
            _encodeAlignedRow(
              headers: alignment.updatedHeaders,
              schema: schema,
              rowValues: alignment.rowValues,
            ),
          ],
        },
      ),
    );

    return rowIndex;
  }

  Future<int?> _findSheetId(String spreadsheetId, String tabName) async {
    final headers = await _authHeaders();
    final uri = Uri.parse(
      '$_sheetsBaseUrl/${Uri.encodeComponent(spreadsheetId)}',
    ).replace(queryParameters: {'fields': 'sheets.properties(sheetId,title)'});
    final response = await _execute(
      () => _transport.get(uri, headers: headers),
    );
    final sheets = response.body['sheets'] as List<dynamic>? ?? const [];
    for (final sheet in sheets) {
      if (sheet is Map<String, dynamic>) {
        final props = sheet['properties'] as Map<String, dynamic>?;
        if (props?['title']?.toString() == tabName) {
          final id = props?['sheetId'];
          if (id is int) return id;
          if (id is num) return id.toInt();
        }
      }
    }
    return null;
  }

  /// Inserts a new row at 1-based [insertAtRowIndex] (shifting existing rows at
  /// or below it down by 1) and writes [document] aligned by Row 1 headers.
  Future<int> insertDocumentRow({
    required SpreadsheetTarget target,
    required FieldSchema schema,
    required InvoiceDocument document,
    required int insertAtRowIndex,
  }) async {
    final existingHeaders = await readHeaderRow(target);
    final alignment = alignRowToHeaders(
      existingHeaders: existingHeaders,
      schema: schema,
      valuesByKey: document.toFieldValueMap(),
    );

    if (alignment.headersChanged) {
      await writeHeaderRow(target, alignment.updatedHeaders);
    }

    final sheetId = await _findSheetId(
      target.spreadsheetId,
      target.sheetTabName,
    );
    if (sheetId == null) {
      return appendDocumentRow(
        target: target,
        schema: schema,
        document: document,
      );
    }

    final headers = await _authHeaders();
    final batchUpdateUri = Uri.parse(
      '$_sheetsBaseUrl/${Uri.encodeComponent(target.spreadsheetId)}:batchUpdate',
    );
    await _execute(
      () => _transport.post(
        batchUpdateUri,
        headers: headers,
        body: {
          'requests': [
            {
              'insertDimension': {
                'range': {
                  'sheetId': sheetId,
                  'dimension': 'ROWS',
                  'startIndex': insertAtRowIndex - 1,
                  'endIndex': insertAtRowIndex,
                },
                'inheritFromBefore': insertAtRowIndex > 2,
              },
            },
          ],
        },
      ),
    );

    final range = GoogleSheetsService.formatA1Range(
      target.sheetTabName,
      'A$insertAtRowIndex',
    );
    final putUri = Uri.parse(
      '$_sheetsBaseUrl/${Uri.encodeComponent(target.spreadsheetId)}'
      '/values/${Uri.encodeComponent(range)}',
    ).replace(queryParameters: {'valueInputOption': 'RAW'});

    await _execute(
      () => _transport.put(
        putUri,
        headers: headers,
        body: {
          'values': [
            _encodeAlignedRow(
              headers: alignment.updatedHeaders,
              schema: schema,
              rowValues: alignment.rowValues,
            ),
          ],
        },
      ),
    );

    return insertAtRowIndex;
  }

  static const Set<String> _numericFieldKeys = {
    StandardFieldKeys.subtotal,
    StandardFieldKeys.tax,
    StandardFieldKeys.total,
  };

  /// Encodes a single cell value for `valueInputOption=RAW`:
  /// - Dates (including ROC dates like `115-11-28`), Tax IDs with leading
  ///   zeros (`05076416`), and text fields stay verbatim [String]s so Google
  ///   Sheets never misparses ROC years as Gregorian `0115` or strips zeros.
  /// - Pure numeric amount fields (`subtotal`, `tax`, `total`) are encoded as
  ///   JSON numbers so spreadsheet formulas like `=SUM(...)` work natively.
  static Object _encodeCellValue(String? fieldKey, String rawValue) {
    if (fieldKey != null && _numericFieldKeys.contains(fieldKey)) {
      final cleaned = rawValue.trim().replaceAll(',', '');
      if (cleaned.isNotEmpty) {
        final asInt = int.tryParse(cleaned);
        if (asInt != null) return asInt;
        final asDouble = double.tryParse(cleaned);
        if (asDouble != null && asDouble.isFinite) return asDouble;
      }
    }
    return rawValue;
  }

  static List<Object> _encodeAlignedRow({
    required List<String> headers,
    required FieldSchema schema,
    required List<String> rowValues,
  }) {
    final keyByLabel = <String, String>{
      for (final f in schema.fields) f.label.trim(): f.key,
    };
    return [
      for (var i = 0; i < rowValues.length; i++)
        _encodeCellValue(
          i < headers.length ? keyByLabel[headers[i].trim()] : null,
          rowValues[i],
        ),
    ];
  }

  /// Adds a new worksheet tab [tabName] to an existing [spreadsheetId].
  Future<String> addSheetTab({
    required String spreadsheetId,
    required String tabName,
  }) async {
    final trimmed = tabName.trim();
    final safeName = trimmed.isEmpty ? '發票紀錄' : trimmed;
    final headers = await _authHeaders();
    final batchUpdateUri = Uri.parse(
      '$_sheetsBaseUrl/${Uri.encodeComponent(spreadsheetId)}:batchUpdate',
    );
    await _execute(
      () => _transport.post(
        batchUpdateUri,
        headers: headers,
        body: {
          'requests': [
            {
              'addSheet': {
                'properties': {'title': safeName},
              },
            },
          ],
        },
      ),
    );
    return safeName;
  }

  /// Moves [spreadsheetId] to the Google Drive trash (`drive.file` scope).
  Future<void> trashSpreadsheet(String spreadsheetId) async {
    final headers = await _authHeaders();
    final uri = Uri.parse(
      '$_driveFilesUrl/${Uri.encodeComponent(spreadsheetId)}',
    );
    await _execute(
      () => _transport.patch(
        uri,
        headers: headers,
        body: const {'trashed': true},
      ),
    );
  }

  /// Renames a Google Spreadsheet's document title via Sheets API `batchUpdate`.
  Future<String> renameSpreadsheet({
    required String spreadsheetId,
    required String newTitle,
  }) async {
    final trimmed = newTitle.trim();
    if (trimmed.isEmpty) {
      throw const GoogleSheetsException(
        kind: SheetsErrorKind.badRequest,
        message: '試算表檔名不可為空',
      );
    }
    final headers = await _authHeaders();
    final uri = Uri.parse(
      '$_sheetsBaseUrl/${Uri.encodeComponent(spreadsheetId)}:batchUpdate',
    );
    await _execute(
      () => _transport.post(
        uri,
        headers: headers,
        body: {
          'requests': [
            {
              'updateSpreadsheetProperties': {
                'properties': {'title': trimmed},
                'fields': 'title',
              },
            },
          ],
        },
      ),
    );
    return trimmed;
  }

  /// Renames an existing worksheet tab inside [spreadsheetId].
  Future<String> renameSheetTab({
    required String spreadsheetId,
    required String oldTabName,
    required String newTabName,
  }) async {
    final trimmed = newTabName.trim();
    if (trimmed.isEmpty) {
      throw const GoogleSheetsException(
        kind: SheetsErrorKind.badRequest,
        message: '工作表名稱不可為空',
      );
    }
    if (trimmed == oldTabName) return trimmed;
    final sheetId = await _findSheetId(spreadsheetId, oldTabName);
    if (sheetId == null) {
      throw GoogleSheetsException(
        kind: SheetsErrorKind.notFound,
        message: '找不到工作表「$oldTabName」',
      );
    }
    final headers = await _authHeaders();
    final uri = Uri.parse(
      '$_sheetsBaseUrl/${Uri.encodeComponent(spreadsheetId)}:batchUpdate',
    );
    await _execute(
      () => _transport.post(
        uri,
        headers: headers,
        body: {
          'requests': [
            {
              'updateSheetProperties': {
                'properties': {'sheetId': sheetId, 'title': trimmed},
                'fields': 'title',
              },
            },
          ],
        },
      ),
    );
    return trimmed;
  }

  /// Physically deletes the 1-based [rowIndex] from [target] using
  /// `batchUpdate` (`deleteDimension`), shifting rows below it up by 1.
  Future<void> deleteDocumentRow({
    required SpreadsheetTarget target,
    required int rowIndex,
  }) async {
    if (rowIndex < 2) return; // Never delete Row 1 header.
    final sheetId = await _findSheetId(
      target.spreadsheetId,
      target.sheetTabName,
    );
    if (sheetId == null) return;

    final headers = await _authHeaders();
    final batchUpdateUri = Uri.parse(
      '$_sheetsBaseUrl/${Uri.encodeComponent(target.spreadsheetId)}:batchUpdate',
    );
    await _execute(
      () => _transport.post(
        batchUpdateUri,
        headers: headers,
        body: {
          'requests': [
            {
              'deleteDimension': {
                'range': {
                  'sheetId': sheetId,
                  'dimension': 'ROWS',
                  'startIndex': rowIndex - 1,
                  'endIndex': rowIndex,
                },
              },
            },
          ],
        },
      ),
    );
  }

  /// Parses the 1-based starting row index from an A1 range such as `'12月'!A14:G14`.
  static int parseRowIndexFromRange(String a1Range) {
    final bangIdx = a1Range.lastIndexOf('!');
    final cellPart = bangIdx >= 0 ? a1Range.substring(bangIdx + 1) : a1Range;
    final match = RegExp(r'[A-Za-z]+(\d+)').firstMatch(cellPart);
    final row = match == null ? null : int.tryParse(match.group(1) ?? '');
    if (row == null || row < 1) {
      throw GoogleSheetsException(
        kind: SheetsErrorKind.badRequest,
        message: 'Unable to parse row index from range "$a1Range"',
      );
    }
    return row;
  }

  /// Builds an A1 range with the tab name always single-quoted (embedded
  /// single quotes doubled), e.g. `'12月'!A1`.
  static String formatA1Range(String tabName, String cellRange) {
    final escaped = tabName.replaceAll("'", "''");
    return "'$escaped'!$cellRange";
  }

  /// Splits an A1 range into (unquoted tab name, cell range).
  static (String, String?) splitA1Range(String range) {
    final bang = range.lastIndexOf('!');
    if (bang < 0) return (range, null);
    var tab = range.substring(0, bang);
    if (tab.length >= 2 && tab.startsWith("'") && tab.endsWith("'")) {
      tab = tab.substring(1, tab.length - 1).replaceAll("''", "'");
    }
    return (tab, range.substring(bang + 1));
  }
}

/// In-memory demo transport implementing Google Sheets & Drive API contracts
/// for local development without live OAuth tokens.
class LocalDemoGoogleSheetsTransport implements GoogleSheetsTransport {
  final Map<String, String> _titles = {'demo-sheet-1': '2026_公司報帳'};
  final Map<String, Map<String, List<List<String>>>> _sheets = {
    'demo-sheet-1': {'12月': [], '11月': []},
  };
  int _seq = 1;

  List<List<String>> rowsOf(String spreadsheetId, String tabName) {
    final rows = _sheets[spreadsheetId]?[tabName] ?? const <List<String>>[];
    return [for (final r in rows) List<String>.unmodifiable(r)];
  }

  @override
  Future<SheetsHttpResponse> get(
    Uri uri, {
    Map<String, String>? headers,
  }) async {
    final path = uri.path;
    if (path.endsWith('/drive/v3/files')) {
      return SheetsHttpResponse(
        statusCode: 200,
        body: {
          'files': [
            for (final entry in _titles.entries)
              {'id': entry.key, 'name': entry.value},
          ],
        },
      );
    }

    final segments = uri.pathSegments;
    final spIdx = segments.indexOf('spreadsheets');
    if (spIdx >= 0 && spIdx + 1 < segments.length) {
      final spreadsheetId = segments[spIdx + 1];
      final tabs = _sheets[spreadsheetId];
      if (tabs == null) {
        return const SheetsHttpResponse(
          statusCode: 404,
          body: {
            'error': {'message': 'Spreadsheet not found'},
          },
        );
      }

      if (spIdx + 2 < segments.length && segments[spIdx + 2] == 'values') {
        final range = segments[spIdx + 3];
        final tabName = GoogleSheetsService.splitA1Range(range).$1;
        final rows = tabs[tabName] ?? const <List<String>>[];
        if (rows.isEmpty) {
          return SheetsHttpResponse(statusCode: 200, body: {'range': range});
        }
        return SheetsHttpResponse(
          statusCode: 200,
          body: {
            'range': range,
            'values': [rows.first],
          },
        );
      }

      final tabList = tabs.keys.toList();
      return SheetsHttpResponse(
        statusCode: 200,
        body: {
          'sheets': [
            for (var i = 0; i < tabList.length; i++)
              {
                'properties': {'sheetId': i, 'title': tabList[i]},
              },
          ],
        },
      );
    }

    return const SheetsHttpResponse(
      statusCode: 404,
      body: {
        'error': {'message': 'Not found'},
      },
    );
  }

  @override
  Future<SheetsHttpResponse> post(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) async {
    if (uri.path.endsWith('/v4/spreadsheets')) {
      _seq++;
      final id = 'demo-sheet-$_seq';
      final props = body?['properties'] as Map<String, dynamic>?;
      final title = props?['title']?.toString() ?? 'Invox 報帳表';
      final sheets = body?['sheets'] as List<dynamic>?;
      final tabNames = <String>[
        if (sheets != null)
          for (final entry in sheets)
            if (entry is Map<String, dynamic>)
              if (((entry['properties'] as Map<String, dynamic>?)?['title']) !=
                  null)
                (entry['properties'] as Map<String, dynamic>)['title']
                    .toString(),
      ];
      if (tabNames.isEmpty) {
        tabNames.add('Invox');
      }
      _titles[id] = title;
      _sheets[id] = {for (final t in tabNames) t: <List<String>>[]};
      return SheetsHttpResponse(
        statusCode: 200,
        body: {
          'spreadsheetId': id,
          'properties': {'title': title},
          'sheets': [
            for (final t in tabNames)
              {
                'properties': {'title': t},
              },
          ],
        },
      );
    }

    if (uri.pathSegments.isNotEmpty &&
        uri.pathSegments.last.endsWith(':batchUpdate')) {
      final segments = uri.pathSegments;
      final spIdx = segments.indexOf('spreadsheets');
      final spreadsheetId = segments[spIdx + 1].replaceFirst(
        ':batchUpdate',
        '',
      );
      final tabs = _sheets[spreadsheetId];
      if (tabs == null) {
        return const SheetsHttpResponse(
          statusCode: 404,
          body: {
            'error': {'message': 'Spreadsheet not found'},
          },
        );
      }
      final tabNames = tabs.keys.toList();
      final requests = body?['requests'] as List<dynamic>? ?? const [];
      for (final req in requests) {
        if (req is! Map<String, dynamic>) continue;
        final del = req['deleteDimension'] as Map<String, dynamic>?;
        if (del != null) {
          final range = del['range'] as Map<String, dynamic>?;
          final sheetId = (range?['sheetId'] as num?)?.toInt() ?? 0;
          final startIdx = (range?['startIndex'] as num?)?.toInt() ?? -1;
          final endIdx = (range?['endIndex'] as num?)?.toInt() ?? -1;
          if (sheetId >= 0 && sheetId < tabNames.length) {
            final rows = tabs[tabNames[sheetId]]!;
            if (startIdx >= 0 && startIdx < rows.length && endIdx > startIdx) {
              rows.removeRange(startIdx, endIdx.clamp(startIdx, rows.length));
            }
          }
        }
        final add = req['addSheet'] as Map<String, dynamic>?;
        if (add != null) {
          final title =
              ((add['properties'] as Map<String, dynamic>?)?['title'])
                  ?.toString()
                  .trim() ??
              '';
          if (title.isNotEmpty) {
            tabs.putIfAbsent(title, () => <List<String>>[]);
          }
        }
        final ins = req['insertDimension'] as Map<String, dynamic>?;
        if (ins != null) {
          final range = ins['range'] as Map<String, dynamic>?;
          final sheetId = (range?['sheetId'] as num?)?.toInt() ?? 0;
          final startIdx = (range?['startIndex'] as num?)?.toInt() ?? -1;
          final endIdx = (range?['endIndex'] as num?)?.toInt() ?? -1;
          if (sheetId >= 0 && sheetId < tabNames.length) {
            final rows = tabs[tabNames[sheetId]]!;
            final count = (endIdx - startIdx).clamp(0, 100);
            final clampedStart = startIdx.clamp(0, rows.length);
            for (var c = 0; c < count; c++) {
              rows.insert(clampedStart, <String>[]);
            }
          }
        }
        final updateSpreadsheetProps =
            req['updateSpreadsheetProperties'] as Map<String, dynamic>?;
        if (updateSpreadsheetProps != null) {
          final props =
              updateSpreadsheetProps['properties'] as Map<String, dynamic>?;
          final newTitle = props?['title']?.toString();
          if (newTitle != null &&
              newTitle.isNotEmpty &&
              _titles.containsKey(spreadsheetId)) {
            _titles[spreadsheetId] = newTitle;
          }
        }
        final updateSheetProps =
            req['updateSheetProperties'] as Map<String, dynamic>?;
        if (updateSheetProps != null) {
          final props = updateSheetProps['properties'] as Map<String, dynamic>?;
          final sheetId = (props?['sheetId'] as num?)?.toInt() ?? -1;
          final newTabName = props?['title']?.toString();
          final tabNames = tabs.keys.toList();
          if (newTabName != null &&
              newTabName.isNotEmpty &&
              sheetId >= 0 &&
              sheetId < tabNames.length) {
            final oldName = tabNames[sheetId];
            if (oldName != newTabName) {
              final rebuilt = <String, List<List<String>>>{};
              for (final entry in tabs.entries) {
                rebuilt[entry.key == oldName ? newTabName : entry.key] =
                    entry.value;
              }
              _sheets[spreadsheetId] = rebuilt;
            }
          }
        }
      }
      return const SheetsHttpResponse(statusCode: 200, body: {'replies': []});
    }

    if (uri.pathSegments.isNotEmpty &&
        uri.pathSegments.last.endsWith(':append')) {
      final segments = uri.pathSegments;
      final spIdx = segments.indexOf('spreadsheets');
      final spreadsheetId = segments[spIdx + 1];
      final rawRange = segments[spIdx + 3];
      final range = rawRange.replaceFirst(':append', '');
      final tabName = GoogleSheetsService.splitA1Range(range).$1;
      final rows = _sheets
          .putIfAbsent(spreadsheetId, () => {})
          .putIfAbsent(tabName, () => []);
      final incoming = (body?['values'] as List<dynamic>? ?? const [])
          .map((r) => (r as List<dynamic>).map((c) => c.toString()).toList())
          .toList();
      rows.addAll(incoming);
      final rowIndex = rows.length;
      return SheetsHttpResponse(
        statusCode: 200,
        body: {
          'updates': {'updatedRange': "'$tabName'!A$rowIndex"},
        },
      );
    }

    return const SheetsHttpResponse(
      statusCode: 400,
      body: {
        'error': {'message': 'Unsupported POST endpoint'},
      },
    );
  }

  @override
  Future<SheetsHttpResponse> put(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) async {
    final segments = uri.pathSegments;
    final spIdx = segments.indexOf('spreadsheets');
    final spreadsheetId = segments[spIdx + 1];
    final range = segments[spIdx + 3];
    final parts = GoogleSheetsService.splitA1Range(range);
    final tabName = parts.$1;
    final cellRange = parts.$2 ?? '1:1';
    final rows = _sheets
        .putIfAbsent(spreadsheetId, () => {})
        .putIfAbsent(tabName, () => []);
    final incoming = (body?['values'] as List<dynamic>? ?? const [])
        .map((r) => (r as List<dynamic>).map((c) => c.toString()).toList())
        .toList();
    if (incoming.isNotEmpty) {
      if (cellRange == '1:1') {
        if (rows.isEmpty) {
          rows.add(incoming.first);
        } else {
          rows[0] = incoming.first;
        }
      } else {
        final rowIndex = GoogleSheetsService.parseRowIndexFromRange(range);
        while (rows.length < rowIndex) {
          rows.add(<String>[]);
        }
        rows[rowIndex - 1] = incoming.first;
      }
    }
    return SheetsHttpResponse(statusCode: 200, body: {'updatedRange': range});
  }

  @override
  Future<SheetsHttpResponse> patch(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) async {
    final segments = uri.pathSegments;
    final filesIdx = segments.indexOf('files');
    if (filesIdx >= 0 && filesIdx + 1 < segments.length) {
      final fileId = segments[filesIdx + 1];
      if (body?['trashed'] == true) {
        _titles.remove(fileId);
        _sheets.remove(fileId);
      }
      return SheetsHttpResponse(statusCode: 200, body: {'id': fileId});
    }
    return const SheetsHttpResponse(
      statusCode: 400,
      body: {
        'error': {'message': 'Unsupported PATCH endpoint'},
      },
    );
  }
}
