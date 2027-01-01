import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/application/pending_sync_queue.dart';
import 'package:invox/domain/field_schema.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/services/file_pending_sync_store.dart';
import 'package:invox/services/file_settings_store.dart';
import 'package:invox/services/google_oauth_client.dart';
import 'package:invox/services/http_google_sheets_transport.dart';

import 'fake_secret_store.dart';

void main() {
  group('GoogleOAuthConfig & PKCE', () {
    test('computes reversed iOS callback scheme from iOS client ID', () {
      const config = GoogleOAuthConfig();
      expect(
        config.iosCallbackScheme,
        'com.googleusercontent.apps.889720943641-i0l08gfc83ni5arbmvqurb7cs7bstu3p',
      );
      expect(
        config.desktopClientId,
        '889720943641-vdkflkim32qr925ghvokd7donoj6albk.apps.googleusercontent.com',
      );
    });

    test('computeCodeChallenge matches RFC 7636 S256 test vector', () {
      // RFC 7636 Appendix B test vector
      const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
      expect(
        GoogleOAuthClient.computeCodeChallenge(verifier),
        'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      );
      final randomVerifier = GoogleOAuthClient.generateCodeVerifier();
      expect(randomVerifier.length, 64);
    });
  });

  group('File persistence stores', () {
    test('FileLocalSettingsStore round-trips preferences, schema, and target', () async {
      final tempDir = await Directory.systemTemp.createTemp('invox-prefs-test');
      addTearDown(() => tempDir.delete(recursive: true));

      final store = FileLocalSettingsStore(
        rootDirectory: tempDir,
        secretStore: FakeSecretStore(),
      );
      final schema = FieldSchema.defaults()
          .toggleField(StandardFieldKeys.note, false)
          .addCustomField(label: '專案代號', defaultValue: 'P-2026');
      final prefs = AppPreferences(
        fieldSchema: schema,
        taxReverseEnabled: true,
        pdfHeaderEnabled: false,
        sheetTarget: const SpreadsheetTarget(
          spreadsheetId: 'sheet-abc',
          spreadsheetTitle: '2026 公司報帳',
          sheetTabName: '12月',
        ),
      );

      await store.savePreferences(prefs);
      final loaded = await store.loadPreferences();

      expect(loaded.taxReverseEnabled, isTrue);
      expect(loaded.pdfHeaderEnabled, isFalse);
      expect(loaded.sheetTarget?.spreadsheetId, 'sheet-abc');
      expect(loaded.sheetTarget?.spreadsheetTitle, '2026 公司報帳');
      expect(loaded.sheetTarget?.sheetTabName, '12月');
      expect(
        loaded.fieldSchema.fields.any(
          (f) => f.label == '專案代號' && f.defaultValue == 'P-2026',
        ),
        isTrue,
      );
      expect(
        loaded.fieldSchema.fields
            .firstWhere((f) => f.key == StandardFieldKeys.note)
            .enabled,
        isFalse,
      );
    });

    test('FileLocalPendingSyncStore round-trips queued entries', () async {
      final tempDir = await Directory.systemTemp.createTemp('invox-sync-test');
      addTearDown(() => tempDir.delete(recursive: true));

      final store = FileLocalPendingSyncStore(rootDirectory: tempDir);
      final entries = [
        PendingSyncEntry(
          documentId: 'doc-1',
          batchId: 'batch-1',
          operation: PendingSyncOperation.append,
          enqueuedAt: DateTime.utc(2026, 12, 20, 10, 0),
          attempts: 2,
          lastError: 'offline',
        ),
        PendingSyncEntry(
          documentId: 'doc-2',
          batchId: 'batch-1',
          operation: PendingSyncOperation.update,
          enqueuedAt: DateTime.utc(2026, 12, 20, 10, 5),
        ),
      ];

      await store.savePendingEntries(entries);
      final loaded = await store.loadPendingEntries();

      expect(loaded.length, 2);
      expect(loaded[0].documentId, 'doc-1');
      expect(loaded[0].operation, PendingSyncOperation.append);
      expect(loaded[0].attempts, 2);
      expect(loaded[0].lastError, 'offline');
      expect(loaded[1].documentId, 'doc-2');
      expect(loaded[1].operation, PendingSyncOperation.update);
    });
  });

  group('HttpGoogleSheetsTransport', () {
    test('performs real HTTP GET/POST/PUT with headers and JSON body', () async {
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      addTearDown(() => server.close(force: true));

      server.listen((request) async {
        final auth = request.headers.value('authorization');
        final rawBody = await utf8.decoder.bind(request).join();
        request.response
          ..statusCode = 200
          ..headers.contentType = ContentType.json
          ..write(
            jsonEncode({
              'method': request.method,
              'path': request.uri.path,
              'auth': auth,
              'received': rawBody.isEmpty ? null : jsonDecode(rawBody),
            }),
          );
        await request.response.close();
      });

      final transport = HttpGoogleSheetsTransport();
      final base = Uri.parse('http://127.0.0.1:${server.port}/v4/spreadsheets');

      final getRes = await transport.get(
        base,
        headers: {'Authorization': 'Bearer tok-1'},
      );
      expect(getRes.statusCode, 200);
      expect(getRes.body['method'], 'GET');
      expect(getRes.body['auth'], 'Bearer tok-1');

      final postRes = await transport.post(
        base,
        headers: {'Authorization': 'Bearer tok-2'},
        body: {'title': 'Invox'},
      );
      expect(postRes.statusCode, 200);
      expect(postRes.body['method'], 'POST');
      expect((postRes.body['received'] as Map)['title'], 'Invox');

      final putRes = await transport.put(
        base,
        headers: {'Authorization': 'Bearer tok-3'},
        body: {'values': [['A', 'B']]},
      );
      expect(putRes.statusCode, 200);
      expect(putRes.body['method'], 'PUT');
    });
  });
}
