import 'dart:convert';
import 'dart:io';

import 'google_sheets_client.dart';

/// Production `dart:io` [HttpClient] implementation of [GoogleSheetsTransport]
/// for live Google Sheets API v4 & Drive API v3 calls.
class HttpGoogleSheetsTransport implements GoogleSheetsTransport {
  HttpGoogleSheetsTransport({
    HttpClient? httpClient,
    this.timeout = const Duration(seconds: 20),
  }) : _client = httpClient ?? HttpClient();

  final HttpClient _client;
  final Duration timeout;

  @override
  Future<SheetsHttpResponse> get(Uri uri, {Map<String, String>? headers}) {
    return _send('GET', uri, headers: headers);
  }

  @override
  Future<SheetsHttpResponse> post(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) {
    return _send('POST', uri, headers: headers, body: body);
  }

  @override
  Future<SheetsHttpResponse> put(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) {
    return _send('PUT', uri, headers: headers, body: body);
  }

  @override
  Future<SheetsHttpResponse> patch(
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) {
    return _send('PATCH', uri, headers: headers, body: body);
  }

  Future<SheetsHttpResponse> _send(
    String method,
    Uri uri, {
    Map<String, String>? headers,
    Map<String, dynamic>? body,
  }) async {
    final request = await _client.openUrl(method, uri).timeout(timeout);
    headers?.forEach((name, value) {
      request.headers.set(name, value);
    });
    if (body != null) {
      final encoded = utf8.encode(jsonEncode(body));
      request.headers.contentType = ContentType.json;
      request.contentLength = encoded.length;
      request.add(encoded);
    }

    final response = await request.close().timeout(timeout);
    final rawText = await response.transform(utf8.decoder).join().timeout(timeout);
    Map<String, dynamic> parsed = const {};
    if (rawText.trim().isNotEmpty) {
      try {
        final decoded = jsonDecode(rawText);
        if (decoded is Map<String, dynamic>) {
          parsed = decoded;
        } else if (decoded is Map) {
          parsed = decoded.cast<String, dynamic>();
        }
      } catch (_) {
        parsed = {'raw': rawText};
      }
    }
    return SheetsHttpResponse(statusCode: response.statusCode, body: parsed);
  }
}
