import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';

import '../domain/models.dart';

/// Pairing metadata encoded into the Desktop pairing QR code.
class LanPairingInfo {
  const LanPairingInfo({
    required this.host,
    required this.port,
    required this.token,
  });

  final String host;
  final int port;
  final String token;

  /// Canonical JSON payload scanned by the mobile companion client.
  String toQrPayloadJson() => jsonEncode(<String, Object>{
    'v': 1,
    'host': host,
    'port': port,
    'token': token,
  });

  /// Parses a QR code JSON string produced by [toQrPayloadJson].
  static LanPairingInfo? tryParseQrPayload(String raw) {
    try {
      final decoded = jsonDecode(raw.trim());
      if (decoded is! Map<Object?, Object?>) return null;
      final host = (decoded['host'] as String?)?.trim() ?? '';
      final portRaw = decoded['port'];
      final port = portRaw is num
          ? portRaw.toInt()
          : int.tryParse(portRaw?.toString() ?? '');
      final token = (decoded['token'] as String?)?.trim() ?? '';
      if (host.isEmpty || port == null || port <= 0 || token.isEmpty) {
        return null;
      }
      return LanPairingInfo(host: host, port: port, token: token);
    } catch (_) {
      return null;
    }
  }

  /// WebSocket endpoint URI including the pairing token query parameter.
  Uri get webSocketUri => Uri(
    scheme: 'ws',
    host: host,
    port: port,
    path: '/ws',
    queryParameters: <String, String>{'token': token},
  );
}

/// Pure-Dart LAN WebSocket server for pairing a mobile scanner with the Desktop
/// workbench and receiving scanned [InvoiceDocument] payloads in real time.
class LanPairingServer extends ChangeNotifier {
  LanPairingServer({
    InternetAddress? bindAddress,
    int port = 0,
    String? initialToken,
    this.onInvoiceReceived,
    Future<String> Function()? hostResolver,
  }) : _bindAddress = bindAddress ?? InternetAddress.anyIPv4,
       _requestedPort = port,
       _token = initialToken ?? _generateSixDigitToken(),
       _customHostResolver = hostResolver;

  final InternetAddress _bindAddress;
  final int _requestedPort;
  final Future<String> Function()? _customHostResolver;
  ValueChanged<InvoiceDocument>? onInvoiceReceived;

  final StreamController<InvoiceDocument> _invoiceController =
      StreamController<InvoiceDocument>.broadcast();

  HttpServer? _server;
  WebSocket? _clientSocket;
  LanPairingInfo? _pairingInfo;
  String _token;
  String _connectedClientName = 'iPhone';
  int _receivedSeq = 0;
  bool _disposed = false;

  bool get isRunning => _server != null;
  bool get isClientConnected => _clientSocket != null;
  String get connectedClientName => _connectedClientName;
  LanPairingInfo? get pairingInfo => _pairingInfo;
  String get token => _token;
  Stream<InvoiceDocument> get incomingInvoices => _invoiceController.stream;

  static String _generateSixDigitToken() {
    final rng = Random.secure();
    final value = rng.nextInt(1000000);
    return value.toString().padLeft(6, '0');
  }

  /// Starts the LAN HTTP/WebSocket server and returns the active [LanPairingInfo].
  Future<LanPairingInfo> start() async {
    if (_server != null && _pairingInfo != null) {
      return _pairingInfo!;
    }
    final server = await HttpServer.bind(_bindAddress, _requestedPort);
    _server = server;

    final host = _bindAddress.isLoopback
        ? InternetAddress.loopbackIPv4.address
        : await (_customHostResolver?.call() ?? _detectLanIp());

    _pairingInfo = LanPairingInfo(host: host, port: server.port, token: _token);
    server.listen(_handleRequest);
    _safeNotify();
    return _pairingInfo!;
  }

  /// Generates a new 6-digit pairing token for subsequent connections.
  LanPairingInfo? regenerateToken() {
    _token = _generateSixDigitToken();
    final current = _pairingInfo;
    if (current != null) {
      _pairingInfo = LanPairingInfo(
        host: current.host,
        port: current.port,
        token: _token,
      );
    }
    _safeNotify();
    return _pairingInfo;
  }

  Future<void> disconnectClient() async {
    final ws = _clientSocket;
    _clientSocket = null;
    if (ws != null) {
      try {
        await ws.close(WebSocketStatus.normalClosure, 'disconnected_by_host');
      } catch (_) {
        // Ignore socket teardown errors.
      }
    }
    _safeNotify();
  }

  Future<void> stop() async {
    await disconnectClient();
    final server = _server;
    _server = null;
    _pairingInfo = null;
    if (server != null) {
      await server.close(force: true);
    }
    _safeNotify();
  }

  @override
  void dispose() {
    _disposed = true;
    unawaited(stop());
    unawaited(_invoiceController.close());
    super.dispose();
  }

  void _safeNotify() {
    if (!_disposed) {
      notifyListeners();
    }
  }

  Future<void> _handleRequest(HttpRequest request) async {
    final providedToken = _extractToken(request);
    if (providedToken == null || providedToken != _token) {
      request.response.statusCode = HttpStatus.unauthorized;
      request.response.headers.contentType = ContentType.json;
      request.response.write(jsonEncode(const {'error': 'invalid_token'}));
      await request.response.close();
      return;
    }

    if (!WebSocketTransformer.isUpgradeRequest(request)) {
      request.response.statusCode = HttpStatus.badRequest;
      request.response.headers.contentType = ContentType.json;
      request.response.write(
        jsonEncode(const {'error': 'websocket_upgrade_required'}),
      );
      await request.response.close();
      return;
    }

    final ws = await WebSocketTransformer.upgrade(request);
    final previous = _clientSocket;
    if (previous != null && previous != ws) {
      unawaited(previous.close(WebSocketStatus.normalClosure, 'replaced'));
    }

    _clientSocket = ws;
    final deviceParam = request.uri.queryParameters['device']?.trim();
    _connectedClientName = (deviceParam != null && deviceParam.isNotEmpty)
        ? deviceParam
        : 'iPhone';
    _safeNotify();

    ws.add(jsonEncode(const {'type': 'paired', 'status': 'ok'}));

    ws.listen(
      (data) => _handleClientMessage(ws, data),
      onDone: () {
        if (_clientSocket == ws) {
          _clientSocket = null;
          _safeNotify();
        }
      },
      onError: (_) {
        if (_clientSocket == ws) {
          _clientSocket = null;
          _safeNotify();
        }
      },
      cancelOnError: true,
    );
  }

  String? _extractToken(HttpRequest request) {
    final queryToken = request.uri.queryParameters['token']?.trim();
    if (queryToken != null && queryToken.isNotEmpty) {
      return queryToken;
    }
    final headerToken = request.headers.value('x-invox-token')?.trim();
    if (headerToken != null && headerToken.isNotEmpty) {
      return headerToken;
    }
    final auth = request.headers.value(HttpHeaders.authorizationHeader)?.trim();
    if (auth != null && auth.toLowerCase().startsWith('bearer ')) {
      return auth.substring(7).trim();
    }
    return null;
  }

  void _handleClientMessage(WebSocket ws, dynamic raw) {
    if (raw is! String) return;
    Object? decoded;
    try {
      decoded = jsonDecode(raw);
    } catch (_) {
      return;
    }
    if (decoded is! Map<Object?, Object?>) return;

    final type = (decoded['type'] as String?)?.trim().toLowerCase();
    if (type == 'ping') {
      ws.add(jsonEncode(const {'type': 'pong'}));
      return;
    }
    if (type == 'hello') {
      final name = (decoded['deviceName'] as String?)?.trim();
      if (name != null && name.isNotEmpty) {
        _connectedClientName = name;
        _safeNotify();
      }
      return;
    }

    final payloadObj = decoded['payload'];
    final payload = payloadObj is Map<Object?, Object?> ? payloadObj : decoded;
    if (type == 'invoice' ||
        payload.containsKey('invoiceNo') ||
        payload.containsKey('total') ||
        payload.containsKey('imageBase64')) {
      final doc = _parseInvoicePayload(payload);
      if (!_invoiceController.isClosed) {
        _invoiceController.add(doc);
      }
      onInvoiceReceived?.call(doc);
      ws.add(
        jsonEncode(<String, Object>{
          'type': 'ack',
          'id': doc.id,
          'status': 'received',
        }),
      );
    }
  }

  InvoiceDocument _parseInvoicePayload(Map<Object?, Object?> payload) {
    _receivedSeq++;
    final rawId = (payload['id'] as String?)?.trim();
    final id = (rawId != null && rawId.isNotEmpty)
        ? rawId
        : 'lan-${DateTime.now().microsecondsSinceEpoch}-$_receivedSeq';

    Uint8List? imageBytes;
    final rawBase64 = (payload['imageBase64'] as String?)?.trim();
    if (rawBase64 != null && rawBase64.isNotEmpty) {
      try {
        imageBytes = base64Decode(rawBase64);
      } catch (_) {
        imageBytes = null;
      }
    }

    final rawCustom =
        (payload['customFields'] as Map<Object?, Object?>?) ?? const {};
    final customFields = rawCustom.map(
      (k, v) => MapEntry(k.toString(), v?.toString() ?? ''),
    );

    final aspect = payload['imageAspectRatio'];
    final ratio = aspect is num && aspect > 0 ? aspect.toDouble() : 0.68;

    return InvoiceDocument(
      id: id,
      invoiceNo: (payload['invoiceNo'] as String?) ?? '',
      date: (payload['date'] as String?) ?? '',
      sellerName: (payload['sellerName'] as String?) ?? '',
      sellerTaxId: (payload['sellerTaxId'] as String?) ?? '',
      buyerTaxId: (payload['buyerTaxId'] as String?) ?? '',
      subtotal: (payload['subtotal'] as String?) ?? '',
      tax: (payload['tax'] as String?) ?? '',
      total: (payload['total'] as String?) ?? '',
      invoiceType: (payload['invoiceType'] as String?) ?? '',
      itemSummary: (payload['itemSummary'] as String?) ?? '',
      note: (payload['note'] as String?) ?? '',
      customFields: customFields,
      recognitionSource: (payload['recognitionSource'] as String?) ?? 'ocr',
      imageAspectRatio: ratio,
      imageBytes: imageBytes,
      verified: false,
      synced: false,
    );
  }

  static Future<String> _detectLanIp() async {
    try {
      final interfaces = await NetworkInterface.list(
        type: InternetAddressType.IPv4,
        includeLoopback: false,
      );
      String? fallback;
      for (final iface in interfaces) {
        for (final addr in iface.addresses) {
          if (addr.isLoopback) continue;
          final ip = addr.address;
          if (ip.startsWith('192.168.') ||
              ip.startsWith('10.') ||
              ip.startsWith('172.')) {
            return ip;
          }
          fallback ??= ip;
        }
      }
      if (fallback != null) return fallback;
    } catch (_) {
      // Fall back to loopback when network interface enumeration fails.
    }
    return InternetAddress.loopbackIPv4.address;
  }
}

/// Mobile-side LAN WebSocket client that pairs with a Desktop
/// [LanPairingServer] and streams scanned [InvoiceDocument] payloads in real time.
class LanPairingClient extends ChangeNotifier {
  WebSocket? _socket;
  LanPairingInfo? _connectedInfo;
  final List<InvoiceDocument> _sentDocuments = <InvoiceDocument>[];
  final Map<String, Completer<bool>> _pendingAcks = <String, Completer<bool>>{};
  bool _disposed = false;

  bool get isConnected => _socket != null && _connectedInfo != null;
  LanPairingInfo? get connectedInfo => _connectedInfo;
  List<InvoiceDocument> get sentDocuments => List.unmodifiable(_sentDocuments);

  /// Connects to the Desktop [LanPairingServer] specified by [info].
  Future<void> connect(
    LanPairingInfo info, {
    String deviceName = 'iPhone',
    Duration timeout = const Duration(seconds: 8),
  }) async {
    await disconnect();
    final uri = info.webSocketUri.replace(
      queryParameters: <String, String>{
        'token': info.token,
        'device': deviceName,
      },
    );
    final ws = await WebSocket.connect(uri.toString()).timeout(timeout);
    ws.pingInterval = const Duration(seconds: 15);
    _socket = ws;
    _connectedInfo = info;
    _sentDocuments.clear();
    _safeNotify();

    ws.add(jsonEncode(<String, Object>{
      'type': 'hello',
      'deviceName': deviceName,
    }));

    ws.listen(
      _handleServerMessage,
      onDone: () {
        if (_socket == ws) {
          _clearConnection();
        }
      },
      onError: (_) {
        if (_socket == ws) {
          _clearConnection();
        }
      },
      cancelOnError: true,
    );
  }

  /// Sends [document] (fields + perspective-corrected JPEG) to the paired Desktop.
  Future<bool> sendInvoice(
    InvoiceDocument document, {
    Duration ackTimeout = const Duration(seconds: 5),
  }) async {
    final ws = _socket;
    if (ws == null) return false;

    Uint8List? imageBytes = document.imageBytes;
    if ((imageBytes == null || imageBytes.isEmpty) &&
        document.imagePath != null &&
        document.imagePath!.isNotEmpty) {
      try {
        final file = File(document.imagePath!);
        if (await file.exists()) {
          imageBytes = await file.readAsBytes();
        }
      } catch (_) {
        imageBytes = null;
      }
    }

    final ackCompleter = Completer<bool>();
    _pendingAcks[document.id] = ackCompleter;

    final payload = <String, Object?>{
      'id': document.id,
      'invoiceNo': document.invoiceNo,
      'date': document.date,
      'sellerName': document.sellerName,
      'sellerTaxId': document.sellerTaxId,
      'buyerTaxId': document.buyerTaxId,
      'subtotal': document.subtotal,
      'tax': document.tax,
      'total': document.total,
      'invoiceType': document.invoiceType,
      'itemSummary': document.itemSummary,
      'note': document.note,
      'customFields': document.customFields,
      'recognitionSource': document.recognitionSource,
      'imageAspectRatio': document.imageAspectRatio,
      if (imageBytes != null && imageBytes.isNotEmpty)
        'imageBase64': base64Encode(imageBytes),
    };

    try {
      ws.add(jsonEncode(<String, Object?>{
        'type': 'invoice',
        'payload': payload,
      }));
      final acked = await ackCompleter.future.timeout(
        ackTimeout,
        onTimeout: () => true,
      );
      _sentDocuments.insert(0, document);
      _safeNotify();
      return acked;
    } catch (_) {
      _pendingAcks.remove(document.id);
      return false;
    }
  }

  Future<void> disconnect() async {
    final ws = _socket;
    _clearConnection();
    if (ws != null) {
      try {
        await ws.close(WebSocketStatus.normalClosure, 'disconnected_by_client');
      } catch (_) {
        // Ignore teardown errors.
      }
    }
  }

  void _handleServerMessage(dynamic raw) {
    if (raw is! String) return;
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! Map<Object?, Object?>) return;
      final type = (decoded['type'] as String?)?.toLowerCase();
      if (type == 'ack') {
        final id = (decoded['id'] as String?) ?? '';
        final completer = _pendingAcks.remove(id);
        if (completer != null && !completer.isCompleted) {
          completer.complete(true);
        }
      }
    } catch (_) {
      // Ignore malformed messages.
    }
  }

  void _clearConnection() {
    _socket = null;
    _connectedInfo = null;
    for (final completer in _pendingAcks.values) {
      if (!completer.isCompleted) {
        completer.complete(false);
      }
    }
    _pendingAcks.clear();
    _safeNotify();
  }

  void _safeNotify() {
    if (!_disposed) {
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    unawaited(disconnect());
    super.dispose();
  }
}
