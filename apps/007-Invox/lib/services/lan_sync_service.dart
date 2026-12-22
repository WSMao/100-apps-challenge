import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';

import '../domain/models.dart';

/// Lightweight metadata summary of a batch hosted on the paired peer device.
class PeerBatchSummary {
  const PeerBatchSummary({
    required this.id,
    required this.name,
    required this.createdAt,
    required this.documentCount,
    required this.totalAmount,
    this.sheetTarget,
    this.isActiveOnPeer = false,
    this.deviceName = '',
  });

  final String id;
  final String name;
  final DateTime createdAt;
  final int documentCount;
  final int totalAmount;
  final SpreadsheetTarget? sheetTarget;
  final bool isActiveOnPeer;
  final String deviceName;

  factory PeerBatchSummary.fromBatch(
    Batch batch, {
    required bool isActiveOnPeer,
    String deviceName = '',
  }) {
    return PeerBatchSummary(
      id: batch.id,
      name: batch.name,
      createdAt: batch.createdAt,
      documentCount: batch.documents.length,
      totalAmount: batch.totalAmount,
      sheetTarget: batch.sheetTarget,
      isActiveOnPeer: isActiveOnPeer,
      deviceName: deviceName,
    );
  }

  Map<String, Object?> toJson() => {
    'id': id,
    'name': name,
    'createdAt': createdAt.toIso8601String(),
    'documentCount': documentCount,
    'totalAmount': totalAmount,
    if (sheetTarget != null) 'sheetTarget': sheetTarget!.toJson(),
    'isActiveOnPeer': isActiveOnPeer,
    'deviceName': deviceName,
  };

  factory PeerBatchSummary.fromJson(Map<String, Object?> json) {
    final rawSheet = json['sheetTarget'];
    return PeerBatchSummary(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      createdAt:
          DateTime.tryParse((json['createdAt'] as String?) ?? '') ??
          DateTime.fromMillisecondsSinceEpoch(0),
      documentCount: (json['documentCount'] as num?)?.toInt() ?? 0,
      totalAmount: (json['totalAmount'] as num?)?.toInt() ?? 0,
      sheetTarget: rawSheet is Map<Object?, Object?>
          ? SpreadsheetTarget.fromJson(rawSheet.cast<String, Object?>())
          : null,
      isActiveOnPeer: (json['isActiveOnPeer'] as bool?) ?? false,
      deviceName: (json['deviceName'] as String?) ?? '',
    );
  }
}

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

/// Default LAN pairing port (falls back to an ephemeral port on conflict).
const int kDefaultLanPort = 48765;

/// Pure-Dart LAN WebSocket server for pairing a mobile scanner with the Desktop
/// workbench and receiving scanned [InvoiceDocument] payloads in real time.
class LanPairingServer extends ChangeNotifier {
  LanPairingServer({
    InternetAddress? bindAddress,
    int port = kDefaultLanPort,
    String? initialToken,
    this.onInvoiceReceived,
    this.onTokenChanged,
    Future<String> Function()? hostResolver,
  }) : _bindAddress = bindAddress ?? InternetAddress.anyIPv4,
       _requestedPort = port,
       _token = initialToken ?? _generateSixDigitToken(),
       _customHostResolver = hostResolver;

  final InternetAddress _bindAddress;
  final int _requestedPort;
  final Future<String> Function()? _customHostResolver;

  /// Invoked (and awaited, serially) for every received invoice *before* the
  /// `ack` is sent, so an ack means the document has been persisted.
  FutureOr<void> Function(InvoiceDocument doc)? onInvoiceReceived;

  /// Called whenever the pairing token is regenerated so callers can persist it.
  ValueChanged<String>? onTokenChanged;

  /// Called when the paired mobile device asks desktop to open and share a batch.
  FutureOr<void> Function(String batchId)? onPeerRequestOpenBatch;

  /// Called when the paired mobile device pushes an active shared batch update.
  FutureOr<void> Function(Batch batch, Map<String, String> imagesBase64, bool activate)?
  onPeerSharedBatchReceived;

  final StreamController<InvoiceDocument> _invoiceController =
      StreamController<InvoiceDocument>.broadcast();

  HttpServer? _server;
  Future<LanPairingInfo>? _starting;
  WebSocket? _clientSocket;
  LanPairingInfo? _pairingInfo;
  String _token;
  String _connectedClientName = 'iPhone';
  String _batchName = '';
  String _hostName = '';
  List<Map<String, Object?>> _documentSummaries = const [];
  List<PeerBatchSummary> _localCatalog = const [];
  List<PeerBatchSummary> _peerBatches = const [];
  int _receivedSeq = 0;
  bool _disposed = false;
  Future<void> _ingestQueue = Future<void>.value();

  bool get isRunning => _server != null;
  bool get isClientConnected => _clientSocket != null;
  String get connectedClientName => _connectedClientName;
  LanPairingInfo? get pairingInfo => _pairingInfo;
  String get token => _token;
  String get batchName => _batchName;
  String get hostName => _hostName;
  List<PeerBatchSummary> get peerBatches => List.unmodifiable(_peerBatches);
  Stream<InvoiceDocument> get incomingInvoices => _invoiceController.stream;

  static String _generateSixDigitToken() {
    final rng = Random.secure();
    final value = rng.nextInt(1000000);
    return value.toString().padLeft(6, '0');
  }

  /// Starts the LAN HTTP/WebSocket server and returns the active [LanPairingInfo].
  /// Re-entrant: concurrent calls share the same startup.
  Future<LanPairingInfo> start() {
    if (_server != null && _pairingInfo != null) {
      return Future.value(_pairingInfo!);
    }
    return _starting ??= _doStart().whenComplete(() => _starting = null);
  }

  Future<LanPairingInfo> _doStart() async {
    HttpServer server;
    try {
      server = await HttpServer.bind(_bindAddress, _requestedPort);
    } on SocketException {
      if (_requestedPort == 0) rethrow;
      server = await HttpServer.bind(_bindAddress, 0);
    }
    _server = server;

    final host = await _resolveHost();
    _pairingInfo = LanPairingInfo(host: host, port: server.port, token: _token);
    server.listen(_handleRequest);
    _safeNotify();
    return _pairingInfo!;
  }

  Future<String> _resolveHost() async => _bindAddress.isLoopback
      ? InternetAddress.loopbackIPv4.address
      : await (_customHostResolver?.call() ?? detectLanIp());

  /// Re-detects the LAN IP (e.g. after switching Wi-Fi) and updates the
  /// pairing info / QR payload.
  Future<LanPairingInfo?> refreshHostIp() async {
    final current = _pairingInfo;
    if (current == null) return null;
    final host = await _resolveHost();
    if (host != current.host) {
      _pairingInfo = LanPairingInfo(
        host: host,
        port: current.port,
        token: current.token,
      );
      _safeNotify();
    }
    return _pairingInfo;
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
    onTokenChanged?.call(_token);
    _safeNotify();
    return _pairingInfo;
  }

  /// Updates the status (active batch, host name, and lightweight document list)
  /// pushed to the paired mobile client.
  void updateStatus({
    String? batchName,
    String? hostName,
    List<InvoiceDocument>? documents,
  }) {
    _batchName = batchName ?? _batchName;
    _hostName = hostName ?? _hostName;
    if (documents != null) {
      _documentSummaries = [
        for (final doc in documents)
          <String, Object?>{
            'id': doc.id,
            'invoiceNo': doc.invoiceNo,
            'date': doc.date,
            'sellerName': doc.sellerName,
            'total': doc.total,
            'verified': doc.verified,
            'synced': doc.synced,
            'recognitionSource': doc.recognitionSource,
            if (doc.scanOrder != null) 'scanOrder': doc.scanOrder,
          },
      ];
    }
    final ws = _clientSocket;
    if (ws != null) _sendStatus(ws);
  }

  void _sendStatus(WebSocket ws) {
    try {
      ws.add(
        jsonEncode(<String, Object>{
          'type': 'status',
          'batchName': _batchName,
          'hostName': _hostName,
          'documents': _documentSummaries,
        }),
      );
    } catch (_) {}
  }

  void updateLocalBatchCatalog(List<PeerBatchSummary> batches) {
    _localCatalog = List<PeerBatchSummary>.unmodifiable(batches);
    final ws = _clientSocket;
    if (ws != null) _sendBatchCatalog(ws);
  }

  void _sendBatchCatalog(WebSocket ws) {
    try {
      ws.add(
        jsonEncode(<String, Object?>{
          'type': 'batch_catalog',
          'deviceName': _hostName.isNotEmpty ? _hostName : 'Mac',
          'batches': [for (final b in _localCatalog) b.toJson()],
        }),
      );
    } catch (_) {}
  }

  void sendSharedBatch(
    Batch batch, {
    Map<String, String> imagesBase64 = const {},
    bool activate = true,
  }) {
    final ws = _clientSocket;
    if (ws == null) return;
    try {
      ws.add(
        jsonEncode(<String, Object?>{
          'type': 'shared_batch',
          'activate': activate,
          'batch': batch.toJson(),
          if (imagesBase64.isNotEmpty) 'images': imagesBase64,
        }),
      );
    } catch (_) {}
  }

  void requestOpenPeerBatch(String batchId) {
    final ws = _clientSocket;
    if (ws == null) return;
    try {
      ws.add(
        jsonEncode(<String, Object?>{
          'type': 'request_open_batch',
          'batchId': batchId,
        }),
      );
    } catch (_) {}
  }

  Future<void> disconnectClient() async {
    final ws = _clientSocket;
    _clientSocket = null;
    _peerBatches = const [];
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
    ws.pingInterval = const Duration(seconds: 15);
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
    _sendStatus(ws);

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
      _sendBatchCatalog(ws);
      return;
    }
    if (type == 'batch_catalog') {
      final rawBatches = decoded['batches'];
      final devName =
          (decoded['deviceName'] as String?)?.trim() ?? _connectedClientName;
      if (rawBatches is List<Object?>) {
        _peerBatches = [
          for (final item in rawBatches)
            if (item is Map<Object?, Object?>)
              PeerBatchSummary.fromJson({
                ...item.cast<String, Object?>(),
                'deviceName': devName,
              }),
        ];
        _safeNotify();
      }
      return;
    }
    if (type == 'request_open_batch') {
      final batchId = (decoded['batchId'] as String?)?.trim() ?? '';
      if (batchId.isNotEmpty) {
        unawaited(Future.sync(() => onPeerRequestOpenBatch?.call(batchId)));
      }
      return;
    }
    if (type == 'shared_batch') {
      final rawBatch = decoded['batch'];
      if (rawBatch is Map<Object?, Object?>) {
        final batch = Batch.fromJson(rawBatch.cast<String, Object?>());
        final activate = (decoded['activate'] as bool?) ?? true;
        final rawImages = decoded['images'];
        final images = <String, String>{};
        if (rawImages is Map<Object?, Object?>) {
          for (final entry in rawImages.entries) {
            if (entry.key is String && entry.value is String) {
              images[entry.key as String] = entry.value as String;
            }
          }
        }
        unawaited(
          Future.sync(
            () => onPeerSharedBatchReceived?.call(batch, images, activate),
          ),
        );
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
      // Serialize ingestion: persist (await callback) strictly before ack.
      _ingestQueue = _ingestQueue.then((_) async {
        try {
          if (!_invoiceController.isClosed) {
            _invoiceController.add(doc);
          }
          await onInvoiceReceived?.call(doc);
          ws.add(
            jsonEncode(<String, Object>{
              'type': 'ack',
              'id': doc.id,
              'status': 'received',
            }),
          );
        } catch (_) {
          // Not persisted: withhold the ack so the client keeps it in its outbox.
        }
      });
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
    final rawBlocksList =
        (payload['rawOcrBlocks'] as List<Object?>?) ?? const [];
    final rawOcrBlocks = rawBlocksList
        .whereType<Map<Object?, Object?>>()
        .map(OcrOverlayBox.fromJson)
        .where((b) => b.text.trim().isNotEmpty)
        .toList(growable: false);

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
      rawOcrBlocks: rawOcrBlocks,
      imageAspectRatio: ratio,
      imageBytes: imageBytes,
      verified: false,
      synced: false,
    );
  }

  /// Picks the best LAN IPv4 from `{interfaceName: [addresses]}`.
  /// Prefers physical interfaces (`en0`/`en1`), skips virtual/tunnel ones and
  /// only accepts RFC1918 private addresses (10/8, 172.16/12, 192.168/16).
  @visibleForTesting
  static String? pickLanIp(Map<String, List<String>> interfaces) {
    const excluded = [
      'utun',
      'awdl',
      'bridge',
      'docker',
      'llw',
      'veth',
      'vmnet',
      'lo',
    ];
    bool isPrivate(String ip) {
      final parts = ip.split('.').map(int.tryParse).toList();
      if (parts.length != 4 || parts.any((p) => p == null)) return false;
      final a = parts[0]!;
      final b = parts[1]!;
      return a == 10 ||
          (a == 192 && b == 168) ||
          (a == 172 && b >= 16 && b <= 31);
    }

    String? firstPrivate(String name) {
      for (final ip in interfaces[name] ?? const <String>[]) {
        if (isPrivate(ip)) return ip;
      }
      return null;
    }

    for (final preferred in const ['en0', 'en1']) {
      final ip = firstPrivate(preferred);
      if (ip != null) return ip;
    }
    for (final name in interfaces.keys) {
      if (excluded.any(name.startsWith)) continue;
      final ip = firstPrivate(name);
      if (ip != null) return ip;
    }
    return null;
  }

  @visibleForTesting
  static Future<String> detectLanIp() async {
    try {
      final interfaces = await NetworkInterface.list(
        type: InternetAddressType.IPv4,
        includeLoopback: false,
      );
      final picked = pickLanIp({
        for (final i in interfaces)
          i.name: [for (final a in i.addresses) a.address],
      });
      if (picked != null) return picked;
    } catch (_) {
      // Fall back to loopback when network interface enumeration fails.
    }
    return InternetAddress.loopbackIPv4.address;
  }
}

/// Reason surfaced when the client connection ends.
enum LanDisconnectReason { manual, host, lost }

/// Mobile-side LAN WebSocket client that pairs with a Desktop
/// [LanPairingServer] and streams scanned [InvoiceDocument] payloads in real time.
///
/// Features: persisted last pairing, auto-reconnect with exponential backoff on
/// abnormal disconnects (never after `disconnected_by_host`), and an outbox that
/// is flushed after (re)connecting.
class LanPairingClient extends ChangeNotifier {
  LanPairingClient({
    this.pairingStoreFile,
    this.reconnectDelays = const [
      Duration(seconds: 1),
      Duration(seconds: 2),
      Duration(seconds: 4),
      Duration(seconds: 8),
      Duration(seconds: 16),
    ],
    this.deviceName = 'iPhone',
  });

  /// Optional file used to persist the last pairing info.
  final File? pairingStoreFile;
  final List<Duration> reconnectDelays;
  String deviceName;

  WebSocket? _socket;
  LanPairingInfo? _connectedInfo;
  LanPairingInfo? _lastPairing;
  final List<InvoiceDocument> _sentDocuments = <InvoiceDocument>[];
  final Map<String, InvoiceDocument> _outbox = <String, InvoiceDocument>{};
  final Map<String, Completer<bool>> _pendingAcks = <String, Completer<bool>>{};
  final StreamController<LanDisconnectReason> _events =
      StreamController<LanDisconnectReason>.broadcast();
  Timer? _reconnectTimer;
  int _reconnectAttempt = 0;
  bool _autoReconnect = false;
  bool _flushing = false;
  bool _disposed = false;
  String _hostName = '';
  String _batchName = '';
  List<PeerBatchSummary> _localCatalog = const [];
  List<PeerBatchSummary> _peerBatches = const [];
  LanDisconnectReason? _lastDisconnectReason;

  FutureOr<void> Function(String batchId)? onPeerRequestOpenBatch;
  FutureOr<void> Function(
    Batch batch,
    Map<String, String> imagesBase64,
    bool activate,
  )?
  onPeerSharedBatchReceived;

  bool get isConnected => _socket != null && _connectedInfo != null;
  LanPairingInfo? get connectedInfo => _connectedInfo;
  LanPairingInfo? get lastPairing => _lastPairing;
  List<InvoiceDocument> get sentDocuments => List.unmodifiable(_sentDocuments);
  List<InvoiceDocument> get outbox => List.unmodifiable(_outbox.values);
  List<PeerBatchSummary> get peerBatches => List.unmodifiable(_peerBatches);
  String get hostName => _hostName;
  String get batchName => _batchName;
  LanDisconnectReason? get lastDisconnectReason => _lastDisconnectReason;
  bool get isReconnecting => _reconnectTimer != null;

  void updateLocalBatchCatalog(List<PeerBatchSummary> batches) {
    _localCatalog = List<PeerBatchSummary>.unmodifiable(batches);
    final ws = _socket;
    if (ws != null) {
      try {
        ws.add(
          jsonEncode(<String, Object?>{
            'type': 'batch_catalog',
            'deviceName': deviceName,
            'batches': [for (final b in _localCatalog) b.toJson()],
          }),
        );
      } catch (_) {}
    }
  }

  void sendSharedBatch(
    Batch batch, {
    Map<String, String> imagesBase64 = const {},
    bool activate = true,
  }) {
    final ws = _socket;
    if (ws == null) return;
    try {
      ws.add(
        jsonEncode(<String, Object?>{
          'type': 'shared_batch',
          'activate': activate,
          'batch': batch.toJson(),
          if (imagesBase64.isNotEmpty) 'images': imagesBase64,
        }),
      );
    } catch (_) {}
  }

  void requestOpenPeerBatch(String batchId) {
    final ws = _socket;
    if (ws == null) return;
    try {
      ws.add(
        jsonEncode(<String, Object?>{
          'type': 'request_open_batch',
          'batchId': batchId,
        }),
      );
    } catch (_) {}
  }

  /// Emits whenever the connection ends (manual / by host / lost).
  Stream<LanDisconnectReason> get disconnectEvents => _events.stream;

  /// Loads the persisted last pairing info (if any).
  Future<LanPairingInfo?> loadLastPairing() async {
    final file = pairingStoreFile;
    if (file == null) return _lastPairing;
    try {
      if (await file.exists()) {
        _lastPairing = LanPairingInfo.tryParseQrPayload(
          await file.readAsString(),
        );
      }
    } catch (_) {
      _lastPairing = null;
    }
    return _lastPairing;
  }

  Future<void> _saveLastPairing(LanPairingInfo? info) async {
    _lastPairing = info;
    final file = pairingStoreFile;
    if (file == null) return;
    try {
      if (info == null) {
        if (await file.exists()) await file.delete();
      } else {
        await file.parent.create(recursive: true);
        await file.writeAsString(info.toQrPayloadJson());
      }
    } catch (_) {}
  }

  /// Reconnects using the persisted last pairing info. Returns false if none.
  Future<bool> reconnectLast() async {
    final info = _lastPairing ?? await loadLastPairing();
    if (info == null) return false;
    try {
      await connect(info, deviceName: deviceName);
      return true;
    } catch (_) {
      _scheduleReconnect();
      return false;
    }
  }

  /// Connects to the Desktop [LanPairingServer] specified by [info].
  Future<void> connect(
    LanPairingInfo info, {
    String deviceName = 'iPhone',
    Duration timeout = const Duration(seconds: 8),
  }) async {
    this.deviceName = deviceName;
    _cancelReconnect();
    final differentHost =
        _lastPairing == null ||
        _lastPairing!.host != info.host ||
        _lastPairing!.port != info.port;
    await _closeSocket(LanDisconnectReason.manual, emit: false);
    await _openSocket(info, timeout: timeout);
    if (differentHost) _sentDocuments.clear();
    _autoReconnect = true;
    await _saveLastPairing(info);
    unawaited(flushOutbox());
  }

  Future<void> _openSocket(
    LanPairingInfo info, {
    required Duration timeout,
  }) async {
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
    _reconnectAttempt = 0;
    _safeNotify();

    ws.add(
      jsonEncode(<String, Object>{'type': 'hello', 'deviceName': deviceName}),
    );
    if (_localCatalog.isNotEmpty) {
      updateLocalBatchCatalog(_localCatalog);
    }

    ws.listen(
      _handleServerMessage,
      onDone: () => _onSocketClosed(ws),
      onError: (_) => _onSocketClosed(ws),
      cancelOnError: true,
    );
  }

  void _onSocketClosed(WebSocket ws) {
    if (_socket != ws) return;
    final byHost = ws.closeReason == 'disconnected_by_host';
    _clearConnection();
    if (byHost) {
      _autoReconnect = false;
      _emit(LanDisconnectReason.host);
    } else {
      _emit(LanDisconnectReason.lost);
      _scheduleReconnect();
    }
  }

  void _emit(LanDisconnectReason reason) {
    _lastDisconnectReason = reason;
    if (!_events.isClosed) _events.add(reason);
    _safeNotify();
  }

  void _cancelReconnect() {
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
  }

  void _scheduleReconnect() {
    if (_disposed || !_autoReconnect || _reconnectTimer != null) return;
    final info = _lastPairing;
    if (info == null || reconnectDelays.isEmpty) return;
    final delay =
        reconnectDelays[min(_reconnectAttempt, reconnectDelays.length - 1)];
    _reconnectAttempt++;
    _reconnectTimer = Timer(delay, () async {
      _reconnectTimer = null;
      if (_disposed || !_autoReconnect || isConnected) return;
      try {
        await _openSocket(info, timeout: const Duration(seconds: 8));
        unawaited(flushOutbox());
      } catch (_) {
        _scheduleReconnect();
      }
    });
    _safeNotify();
  }

  /// Sends [document] (fields + perspective-corrected JPEG) to the paired
  /// Desktop. Returns true only when the Desktop acknowledged persistence.
  /// Unacknowledged documents are kept in the outbox and retried on reconnect.
  Future<bool> sendInvoice(
    InvoiceDocument document, {
    Duration ackTimeout = const Duration(seconds: 5),
  }) async {
    final acked = await _transmit(document, ackTimeout: ackTimeout);
    if (acked) {
      _outbox.remove(document.id);
    } else {
      _outbox[document.id] = document;
    }
    _safeNotify();
    return acked;
  }

  /// Drains and returns all unacknowledged documents currently queued in the
  /// outbox (e.g. to persist locally before manually disconnecting).
  List<InvoiceDocument> drainOutbox() {
    if (_outbox.isEmpty) return const [];
    final drained = List<InvoiceDocument>.of(_outbox.values);
    _outbox.clear();
    _safeNotify();
    return drained;
  }

  /// Re-sends every outbox document (in order). Safe to call repeatedly.
  Future<int> flushOutbox({
    Duration ackTimeout = const Duration(seconds: 5),
  }) async {
    if (_flushing || !isConnected) return 0;
    _flushing = true;
    var sent = 0;
    try {
      for (final doc in List<InvoiceDocument>.of(_outbox.values)) {
        if (!isConnected) break;
        if (await _transmit(doc, ackTimeout: ackTimeout)) {
          _outbox.remove(doc.id);
          sent++;
        } else {
          break;
        }
      }
    } finally {
      _flushing = false;
      _safeNotify();
    }
    return sent;
  }

  Future<bool> _transmit(
    InvoiceDocument document, {
    required Duration ackTimeout,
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
      if (document.rawOcrBlocks.isNotEmpty)
        'rawOcrBlocks': document.rawOcrBlocks.map((b) => b.toJson()).toList(),
      if (imageBytes != null && imageBytes.isNotEmpty)
        'imageBase64': base64Encode(imageBytes),
    };

    try {
      ws.add(
        jsonEncode(<String, Object?>{'type': 'invoice', 'payload': payload}),
      );
      final acked = await ackCompleter.future.timeout(
        ackTimeout,
        onTimeout: () => false,
      );
      if (acked) {
        _sentDocuments.removeWhere((d) => d.id == document.id);
        _sentDocuments.insert(0, document.copyWith(clearImageBytes: true));
        _safeNotify();
      }
      return acked;
    } catch (_) {
      return false;
    } finally {
      _pendingAcks.remove(document.id);
    }
  }

  /// Manually disconnects and disables auto-reconnect.
  Future<void> disconnect() async {
    _autoReconnect = false;
    _cancelReconnect();
    await _closeSocket(LanDisconnectReason.manual, emit: true);
  }

  Future<void> _closeSocket(
    LanDisconnectReason reason, {
    required bool emit,
  }) async {
    final ws = _socket;
    _clearConnection();
    if (ws != null) {
      try {
        await ws.close(WebSocketStatus.normalClosure, 'disconnected_by_client');
      } catch (_) {
        // Ignore teardown errors.
      }
      if (emit) _emit(reason);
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
      } else if (type == 'status') {
        _hostName = (decoded['hostName'] as String?) ?? _hostName;
        _batchName = (decoded['batchName'] as String?) ?? _batchName;
        final rawDocs = decoded['documents'];
        if (rawDocs is List<Object?>) {
          _sentDocuments
            ..clear()
            ..addAll(
              rawDocs.whereType<Map<Object?, Object?>>().map(
                (m) => InvoiceDocument.fromJson(m.cast<String, Object?>()),
              ),
            );
        }
        _safeNotify();
      } else if (type == 'batch_catalog') {
        final rawBatches = decoded['batches'];
        final devName = (decoded['deviceName'] as String?)?.trim() ?? _hostName;
        if (rawBatches is List<Object?>) {
          _peerBatches = [
            for (final item in rawBatches)
              if (item is Map<Object?, Object?>)
                PeerBatchSummary.fromJson({
                  ...item.cast<String, Object?>(),
                  'deviceName': devName,
                }),
          ];
          _safeNotify();
        }
      } else if (type == 'request_open_batch') {
        final batchId = (decoded['batchId'] as String?)?.trim() ?? '';
        if (batchId.isNotEmpty) {
          unawaited(Future.sync(() => onPeerRequestOpenBatch?.call(batchId)));
        }
      } else if (type == 'shared_batch') {
        final rawBatch = decoded['batch'];
        if (rawBatch is Map<Object?, Object?>) {
          final batch = Batch.fromJson(rawBatch.cast<String, Object?>());
          final activate = (decoded['activate'] as bool?) ?? true;
          final rawImages = decoded['images'];
          final images = <String, String>{};
          if (rawImages is Map<Object?, Object?>) {
            for (final entry in rawImages.entries) {
              if (entry.key is String && entry.value is String) {
                images[entry.key as String] = entry.value as String;
              }
            }
          }
          unawaited(
            Future.sync(
              () => onPeerSharedBatchReceived?.call(batch, images, activate),
            ),
          );
        }
      }
    } catch (_) {
      // Ignore malformed messages.
    }
  }

  void _clearConnection() {
    _socket = null;
    _connectedInfo = null;
    _peerBatches = const [];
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
    _autoReconnect = false;
    _cancelReconnect();
    unawaited(_closeSocket(LanDisconnectReason.manual, emit: false));
    unawaited(_events.close());
    super.dispose();
  }
}
