import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/services/lan_sync_service.dart';

void main() {
  lanHardeningTests();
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

void lanHardeningTests() {
  InvoiceDocument doc(String id) => InvoiceDocument(
        id: id,
        invoiceNo: 'AB-1',
        date: '2026-12-20',
        sellerName: 's',
        total: '10',
        imageBytes: Uint8List.fromList([1, 2, 3]),
      );

  group('LAN hardening', () {
    test('pickLanIp prefers en0, skips virtual interfaces, exact 172.16/12', () {
      expect(
        LanPairingServer.pickLanIp({
          'utun3': ['10.8.0.2'],
          'bridge100': ['192.168.64.1'],
          'en0': ['192.168.1.20'],
        }),
        '192.168.1.20',
      );
      expect(
        LanPairingServer.pickLanIp({
          'docker0': ['172.17.0.1'],
          'eth0': ['172.32.0.5'],
        }),
        isNull,
      );
      expect(
        LanPairingServer.pickLanIp({'eth0': ['172.31.0.5']}),
        '172.31.0.5',
      );
    });

    test('server acks only after async onInvoiceReceived completes, serially', () async {
      final order = <String>[];
      final server = LanPairingServer(
        bindAddress: InternetAddress.loopbackIPv4,
        port: 0,
        initialToken: '111111',
        onInvoiceReceived: (d) async {
          order.add('start-${d.id}');
          await Future<void>.delayed(const Duration(milliseconds: 80));
          order.add('saved-${d.id}');
        },
      );
      addTearDown(server.stop);
      final info = await server.start();
      final client = LanPairingClient();
      addTearDown(client.dispose);
      await client.connect(info);
      final results = await Future.wait([
        client.sendInvoice(doc('a')),
        client.sendInvoice(doc('b')),
      ]);
      expect(results, [true, true]);
      expect(order, ['start-a', 'saved-a', 'start-b', 'saved-b']);
      expect(client.sentDocuments.every((d) => d.imageBytes == null), isTrue);
    });

    test('ack timeout returns false, keeps doc in outbox, not in sentDocuments', () async {
      final server = LanPairingServer(
        bindAddress: InternetAddress.loopbackIPv4,
        port: 0,
        initialToken: '222222',
        onInvoiceReceived: (_) => Completer<void>().future, // never persists
      );
      addTearDown(server.stop);
      final info = await server.start();
      final client = LanPairingClient();
      addTearDown(client.dispose);
      await client.connect(info);
      final ok = await client.sendInvoice(
        doc('x'),
        ackTimeout: const Duration(milliseconds: 150),
      );
      expect(ok, isFalse);
      expect(client.sentDocuments, isEmpty);
      expect(client.outbox.single.id, 'x');
    });

    test('server pushes status to client', () async {
      final server = LanPairingServer(
        bindAddress: InternetAddress.loopbackIPv4,
        port: 0,
        initialToken: '333333',
      );
      addTearDown(server.stop);
      final info = await server.start();
      final client = LanPairingClient();
      addTearDown(client.dispose);
      await client.connect(info);
      server.updateStatus(batchName: '12月差旅', hostName: 'MacBook');
      await Future<void>.delayed(const Duration(milliseconds: 100));
      expect(client.batchName, '12月差旅');
      expect(client.hostName, 'MacBook');
    });

    test('disconnected_by_host disables auto-reconnect and emits host event', () async {
      final server = LanPairingServer(
        bindAddress: InternetAddress.loopbackIPv4,
        port: 0,
        initialToken: '444444',
      );
      addTearDown(server.stop);
      final info = await server.start();
      final client = LanPairingClient(
        reconnectDelays: const [Duration(milliseconds: 30)],
      );
      addTearDown(client.dispose);
      await client.connect(info);
      final event = client.disconnectEvents.first;
      await server.disconnectClient();
      expect(await event.timeout(const Duration(seconds: 3)), LanDisconnectReason.host);
      await Future<void>.delayed(const Duration(milliseconds: 200));
      expect(client.isConnected, isFalse);
      expect(client.isReconnecting, isFalse);
    });

    test('abnormal disconnect auto-reconnects and flushes the outbox', () async {
      final received = <String>[];
      var connections = 0;
      final raw = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      addTearDown(() => raw.close(force: true));
      raw.listen((req) async {
        final ws = await WebSocketTransformer.upgrade(req);
        connections++;
        final n = connections;
        ws.listen((data) {
          final m = jsonDecode(data as String) as Map;
          if (m['type'] == 'invoice') {
            final id = (m['payload'] as Map)['id'] as String;
            if (n == 1) return; // never ack on first connection
            received.add(id);
            ws.add(jsonEncode({'type': 'ack', 'id': id, 'status': 'received'}));
          }
        });
        if (n == 1) {
          Future<void>.delayed(
            const Duration(milliseconds: 150),
            () => ws.close(WebSocketStatus.goingAway),
          );
        }
      });
      final client = LanPairingClient(
        reconnectDelays: const [Duration(milliseconds: 50)],
      );
      addTearDown(client.dispose);
      await client.connect(
        LanPairingInfo(host: '127.0.0.1', port: raw.port, token: 'tk'),
      );
      final ok = await client.sendInvoice(
        doc('r1'),
        ackTimeout: const Duration(milliseconds: 60),
      );
      expect(ok, isFalse);
      for (var i = 0; i < 50 && client.outbox.isNotEmpty; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 100));
      }
      expect(connections, 2);
      expect(received, ['r1']);
      expect(client.outbox, isEmpty);
      expect(client.sentDocuments.single.id, 'r1');
    });

    test(
      'peer batch catalog is exchanged on connect and opening a peer batch shares full records',
      () async {
        final server = LanPairingServer(
          bindAddress: InternetAddress.loopbackIPv4,
          port: 0,
          initialToken: '555555',
        );
        addTearDown(server.stop);

        final desktopBatch = Batch(
          id: 'desk-b1',
          name: '電腦端差旅批次',
          createdAt: DateTime(2026, 12, 22),
          documents: [doc('d-100')],
        );
        server.updateLocalBatchCatalog([
          PeerBatchSummary.fromBatch(
            desktopBatch,
            isActiveOnPeer: false,
            deviceName: 'MacBook Pro',
          ),
        ]);
        server.onPeerRequestOpenBatch = (batchId) {
          if (batchId == desktopBatch.id) {
            server.sendSharedBatch(desktopBatch, activate: true);
          }
        };

        final info = await server.start();
        final client = LanPairingClient();
        addTearDown(client.dispose);

        final receivedShared = Completer<Batch>();
        client.onPeerSharedBatchReceived = (batch, _, _) {
          if (!receivedShared.isCompleted) {
            receivedShared.complete(batch);
          }
        };

        final mobileBatch = Batch(
          id: 'mob-b1',
          name: '手機端門診批次',
          createdAt: DateTime(2026, 12, 22),
          documents: [doc('m-200')],
        );
        client.updateLocalBatchCatalog([
          PeerBatchSummary.fromBatch(
            mobileBatch,
            isActiveOnPeer: true,
            deviceName: 'iPhone',
          ),
        ]);
        await client.connect(info, deviceName: 'iPhone');

        for (var i = 0; i < 30; i++) {
          if (client.peerBatches.isNotEmpty && server.peerBatches.isNotEmpty) {
            break;
          }
          await Future<void>.delayed(const Duration(milliseconds: 50));
        }

        // Both sides see each other's batch catalog without auto-syncing all batches
        expect(client.peerBatches.map((b) => b.id), contains('desk-b1'));
        expect(server.peerBatches.map((b) => b.id), contains('mob-b1'));

        // Mobile requests to open Desktop's batch -> receives full shared batch
        client.requestOpenPeerBatch('desk-b1');
        final shared = await receivedShared.future.timeout(
          const Duration(seconds: 3),
        );
        expect(shared.id, 'desk-b1');
        expect(shared.name, '電腦端差旅批次');
        expect(shared.documents.single.id, 'd-100');
      },
    );
  });
}
