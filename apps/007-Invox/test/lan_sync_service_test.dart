import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/services/lan_sync_service.dart';

void main() {
  group('LanPairingServer', () {
    late LanPairingServer server;

    tearDown(() async {
      await server.stop();
    });

    test('starts on loopback and exposes valid v1 QR pairing payload', () async {
      server = LanPairingServer(
        bindAddress: InternetAddress.loopbackIPv4,
        port: 0,
      );

      final info = await server.start();
      expect(server.isRunning, isTrue);
      expect(info.host, '127.0.0.1');
      expect(info.port, greaterThan(0));
      expect(info.token, matches(RegExp(r'^\d{6}$')));

      final decoded = jsonDecode(info.toQrPayloadJson()) as Map<String, Object?>;
      expect(decoded['v'], 1);
      expect(decoded['host'], '127.0.0.1');
      expect(decoded['port'], info.port);
      expect(decoded['token'], info.token);
    });

    test('rejects WebSocket connection with wrong token (HTTP 401)', () async {
      server = LanPairingServer(
        bindAddress: InternetAddress.loopbackIPv4,
        port: 0,
        initialToken: '123456',
      );
      final info = await server.start();

      final client = HttpClient();
      try {
        final req = await client.getUrl(
          Uri.parse('http://${info.host}:${info.port}/ws?token=999999'),
        );
        final resp = await req.close();
        expect(resp.statusCode, HttpStatus.unauthorized);
        expect(server.isClientConnected, isFalse);
      } finally {
        client.close(force: true);
      }
    });

    test('accepts valid token and receives invoice payload into callback', () async {
      final received = Completer<InvoiceDocument>();
      server = LanPairingServer(
        bindAddress: InternetAddress.loopbackIPv4,
        port: 0,
        initialToken: '654321',
        onInvoiceReceived: (doc) {
          if (!received.isCompleted) {
            received.complete(doc);
          }
        },
      );
      final info = await server.start();

      final ws = await WebSocket.connect(
        'ws://${info.host}:${info.port}/ws?token=654321&device=iPhone%2016',
      );
      try {
        final messages = <Map<String, Object?>>[];
        final ackCompleter = Completer<Map<String, Object?>>();
        ws.listen((event) {
          final map = (jsonDecode(event as String) as Map).cast<String, Object?>();
          messages.add(map);
          if (map['type'] == 'ack' && !ackCompleter.isCompleted) {
            ackCompleter.complete(map);
          }
        });

        final sampleJpegBytes = <int>[0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10];
        ws.add(
          jsonEncode({
            'type': 'invoice',
            'payload': {
              'id': 'mobile-doc-1',
              'invoiceNo': 'AB-12345678',
              'date': '2026-12-20',
              'sellerName': '統一超商股份有限公司',
              'sellerTaxId': '24536806',
              'total': '185',
              'recognitionSource': 'qr',
              'imageBase64': base64Encode(sampleJpegBytes),
            },
          }),
        );

        final doc = await received.future.timeout(const Duration(seconds: 5));
        final ack = await ackCompleter.future.timeout(const Duration(seconds: 5));

        expect(server.isClientConnected, isTrue);
        expect(server.connectedClientName, 'iPhone 16');
        expect(doc.id, 'mobile-doc-1');
        expect(doc.invoiceNo, 'AB-12345678');
        expect(doc.sellerName, '統一超商股份有限公司');
        expect(doc.total, '185');
        expect(doc.verified, isFalse);
        expect(doc.synced, isFalse);
        expect(doc.imageBytes, sampleJpegBytes);
        expect(ack['status'], 'received');
        expect(ack['id'], 'mobile-doc-1');
      } finally {
        await ws.close();
      }
    });

    test('LanPairingClient parses QR payload, connects, and streams invoice with JPEG to server', () async {
      final received = Completer<InvoiceDocument>();
      server = LanPairingServer(
        bindAddress: InternetAddress.loopbackIPv4,
        port: 0,
        initialToken: '246810',
        onInvoiceReceived: (doc) {
          if (!received.isCompleted) {
            received.complete(doc);
          }
        },
      );
      final info = await server.start();
      final parsed = LanPairingInfo.tryParseQrPayload(info.toQrPayloadJson());
      expect(parsed, isNotNull);
      expect(parsed!.host, info.host);
      expect(parsed.port, info.port);
      expect(parsed.token, info.token);

      final client = LanPairingClient();
      addTearDown(client.dispose);

      await client.connect(parsed, deviceName: 'iPhone 15');
      expect(client.isConnected, isTrue);

      final jpegBytes = Uint8List.fromList([0xFF, 0xD8, 0xFF, 0xE0, 0x01, 0x02]);
      final sent = await client.sendInvoice(
        InvoiceDocument(
          id: 'client-doc-1',
          invoiceNo: 'XY-11223344',
          date: '2026-12-20',
          sellerName: '全聯福利中心',
          total: '420',
          recognitionSource: 'qr',
          imageBytes: jpegBytes,
        ),
      );
      expect(sent, isTrue);
      expect(client.sentDocuments.length, 1);

      final serverDoc = await received.future.timeout(const Duration(seconds: 5));
      expect(serverDoc.id, 'client-doc-1');
      expect(serverDoc.invoiceNo, 'XY-11223344');
      expect(serverDoc.sellerName, '全聯福利中心');
      expect(serverDoc.total, '420');
      expect(serverDoc.imageBytes, jpegBytes);

      await client.disconnect();
      expect(client.isConnected, isFalse);
    });
  });
}
