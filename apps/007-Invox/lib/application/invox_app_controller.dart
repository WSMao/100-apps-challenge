import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';

import '../domain/field_schema.dart';
import '../domain/models.dart';
import '../domain/ports.dart';
import '../domain/recognition/recognition.dart';
import '../services/file_batch_store.dart';
import '../services/google_sheets_client.dart';
import '../services/lan_sync_service.dart';
import '../services/native_scanner_bridge.dart';
import '../services/pdf_merger_service.dart';
import '../services/share_service.dart';
import 'pending_sync_queue.dart';

class InvoxAppController extends ChangeNotifier {
  InvoxAppController({
    required this._authClient,
    required this._batchStore,
    LocalSettingsStore? settingsStore,
    GoogleSheetsService? sheetsService,
    PendingSyncQueue? pendingSyncQueue,
    this._urlLauncher = const NoOpUrlLauncher(),
    this._pdfMergerService = const PdfMergerService(),
    this._shareService = const IosShareService(),
    this._aiFixer = const LocalStubAiInvoiceFixer(),
    this._clock = const SystemClock(),
    LanPairingClient? lanPairingClient,
    this._confirmIdentity,
  }) : _settingsStore = settingsStore ?? InMemorySettingsStore(),
       _ownsLanClient = lanPairingClient == null,
       _lanPairingClient = lanPairingClient ?? LanPairingClient(),
       _sheetsService =
           sheetsService ??
           GoogleSheetsService(
             transport: LocalDemoGoogleSheetsTransport(),
             accessTokenProvider: () async => 'local-demo-token',
           ) {
    _pendingSyncQueue =
        pendingSyncQueue ??
        PendingSyncQueue(
          sheetsService: _sheetsService,
          store: InMemoryPendingSyncStore(),
          clock: _clock,
        );
    _lanPairingClient.addListener(notifyListeners);
  }

  final GoogleAuthClient _authClient;
  final LocalBatchStore _batchStore;
  final LocalSettingsStore _settingsStore;
  final GoogleSheetsService _sheetsService;
  late final PendingSyncQueue _pendingSyncQueue;
  final LanPairingClient _lanPairingClient;
  final bool _ownsLanClient;
  final ExternalUrlLauncher _urlLauncher;
  final PdfMergerService _pdfMergerService;
  final ShareService _shareService;
  final AiInvoiceFixer _aiFixer;
  final Clock _clock;
  final Future<bool> Function()? _confirmIdentity;
  final DuplicateInvoiceDetector _duplicateDetector =
      const DuplicateInvoiceDetector();

  GoogleUser? _currentUser;
  MobileTab _activeTab = MobileTab.work;
  Batch? _activeBatch;
  List<Batch> _historyBatches = const [];
  AppPreferences _preferences = AppPreferences();
  bool _historyLoaded = false;
  Future<void>? _historyLoading;
  bool _disposed = false;
  bool _isSigningIn = false;
  String? _signInError;
  bool _isOnline = true;
  int _documentSeq = 0;
  final Set<String> _aiFixingIds = <String>{};

  /// Asks the person to prove who they are before showing a secret.
  Future<bool> confirmIdentity() async => await _confirmIdentity?.call() ?? true;

  GoogleUser? get currentUser => _currentUser;
  bool get isSignedIn => _currentUser != null;
  bool get isSigningIn => _isSigningIn;
  String? get signInError => _signInError;
  MobileTab get activeTab => _activeTab;
  Batch? get activeBatch => _activeBatch;
  List<Batch> get historyBatches => _historyBatches;

  AppPreferences get preferences => _preferences;
  FieldSchema get fieldSchema => _preferences.fieldSchema;
  bool get taxReverseEnabled => _preferences.taxReverseEnabled;
  bool get pdfHeaderEnabled => _preferences.pdfHeaderEnabled;
  List<FieldDefinition> get pdfHeaderFields =>
      _preferences.orderedPdfHeaderFields;
  List<String> get pdfHeaderEnabledKeys =>
      _preferences.orderedEnabledPdfHeaderKeys;
  InvoiceDateFormat get dateFormat => _preferences.dateFormat;
  AiProviderConfig get aiConfig => _preferences.aiConfig;
  SpreadsheetTarget? get sheetTarget => _activeBatch?.sheetTarget;
  int get pendingSyncCount => _pendingSyncQueue.pendingCount;
  bool get isSyncing => _pendingSyncQueue.isRetrying;
  String? get lastPendingSyncError => _pendingSyncQueue.pendingEntries
      .map((e) => e.lastError)
      .whereType<String>()
      .where((e) => e.trim().isNotEmpty)
      .firstOrNull;
  bool get isOnline => _isOnline;
  bool isAiFixing(String documentId) => _aiFixingIds.contains(documentId);
  LanPairingServer? _attachedLanServer;
  String? _sharedBatchId;
  bool _suppressLanBroadcast = false;

  bool get isPairedWithDesktop => _lanPairingClient.isConnected;
  bool get hasLanPeerConnected =>
      _lanPairingClient.isConnected ||
      (_attachedLanServer?.isClientConnected ?? false);
  String get lanPeerDeviceName {
    if (_lanPairingClient.isConnected) {
      return _lanPairingClient.hostName.isNotEmpty
          ? _lanPairingClient.hostName
          : '電腦端';
    }
    if (_attachedLanServer?.isClientConnected ?? false) {
      return _attachedLanServer!.connectedClientName;
    }
    return '';
  }

  List<PeerBatchSummary> get peerBatches {
    if (_lanPairingClient.isConnected) {
      return _lanPairingClient.peerBatches;
    }
    if (_attachedLanServer?.isClientConnected ?? false) {
      return _attachedLanServer!.peerBatches;
    }
    return const [];
  }

  void attachLanServer(LanPairingServer? server) {
    if (_attachedLanServer == server) return;
    _attachedLanServer?.removeListener(_onLanPeerChanged);
    _attachedLanServer = server;
    if (server != null) {
      server.onPeerRequestOpenBatch = _handlePeerRequestOpenBatch;
      server.onPeerSharedBatchReceived = _handlePeerSharedBatchReceived;
      server.addListener(_onLanPeerChanged);
      broadcastLocalBatchCatalog();
    }
  }

  void _onLanPeerChanged() {
    if (hasLanPeerConnected) {
      broadcastLocalBatchCatalog();
    }
    notifyListeners();
  }

  List<PeerBatchSummary> _buildLocalBatchCatalog() {
    final active = _activeBatch;
    return <PeerBatchSummary>[
      if (active != null)
        PeerBatchSummary.fromBatch(active, isActiveOnPeer: true),
      for (final b in _historyBatches)
        if (b.id != active?.id)
          PeerBatchSummary.fromBatch(b, isActiveOnPeer: false),
    ];
  }

  void broadcastLocalBatchCatalog() {
    final catalog = _buildLocalBatchCatalog();
    _lanPairingClient.updateLocalBatchCatalog(catalog);
    _attachedLanServer?.updateLocalBatchCatalog(catalog);
  }

  Future<Map<String, String>> _encodeBatchImages(Batch batch) async {
    final map = <String, String>{};
    for (final doc in batch.documents) {
      final path = doc.imagePath;
      if (path != null && path.isNotEmpty) {
        try {
          final file = File(path);
          if (await file.exists()) {
            map[doc.id] = base64Encode(await file.readAsBytes());
          }
        } catch (_) {}
      } else if (doc.imageBytes != null && doc.imageBytes!.isNotEmpty) {
        map[doc.id] = base64Encode(doc.imageBytes!);
      }
    }
    return map;
  }

  Future<void> shareActiveBatchWithPeer({bool activate = true}) async {
    if (_suppressLanBroadcast || !hasLanPeerConnected) return;
    final batch = _activeBatch;
    if (batch == null) return;
    _sharedBatchId = batch.id;
    final images = activate
        ? await _encodeBatchImages(batch)
        : const <String, String>{};
    if (_lanPairingClient.isConnected) {
      _lanPairingClient.sendSharedBatch(
        batch,
        imagesBase64: images,
        activate: activate,
      );
    }
    if (_attachedLanServer?.isClientConnected ?? false) {
      _attachedLanServer!.sendSharedBatch(
        batch,
        imagesBase64: images,
        activate: activate,
      );
    }
  }

  Future<void> openPeerBatch(String batchId) async {
    if (!hasLanPeerConnected) return;
    _sharedBatchId = batchId;
    if (_lanPairingClient.isConnected) {
      _lanPairingClient.requestOpenPeerBatch(batchId);
    } else if (_attachedLanServer?.isClientConnected ?? false) {
      _attachedLanServer!.requestOpenPeerBatch(batchId);
    }
  }

  Future<void> _handlePeerRequestOpenBatch(String batchId) async {
    await ensureHistoryLoaded();
    if (_activeBatch?.id != batchId) {
      final inHistory = _historyBatches.any((b) => b.id == batchId);
      if (!inHistory) return;
      _suppressLanBroadcast = true;
      try {
        if (_activeBatch != null) {
          await endActiveBatch();
        }
        await reopenHistoryBatch(batchId);
      } finally {
        _suppressLanBroadcast = false;
      }
    }
    await shareActiveBatchWithPeer(activate: true);
    broadcastLocalBatchCatalog();
  }

  Future<void> _handlePeerSharedBatchReceived(
    Batch remoteBatch,
    Map<String, String> imagesBase64,
    bool activate,
  ) async {
    _suppressLanBroadcast = true;
    try {
      await ensureHistoryLoaded();
      final hydratedDocs = <InvoiceDocument>[];
      for (final doc in remoteBatch.documents) {
        final b64 = imagesBase64[doc.id];
        if (b64 != null && b64.isNotEmpty) {
          try {
            final bytes = base64Decode(b64);
            hydratedDocs.add(doc.copyWith(imageBytes: bytes));
            continue;
          } catch (_) {}
        }
        InvoiceDocument? existingLocal;
        for (final localDoc
            in _activeBatch?.documents ?? const <InvoiceDocument>[]) {
          if (localDoc.id == doc.id) {
            existingLocal = localDoc;
            break;
          }
        }
        hydratedDocs.add(
          existingLocal != null
              ? doc.copyWith(
                  imagePath: existingLocal.imagePath,
                  imageBytes: existingLocal.imageBytes,
                )
              : doc,
        );
      }

      final merged = remoteBatch.copyWith(
        isArchived: false,
        documents: hydratedDocs,
      );
      _sharedBatchId = merged.id;

      if (activate || _activeBatch?.id == merged.id) {
        if (_activeBatch != null && _activeBatch!.id != merged.id) {
          final prev = _activeBatch!.copyWith(isArchived: true);
          await _batchStore.saveHistoryBatch(prev);
        }
        final store = _batchStore;
        final Batch persisted;
        if (store is FileLocalBatchStore) {
          persisted = await store.persistActiveBatch(merged);
        } else {
          await _batchStore.saveActiveBatch(merged);
          persisted = merged;
        }
        _activeBatch = persisted;
        await _batchStore.saveHistoryBatch(
          persisted.copyWith(isArchived: false),
        );
        _historyBatches = await _batchStore.loadHistoryBatches();
        notifyListeners();
      }
    } finally {
      _suppressLanBroadcast = false;
    }
  }

  void _syncSharedBatchIfConnected() {
    if (_suppressLanBroadcast || !hasLanPeerConnected) return;
    final active = _activeBatch;
    if (active != null && _sharedBatchId == active.id) {
      unawaited(shareActiveBatchWithPeer(activate: false));
    }
    broadcastLocalBatchCatalog();
  }
  LanPairingInfo? get pairedDesktopInfo => _lanPairingClient.connectedInfo;
  String get pairedDesktopBatchName => _lanPairingClient.batchName;
  String get pairedDesktopHostName => _lanPairingClient.hostName;
  int get desktopOutboxCount => _lanPairingClient.outbox.length;
  bool get isReconnectingDesktop => _lanPairingClient.isReconnecting;
  Stream<LanDisconnectReason> get desktopDisconnectEvents =>
      _lanPairingClient.disconnectEvents;
  List<InvoiceDocument> get sentToDesktopDocuments =>
      _lanPairingClient.sentDocuments;

  Future<void> pairWithDesktop(LanPairingInfo info) async {
    _lanPairingClient.onPeerRequestOpenBatch = _handlePeerRequestOpenBatch;
    _lanPairingClient.onPeerSharedBatchReceived =
        _handlePeerSharedBatchReceived;
    await ensureHistoryLoaded();
    broadcastLocalBatchCatalog();
    await _lanPairingClient.connect(info);
    broadcastLocalBatchCatalog();
    notifyListeners();
  }

  Future<bool> reconnectLastDesktop() => _lanPairingClient.reconnectLast();

  Future<void> disconnectDesktop() async {
    final pendingOutbox = _lanPairingClient.drainOutbox();
    if (pendingOutbox.isNotEmpty) {
      if (_activeBatch == null) {
        await startBatch(defaultBatchName);
      }
      for (final doc in pendingOutbox) {
        await _upsertDocumentInActiveBatch(
          doc.copyWith(verified: false, synced: false),
        );
      }
    }
    await _lanPairingClient.disconnect();
    notifyListeners();
  }

  Future<bool> sendDocumentToDesktop(InvoiceDocument doc) {
    return _lanPairingClient.sendInvoice(doc);
  }

  String get defaultBatchName {
    final d = _clock.now();
    final y = d.year.toString().padLeft(4, '0');
    final m = d.month.toString().padLeft(2, '0');
    final day = d.day.toString().padLeft(2, '0');
    return '$y-$m-$day';
  }

  /// Loads persisted state in parallel. With [loadHistory] = false the (large)
  /// history list is deferred until [ensureHistoryLoaded] is called.
  Future<void> initialize({bool loadHistory = true}) async {
    final results = await Future.wait<Object?>([
      _authClient.currentUser(),
      _batchStore.loadActiveBatch(),
      _settingsStore.loadPreferences(),
      _pendingSyncQueue.initialize(),
      if (loadHistory) _batchStore.loadHistoryBatches(),
    ]);
    _currentUser = results[0] as GoogleUser?;
    _activeBatch = results[1] as Batch?;
    _preferences = results[2] as AppPreferences;
    if (loadHistory) {
      _historyBatches = results[4] as List<Batch>;
      _historyLoaded = true;
    }
    notifyListeners();
    if (sheetTarget != null && pendingSyncCount > 0) {
      unawaited(retryPendingSync().then<void>((_) {}, onError: (_) {}));
    }
  }

  bool get isHistoryLoaded => _historyLoaded;

  /// Loads history batches once (idempotent, concurrent-safe).
  Future<void> ensureHistoryLoaded() {
    if (_historyLoaded) return Future.value();
    return _historyLoading ??= () async {
      try {
        _historyBatches = await _batchStore.loadHistoryBatches();
        _historyLoaded = true;
        notifyListeners();
      } finally {
        _historyLoading = null;
      }
    }();
  }

  @override
  void dispose() {
    _disposed = true;
    _lanPairingClient.removeListener(notifyListeners);
    if (_ownsLanClient) _lanPairingClient.dispose();
    super.dispose();
  }

  @override
  void notifyListeners() {
    if (_disposed) return;
    super.notifyListeners();
  }

  Future<void> signInWithGoogle() async {
    if (_isSigningIn) return;
    _isSigningIn = true;
    _signInError = null;
    notifyListeners();
    try {
      _currentUser = await _authClient.signIn();
      _activeTab = MobileTab.work;
    } catch (error) {
      _signInError = error.toString().replaceFirst(
        RegExp(r'^GoogleOAuthException\((.*)\)$'),
        r'$1',
      );
    } finally {
      _isSigningIn = false;
      notifyListeners();
    }
  }

  Future<void> signOut() async {
    await _authClient.signOut();
    await _lanPairingClient.disconnect();
    _currentUser = null;
    _activeBatch = null;
    _historyBatches = const [];
    _historyLoaded = false;
    _aiFixingIds.clear();
    _signInError = null;
    _isSigningIn = false;
    _activeTab = MobileTab.work;
    notifyListeners();
  }

  void selectTab(MobileTab tab) {
    if (_activeTab == tab) return;
    _activeTab = tab;
    notifyListeners();
  }

  Future<void> startBatch(String rawName) async {
    final trimmed = rawName.trim();
    final name = trimmed.isEmpty ? defaultBatchName : trimmed;
    final now = _clock.now();
    final batch = Batch(
      id: 'batch-${now.microsecondsSinceEpoch}',
      name: name,
      createdAt: now,
    );
    _activeBatch = batch;
    await _batchStore.saveActiveBatch(batch);
    notifyListeners();
    if (!_suppressLanBroadcast && hasLanPeerConnected) {
      unawaited(shareActiveBatchWithPeer(activate: true));
      broadcastLocalBatchCatalog();
    }
  }

  Future<void> renameActiveBatch(String rawName) async {
    final batch = _activeBatch;
    if (batch == null) return;
    await renameBatch(batch.id, rawName);
  }

  Future<void> renameBatch(String batchId, String rawName) async {
    final trimmed = rawName.trim();
    if (trimmed.isEmpty) return;
    var changed = false;
    final active = _activeBatch;
    if (active != null && active.id == batchId && active.name != trimmed) {
      _activeBatch = active.copyWith(name: trimmed);
      await _batchStore.saveActiveBatch(_activeBatch);
      changed = true;
    }
    final histIdx = _historyBatches.indexWhere((b) => b.id == batchId);
    if (histIdx >= 0 && _historyBatches[histIdx].name != trimmed) {
      await _batchStore.saveHistoryBatch(
        _historyBatches[histIdx].copyWith(name: trimmed),
      );
      _historyBatches = await _batchStore.loadHistoryBatches();
      changed = true;
    }
    if (changed) {
      notifyListeners();
      _syncSharedBatchIfConnected();
    }
  }

  Future<void> endActiveBatch() async {
    final batch = _activeBatch;
    if (batch == null) return;
    final archived = batch.copyWith(isArchived: true);
    await _batchStore.saveHistoryBatch(archived);
    _historyBatches = await _batchStore.loadHistoryBatches();
    _historyLoaded = true;
    _activeBatch = null;
    await _batchStore.saveActiveBatch(null);
    notifyListeners();
    broadcastLocalBatchCatalog();
  }

  Future<void> reopenHistoryBatch(
    String batchId, {
    bool saveCurrent = true,
  }) async {
    await ensureHistoryLoaded();
    final idx = _historyBatches.indexWhere((b) => b.id == batchId);
    if (idx < 0) return;
    final target = _historyBatches[idx];

    final current = _activeBatch;
    if (current != null && current.id != target.id) {
      if (saveCurrent) {
        await _batchStore.saveHistoryBatch(current);
        _historyBatches = await _batchStore.loadHistoryBatches();
      } else if (!_historyBatches.any((b) => b.id == current.id)) {
        // Only discard images of an active batch that has no history copy.
        await _batchStore.clearBatchImages(current.id);
      }
    }

    final reopened = target.copyWith(isArchived: false);
    _activeBatch = reopened;
    await _batchStore.saveActiveBatch(reopened);
    _activeTab = MobileTab.work;
    notifyListeners();
    if (!_suppressLanBroadcast && hasLanPeerConnected) {
      unawaited(shareActiveBatchWithPeer(activate: true));
      broadcastLocalBatchCatalog();
    }
  }

  Future<void> deleteHistoryBatch(String batchId) async {
    // Never delete the batch currently being worked on.
    if (_activeBatch?.id == batchId) return;
    await ensureHistoryLoaded();
    for (final b in _historyBatches.where((b) => b.id == batchId)) {
      for (final d in b.documents) {
        await _pendingSyncQueue.removeEntry(d.id);
      }
    }
    await _batchStore.deleteHistoryBatch(batchId);
    _historyBatches = await _batchStore.loadHistoryBatches();
    notifyListeners();
  }

  Future<Uint8List> exportBatchPdf(
    Batch batch, {
    required ShareDestination destination,
  }) async {
    final bytes = await _pdfMergerService.generateBatchPdf(
      batch: batch,
      includeHeaderSummary: _preferences.pdfHeaderEnabled,
      dateFormat: _preferences.dateFormat,
      headerFieldKeys: _preferences.orderedEnabledPdfHeaderKeys,
      schema: _preferences.fieldSchema,
    );
    await _shareService.sharePdf(
      SharePdfRequest(
        fileName: '${batch.name}.pdf',
        pdfBytes: bytes,
        destination: destination,
        subject: batch.name,
      ),
    );
    return bytes;
  }

  Future<void> clearBatchLocalImages(String batchId) async {
    await _batchStore.clearBatchImages(batchId);
    _activeBatch = await _batchStore.loadActiveBatch();
    _historyBatches = await _batchStore.loadHistoryBatches();
    notifyListeners();
  }

  // --- Settings & Field Schema ---

  Future<void> toggleTaxReverse(bool enabled) async {
    if (_preferences.taxReverseEnabled == enabled) return;
    _preferences = _preferences.copyWith(taxReverseEnabled: enabled);
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  Future<void> togglePdfHeader(bool enabled) async {
    if (_preferences.pdfHeaderEnabled == enabled) return;
    _preferences = _preferences.copyWith(pdfHeaderEnabled: enabled);
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  Future<void> togglePdfHeaderField(String key, bool enabled) async {
    final next = List<String>.of(_preferences.pdfHeaderEnabledKeys);
    if (enabled) {
      if (!next.contains(key)) next.add(key);
    } else {
      next.remove(key);
    }
    _preferences = _preferences.copyWith(pdfHeaderEnabledKeys: next);
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  Future<void> reorderPdfHeaderFields(int oldIndex, int newIndex) async {
    final orderedKeys = [
      for (final f in _preferences.orderedPdfHeaderFields) f.key,
    ];
    if (oldIndex < 0 || oldIndex >= orderedKeys.length) return;
    var targetIndex = newIndex;
    if (targetIndex > oldIndex) targetIndex -= 1;
    targetIndex = targetIndex.clamp(0, orderedKeys.length - 1);
    final moved = orderedKeys.removeAt(oldIndex);
    orderedKeys.insert(targetIndex, moved);
    _preferences = _preferences.copyWith(pdfHeaderFieldOrder: orderedKeys);
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  Future<void> setDateFormat(InvoiceDateFormat format) async {
    if (_preferences.dateFormat == format) return;
    _preferences = _preferences.copyWith(dateFormat: format);
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  Future<void> setAiProviderConfig(AiProviderConfig config) async {
    _preferences = _preferences.copyWith(aiConfig: config);
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  Future<String> testAiConnection() => _aiFixer.testConnection();

  Future<void> toggleFieldEnabled(String key, bool enabled) async {
    _preferences = _preferences.copyWith(
      fieldSchema: _preferences.fieldSchema.toggleField(key, enabled),
    );
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  Future<void> toggleFieldRequired(String key, bool required) async {
    _preferences = _preferences.copyWith(
      fieldSchema: _preferences.fieldSchema.toggleFieldRequired(key, required),
    );
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  Future<void> reorderFields(int oldIndex, int newIndex) async {
    _preferences = _preferences.copyWith(
      fieldSchema: _preferences.fieldSchema.reorder(oldIndex, newIndex),
    );
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  Future<void> addCustomField({
    required String label,
    String? defaultValue,
  }) async {
    _preferences = _preferences.copyWith(
      fieldSchema: _preferences.fieldSchema.addCustomField(
        label: label,
        defaultValue: defaultValue,
      ),
    );
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  Future<void> removeCustomField(String key) async {
    _preferences = _preferences.copyWith(
      fieldSchema: _preferences.fieldSchema.removeCustomField(key),
    );
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  // --- Google Sheets Target & Pending Sync Queue ---

  Future<SpreadsheetTarget> createSpreadsheet({
    required String title,
    String tabName = 'Invox',
  }) async {
    final created = await _sheetsService.createSpreadsheet(
      title: title,
      tabName: tabName,
    );
    await selectSpreadsheetTarget(created);
    return created;
  }

  Future<List<SpreadsheetTarget>> listAccessibleSpreadsheets() async {
    final all = await _sheetsService.listAccessibleSpreadsheets();
    final hidden = _preferences.hiddenSpreadsheetIds.toSet();
    if (hidden.isEmpty) return all;
    return all.where((s) => !hidden.contains(s.spreadsheetId)).toList();
  }

  Future<void> removeSpreadsheetsFromApp(
    Iterable<String> spreadsheetIds, {
    bool alsoTrashInGoogleDrive = false,
  }) async {
    final ids = spreadsheetIds.where((id) => id.isNotEmpty).toSet();
    if (ids.isEmpty) return;

    if (alsoTrashInGoogleDrive) {
      for (final id in ids) {
        await _sheetsService.trashSpreadsheet(id);
      }
    }

    final nextHidden = <String>{
      ..._preferences.hiddenSpreadsheetIds,
      ...ids,
    }.toList();
    final clearPrefTarget =
        _preferences.sheetTarget != null &&
        ids.contains(_preferences.sheetTarget!.spreadsheetId);
    _preferences = _preferences.copyWith(
      hiddenSpreadsheetIds: nextHidden,
      clearSheetTarget: clearPrefTarget,
    );
    await _settingsStore.savePreferences(_preferences);

    final active = _activeBatch;
    if (active != null &&
        active.sheetTarget != null &&
        ids.contains(active.sheetTarget!.spreadsheetId)) {
      _activeBatch = active.copyWith(clearSheetTarget: true);
      await _batchStore.saveActiveBatch(_activeBatch);
    }

    var historyChanged = false;
    for (final batch in _historyBatches) {
      if (batch.sheetTarget != null &&
          ids.contains(batch.sheetTarget!.spreadsheetId)) {
        await _batchStore.saveHistoryBatch(
          batch.copyWith(clearSheetTarget: true),
        );
        historyChanged = true;
      }
    }
    if (historyChanged) {
      _historyBatches = await _batchStore.loadHistoryBatches();
    }
    notifyListeners();
  }

  Future<String> renameSpreadsheet({
    required String spreadsheetId,
    required String newTitle,
  }) async {
    final renamed = await _sheetsService.renameSpreadsheet(
      spreadsheetId: spreadsheetId,
      newTitle: newTitle,
    );
    if (_preferences.sheetTarget?.spreadsheetId == spreadsheetId) {
      _preferences = _preferences.copyWith(
        sheetTarget: _preferences.sheetTarget!.copyWith(
          spreadsheetTitle: renamed,
        ),
      );
      await _settingsStore.savePreferences(_preferences);
    }
    final active = _activeBatch;
    if (active != null &&
        active.sheetTarget?.spreadsheetId == spreadsheetId) {
      _activeBatch = active.copyWith(
        sheetTarget: active.sheetTarget!.copyWith(spreadsheetTitle: renamed),
      );
      await _batchStore.saveActiveBatch(_activeBatch);
    }
    var historyChanged = false;
    for (final batch in _historyBatches) {
      if (batch.sheetTarget?.spreadsheetId == spreadsheetId) {
        await _batchStore.saveHistoryBatch(
          batch.copyWith(
            sheetTarget: batch.sheetTarget!.copyWith(spreadsheetTitle: renamed),
          ),
        );
        historyChanged = true;
      }
    }
    if (historyChanged) {
      _historyBatches = await _batchStore.loadHistoryBatches();
    }
    notifyListeners();
    return renamed;
  }

  Future<String> renameSheetTab({
    required String spreadsheetId,
    required String oldTabName,
    required String newTabName,
  }) async {
    final renamed = await _sheetsService.renameSheetTab(
      spreadsheetId: spreadsheetId,
      oldTabName: oldTabName,
      newTabName: newTabName,
    );
    if (_preferences.sheetTarget?.spreadsheetId == spreadsheetId &&
        _preferences.sheetTarget?.sheetTabName == oldTabName) {
      _preferences = _preferences.copyWith(
        sheetTarget: _preferences.sheetTarget!.copyWith(sheetTabName: renamed),
      );
      await _settingsStore.savePreferences(_preferences);
    }
    final active = _activeBatch;
    if (active != null &&
        active.sheetTarget?.spreadsheetId == spreadsheetId &&
        active.sheetTarget?.sheetTabName == oldTabName) {
      _activeBatch = active.copyWith(
        sheetTarget: active.sheetTarget!.copyWith(sheetTabName: renamed),
      );
      await _batchStore.saveActiveBatch(_activeBatch);
    }
    var historyChanged = false;
    for (final batch in _historyBatches) {
      if (batch.sheetTarget?.spreadsheetId == spreadsheetId &&
          batch.sheetTarget?.sheetTabName == oldTabName) {
        await _batchStore.saveHistoryBatch(
          batch.copyWith(
            sheetTarget: batch.sheetTarget!.copyWith(sheetTabName: renamed),
          ),
        );
        historyChanged = true;
      }
    }
    if (historyChanged) {
      _historyBatches = await _batchStore.loadHistoryBatches();
    }
    notifyListeners();
    return renamed;
  }

  Future<List<String>> listSheetTabs(String spreadsheetId) {
    return _sheetsService.listSheetTabs(spreadsheetId);
  }

  Future<String> addSheetTab({
    required String spreadsheetId,
    required String tabName,
  }) {
    return _sheetsService.addSheetTab(
      spreadsheetId: spreadsheetId,
      tabName: tabName,
    );
  }

  Future<void> selectSpreadsheetTarget(SpreadsheetTarget target) async {
    _preferences = _preferences.copyWith(sheetTarget: target);
    await _settingsStore.savePreferences(_preferences);
    final active = _activeBatch;
    if (active != null) {
      final updatedActive = active.copyWith(sheetTarget: target);
      _activeBatch = updatedActive;
      await _batchStore.saveActiveBatch(updatedActive);
    }
    notifyListeners();
    _syncSharedBatchIfConnected();
    if (pendingSyncCount > 0) {
      unawaited(retryPendingSync().then<void>((_) {}, onError: (_) {}));
    }
  }

  Future<void> disconnectSpreadsheetTarget() async {
    _preferences = _preferences.copyWith(clearSheetTarget: true);
    await _settingsStore.savePreferences(_preferences);
    final active = _activeBatch;
    if (active != null) {
      final updatedActive = active.copyWith(clearSheetTarget: true);
      _activeBatch = updatedActive;
      await _batchStore.saveActiveBatch(updatedActive);
    }
    notifyListeners();
    _syncSharedBatchIfConnected();
  }

  Future<void> unlinkHistoryBatchSpreadsheet(String batchId) async {
    final idx = _historyBatches.indexWhere((b) => b.id == batchId);
    if (idx < 0) return;
    final updated = _historyBatches[idx].copyWith(clearSheetTarget: true);
    await _batchStore.saveHistoryBatch(updated);
    _historyBatches = await _batchStore.loadHistoryBatches();
    if (_activeBatch?.id == batchId) {
      _activeBatch = _activeBatch!.copyWith(clearSheetTarget: true);
      await _batchStore.saveActiveBatch(_activeBatch);
    }
    notifyListeners();
  }

  Future<bool> openTargetSpreadsheet() async {
    final target = sheetTarget;
    if (target == null) return false;
    return openSpreadsheetTarget(target);
  }

  Future<bool> openSpreadsheetTarget(SpreadsheetTarget target) {
    return _urlLauncher.launchExternalUrl(Uri.parse(target.spreadsheetUrl));
  }

  Future<void> linkHistoryBatchSpreadsheet(
    String batchId,
    SpreadsheetTarget target,
  ) async {
    final idx = _historyBatches.indexWhere((b) => b.id == batchId);
    if (idx < 0) return;
    final updated = _historyBatches[idx].copyWith(sheetTarget: target);
    await _batchStore.saveHistoryBatch(updated);
    _historyBatches = await _batchStore.loadHistoryBatches();
    if (_activeBatch?.id == batchId) {
      _activeBatch = _activeBatch!.copyWith(sheetTarget: target);
      await _batchStore.saveActiveBatch(_activeBatch);
    }
    notifyListeners();
  }

  Future<SpreadsheetTarget> createSpreadsheetForHistoryBatch({
    required String batchId,
    required String title,
    String tabName = '發票紀錄',
  }) async {
    final created = await _sheetsService.createSpreadsheet(
      title: title,
      tabName: tabName,
    );
    await linkHistoryBatchSpreadsheet(batchId, created);
    return created;
  }

  /// Exports one or more [batches] into a single Google Spreadsheet file,
  /// creating one dedicated sheet tab per batch.
  Future<SpreadsheetTarget> exportBatchesToGoogleSheet({
    required String title,
    required List<Batch> batches,
  }) async {
    return _sheetsService.exportBatchesToSpreadsheet(
      title: title,
      batches: batches,
      schema: _preferences.fieldSchema,
      dateFormat: _preferences.dateFormat,
    );
  }

  /// Converts a [RecognizedInvoice] and optional perspective-corrected JPEG
  /// bytes into a new [InvoiceDocument], populating default values for any
  /// enabled custom fields in [fieldSchema].
  InvoiceDocument createDocumentFromRecognition(
    RecognizedInvoice recognized, {
    Uint8List? flattenedJpeg,
    String? imagePath,
    List<OcrTextBlock> ocrBlocks = const [],
    double imageAspectRatio = 0.68,
  }) {
    _documentSeq++;
    final now = _clock.now();
    final customDefaults = <String, String>{};
    for (final field in _preferences.fieldSchema.fields) {
      if (field.isCustom &&
          field.defaultValue != null &&
          field.defaultValue!.isNotEmpty) {
        customDefaults[field.key] = field.defaultValue!;
      }
    }

    final sourceStr = switch (recognized.source) {
      RecognitionSource.qr || RecognitionSource.qrWithOcr => 'qr',
      RecognitionSource.external => 'ai',
      RecognitionSource.ocr || RecognitionSource.none => 'ocr',
    };

    final rawBlocks = ocrBlocks
        .map(
          (b) => OcrOverlayBox(
            text: b.text,
            left: b.boundingBox.left,
            top: b.boundingBox.top,
            width: b.boundingBox.width,
            height: b.boundingBox.height,
          ),
        )
        .toList(growable: false);

    // Only emit matched OCR overlays for fields that are enabled in FieldSchema.
    // Unmatched or disabled text is omitted from the automatic overlay to avoid clutter.
    final enabledByKey = <String, FieldDefinition>{
      for (final f in _preferences.fieldSchema.fields)
        if (f.enabled) f.key: f,
    };
    final matchedOverlays = <OcrOverlayBox>[];
    void tryAddFieldOverlay(
      InvoiceFieldKey recognitionKey,
      String schemaKey,
      String? value,
    ) {
      final def = enabledByKey[schemaKey];
      final box = recognized.fieldBoxes[recognitionKey];
      if (def == null || box == null || value == null || value.trim().isEmpty) {
        return;
      }
      matchedOverlays.add(
        OcrOverlayBox(
          text: value.trim(),
          left: box.left,
          top: box.top,
          width: box.width,
          height: box.height,
          fieldKey: schemaKey,
          fieldLabel: def.label,
        ),
      );
    }

    tryAddFieldOverlay(
      InvoiceFieldKey.invoiceNo,
      StandardFieldKeys.invoiceNo,
      recognized.invoiceNo,
    );
    tryAddFieldOverlay(
      InvoiceFieldKey.date,
      StandardFieldKeys.date,
      recognized.date,
    );
    tryAddFieldOverlay(
      InvoiceFieldKey.sellerName,
      StandardFieldKeys.sellerName,
      recognized.sellerName,
    );
    tryAddFieldOverlay(
      InvoiceFieldKey.sellerTaxId,
      StandardFieldKeys.sellerTaxId,
      recognized.sellerTaxId,
    );
    tryAddFieldOverlay(
      InvoiceFieldKey.buyerTaxId,
      StandardFieldKeys.buyerTaxId,
      recognized.buyerTaxId,
    );
    tryAddFieldOverlay(
      InvoiceFieldKey.preTaxAmount,
      StandardFieldKeys.subtotal,
      recognized.preTaxAmount?.toString(),
    );
    tryAddFieldOverlay(
      InvoiceFieldKey.taxAmount,
      StandardFieldKeys.tax,
      recognized.taxAmount?.toString(),
    );
    tryAddFieldOverlay(
      InvoiceFieldKey.totalAmount,
      StandardFieldKeys.total,
      recognized.totalAmount?.toString(),
    );
    tryAddFieldOverlay(
      InvoiceFieldKey.invoiceType,
      StandardFieldKeys.invoiceType,
      recognized.invoiceType,
    );
    tryAddFieldOverlay(
      InvoiceFieldKey.itemsSummary,
      StandardFieldKeys.itemSummary,
      recognized.itemsSummary,
    );

    return InvoiceDocument(
      id: 'inv-${now.microsecondsSinceEpoch}-$_documentSeq',
      invoiceNo: recognized.invoiceNo ?? '',
      date: _preferences.dateFormat.formatString(recognized.date ?? ''),
      sellerName: recognized.sellerName ?? '',
      sellerTaxId: recognized.sellerTaxId ?? '',
      buyerTaxId: recognized.buyerTaxId ?? '',
      subtotal: recognized.preTaxAmount?.toString() ?? '',
      tax: recognized.taxAmount?.toString() ?? '',
      total: recognized.totalAmount?.toString() ?? '',
      invoiceType: recognized.invoiceType ?? '',
      itemSummary: recognized.itemsSummary ?? '',
      customFields: customDefaults,
      recognitionSource: sourceStr,
      ocrOverlays: List.unmodifiable(matchedOverlays),
      rawOcrBlocks: rawBlocks,
      imageAspectRatio: imageAspectRatio > 0 ? imageAspectRatio : 0.68,
      imagePath: imagePath,
      imageBytes: flattenedJpeg,
    );
  }

  /// Assigns a user-selected text snippet (e.g. from interactive OCR text selection)
  /// directly to the specified standard or custom [fieldKey] on [documentId].
  Future<InvoiceDocument?> assignFieldValue(
    String documentId, {
    required String fieldKey,
    required String value,
  }) async {
    final existing = _findDocumentById(documentId);
    if (existing == null) return null;
    final trimmed = value.trim();
    if (trimmed.isEmpty) return null;

    InvoiceDocument updated;
    switch (fieldKey) {
      case StandardFieldKeys.date:
        updated = existing.copyWith(date: trimmed);
      case StandardFieldKeys.invoiceNo:
        updated = existing.copyWith(invoiceNo: trimmed);
      case StandardFieldKeys.sellerTaxId:
        updated = existing.copyWith(sellerTaxId: trimmed);
      case StandardFieldKeys.buyerTaxId:
        updated = existing.copyWith(buyerTaxId: trimmed);
      case StandardFieldKeys.sellerName:
        updated = existing.copyWith(sellerName: trimmed);
      case StandardFieldKeys.subtotal:
        updated = existing.copyWith(subtotal: trimmed);
      case StandardFieldKeys.tax:
        updated = existing.copyWith(tax: trimmed);
      case StandardFieldKeys.total:
        updated = existing.copyWith(total: trimmed);
      case StandardFieldKeys.invoiceType:
        updated = existing.copyWith(invoiceType: trimmed);
      case StandardFieldKeys.itemSummary:
        updated = existing.copyWith(itemSummary: trimmed);
      case StandardFieldKeys.note:
        updated = existing.copyWith(note: trimmed);
      default:
        final nextCustom = Map<String, String>.of(existing.customFields);
        nextCustom[fieldKey] = trimmed;
        updated = existing.copyWith(customFields: nextCustom);
    }

    return saveInvoiceDocument(updated);
  }

  /// Processes all scanned pages from `VNDocumentCameraViewController`,
  /// runs QR/OCR recognition on each page, and saves them directly into
  /// the active batch (v3 scan-first workflow).
  Future<List<InvoiceDocument>> ingestScannedCaptures(
    List<ScannedDocumentCapture> captures, {
    RecognitionPipeline pipeline = const RecognitionPipeline(),
  }) async {
    if ((_activeBatch == null && !isPairedWithDesktop) || captures.isEmpty) {
      return const [];
    }
    final savedDocs = <InvoiceDocument>[];
    for (final capture in captures) {
      final recognized = await pipeline.recognize(
        RecognitionInput(
          qrPayloads: capture.frame.qrPayloads,
          qrRawBytes: capture.frame.qrRawBytes,
          ocrBlocks: capture.frame.ocrBlocks,
          mode: RecognitionMode.auto,
          enableFivePercentTaxFallback: taxReverseEnabled,
        ),
      );
      final draft = createDocumentFromRecognition(
        recognized,
        flattenedJpeg: capture.jpegBytes,
        ocrBlocks: capture.frame.ocrBlocks,
        imageAspectRatio: capture.aspectRatio,
      );
      if (isPairedWithDesktop) {
        final sent = await _lanPairingClient.sendInvoice(draft);
        if (sent) {
          savedDocs.add(draft);
        }
      } else {
        final saved = await saveInvoiceDocument(draft, syncToSheets: false);
        if (saved != null) {
          savedDocs.add(saved);
        }
      }
    }
    return savedDocs;
  }

  /// Reassigns the existing sorted [scanOrder] slots of [sectionDocs] in their
  /// new visual order so dragging/reversing updates each item's effective order.
  static List<InvoiceDocument> _reassignSectionScanOrders(
    List<InvoiceDocument> sectionDocs,
  ) {
    final orders = [
      for (var i = 0; i < sectionDocs.length; i++)
        sectionDocs[i].scanOrder ?? (i + 1),
    ]..sort();
    return [
      for (var i = 0; i < sectionDocs.length; i++)
        sectionDocs[i].copyWith(scanOrder: orders[i]),
    ];
  }

  Future<void> reorderDocumentsInSection({
    required bool verified,
    required int oldIndex,
    required int newIndex,
  }) async {
    final batch = _activeBatch;
    if (batch == null) return;
    final sectionDocs = batch.documents
        .where((d) => d.verified == verified)
        .toList();
    if (oldIndex < 0 || oldIndex >= sectionDocs.length) return;
    final targetIndex = newIndex.clamp(0, sectionDocs.length - 1);
    if (oldIndex == targetIndex) return;

    final moved = sectionDocs.removeAt(oldIndex);
    sectionDocs.insert(targetIndex, moved);
    final updatedSection = _reassignSectionScanOrders(sectionDocs);

    final otherDocs = batch.documents
        .where((d) => d.verified != verified)
        .toList();
    final reordered = verified
        ? [...otherDocs, ...updatedSection]
        : [...updatedSection, ...otherDocs];
    _activeBatch = batch.copyWith(documents: reordered);
    await _batchStore.saveActiveBatch(_activeBatch);
    notifyListeners();
  }

  Future<void> reverseDocumentsInSection({required bool verified}) async {
    final batch = _activeBatch;
    if (batch == null) return;
    final sectionDocs = batch.documents
        .where((d) => d.verified == verified)
        .toList();
    if (sectionDocs.length < 2) return;
    final reversedSection = _reassignSectionScanOrders(
      sectionDocs.reversed.toList(),
    );
    final otherDocs = batch.documents
        .where((d) => d.verified != verified)
        .toList();
    final reordered = verified
        ? [...otherDocs, ...reversedSection]
        : [...reversedSection, ...otherDocs];
    _activeBatch = batch.copyWith(documents: reordered);
    await _batchStore.saveActiveBatch(_activeBatch);
    notifyListeners();
  }

  /// Sorts documents in the pending (`verified: false`) or confirmed
  /// (`verified: true`) section chronologically by invoice transaction date
  /// (earliest first; unparseable/blank dates placed at the end) and updates
  /// their `scanOrder` slots to match the sorted order.
  Future<void> sortDocumentsByDateInSection({
    required bool verified,
    bool ascending = true,
  }) async {
    final batch = _activeBatch;
    if (batch == null) return;
    final sectionDocs = batch.documents
        .where((d) => d.verified == verified)
        .toList();
    if (sectionDocs.length < 2) return;

    final indexed = [
      for (var i = 0; i < sectionDocs.length; i++)
        (i, sectionDocs[i], InvoiceDateFormat.tryParse(sectionDocs[i].date)),
    ];
    indexed.sort((a, b) {
      final da = a.$3;
      final db = b.$3;
      if (da != null && db != null) {
        final cmp = ascending ? da.compareTo(db) : db.compareTo(da);
        if (cmp != 0) return cmp;
      } else if (da != null && db == null) {
        return -1;
      } else if (da == null && db != null) {
        return 1;
      }
      return a.$1.compareTo(b.$1);
    });

    final sortedSection = _reassignSectionScanOrders([
      for (final item in indexed) item.$2,
    ]);
    final otherDocs = batch.documents
        .where((d) => d.verified != verified)
        .toList();
    final reordered = verified
        ? [...otherDocs, ...sortedSection]
        : [...sortedSection, ...otherDocs];
    _activeBatch = batch.copyWith(documents: reordered);
    await _batchStore.saveActiveBatch(_activeBatch);
    notifyListeners();
  }

  /// Sorts documents in the pending (`verified: false`) or confirmed
  /// (`verified: true`) section by numeric total amount and updates `scanOrder`.
  Future<void> sortDocumentsByAmountInSection({
    required bool verified,
    bool ascending = false,
  }) async {
    final batch = _activeBatch;
    if (batch == null) return;
    final sectionDocs = batch.documents
        .where((d) => d.verified == verified)
        .toList();
    if (sectionDocs.length < 2) return;

    final indexed = [
      for (var i = 0; i < sectionDocs.length; i++)
        (i, sectionDocs[i], sectionDocs[i].numericTotal),
    ];
    indexed.sort((a, b) {
      final cmp = ascending ? a.$3.compareTo(b.$3) : b.$3.compareTo(a.$3);
      return cmp != 0 ? cmp : a.$1.compareTo(b.$1);
    });

    final sortedSection = _reassignSectionScanOrders([
      for (final item in indexed) item.$2,
    ]);
    final otherDocs = batch.documents
        .where((d) => d.verified != verified)
        .toList();
    final reordered = verified
        ? [...otherDocs, ...sortedSection]
        : [...sortedSection, ...otherDocs];
    _activeBatch = batch.copyWith(documents: reordered);
    await _batchStore.saveActiveBatch(_activeBatch);
    notifyListeners();
  }

  Future<void> setDocumentRotation(String documentId, int quarterTurns) async {
    final batch = _activeBatch;
    if (batch == null) return;
    final idx = batch.documents.indexWhere((d) => d.id == documentId);
    if (idx < 0) return;
    final normalized = ((quarterTurns % 4) + 4) % 4;
    final current = batch.documents[idx];
    if (current.rotationQuarterTurns == normalized) return;
    await _upsertDocumentInActiveBatch(
      current.copyWith(rotationQuarterTurns: normalized),
    );
    notifyListeners();
  }

  Future<void> _shiftSyncedRowIndices({
    required String spreadsheetId,
    required String sheetTabName,
    required int fromRowIndex,
    required int delta,
    String? excludeDocumentId,
  }) async {
    final batch = _activeBatch;
    if (batch == null || delta == 0) return;
    var changed = false;
    final nextDocs = <InvoiceDocument>[];
    for (final doc in batch.documents) {
      if (doc.id != excludeDocumentId &&
          doc.sheetRowIndex != null &&
          doc.sheetRowIndex! >= fromRowIndex &&
          doc.syncedSpreadsheetId == spreadsheetId &&
          doc.syncedSheetTabName == sheetTabName) {
        final nextRow = doc.sheetRowIndex! + delta;
        if (nextRow >= 2) {
          nextDocs.add(doc.copyWith(sheetRowIndex: nextRow));
          changed = true;
          continue;
        }
      }
      nextDocs.add(doc);
    }
    if (changed) {
      _activeBatch = batch.copyWith(documents: nextDocs);
      await _batchStore.saveActiveBatch(_activeBatch);
    }
  }

  int? _resolveScanOrderInsertRow(
    Batch batch,
    SpreadsheetTarget target,
    InvoiceDocument doc,
  ) {
    final myOrder = doc.scanOrder;
    if (myOrder == null) return null;
    int? earliestRowAfter;
    for (final other in batch.documents) {
      if (other.id == doc.id) continue;
      if (other.sheetRowIndex == null) continue;
      if (other.syncedSpreadsheetId != target.spreadsheetId ||
          other.syncedSheetTabName != target.sheetTabName) {
        continue;
      }
      final otherOrder = other.scanOrder;
      if (otherOrder != null && otherOrder > myOrder) {
        if (earliestRowAfter == null ||
            other.sheetRowIndex! < earliestRowAfter) {
          earliestRowAfter = other.sheetRowIndex!;
        }
      }
    }
    return earliestRowAfter;
  }

  Future<InvoiceDocument?> _syncDocumentOrdered(
    Batch batch,
    InvoiceDocument document,
  ) async {
    final target = _resolveSyncTarget(batch.id);
    final docToSync = document.copyWith(
      date: _preferences.dateFormat.formatString(document.date),
    );

    if (target != null && _isOnline && document.sheetRowIndex == null) {
      final insertRow = _resolveScanOrderInsertRow(batch, target, document);
      if (insertRow != null) {
        try {
          final insertedRow = await _sheetsService.insertDocumentRow(
            target: target,
            schema: _preferences.fieldSchema,
            document: docToSync,
            insertAtRowIndex: insertRow,
          );
          await _shiftSyncedRowIndices(
            spreadsheetId: target.spreadsheetId,
            sheetTabName: target.sheetTabName,
            fromRowIndex: insertedRow,
            delta: 1,
            excludeDocumentId: document.id,
          );
          final syncedDoc = docToSync.copyWith(
            synced: true,
            sheetRowIndex: insertedRow,
            syncedSpreadsheetId: target.spreadsheetId,
            syncedSheetTabName: target.sheetTabName,
          );
          await _pendingSyncQueue.removeEntry(document.id);
          return await _mergeSyncResult(syncedDoc, batchId: batch.id) ??
              syncedDoc;
        } catch (_) {
          // Fall back to standard pending sync queue on transient network error.
        }
      }
    }

    final syncedDoc = await _pendingSyncQueue.syncDocument(
      target: target,
      schema: _preferences.fieldSchema,
      batchId: batch.id,
      document: docToSync,
    );
    return await _mergeSyncResult(syncedDoc, batchId: batch.id) ?? syncedDoc;
  }

  Future<void> _deleteSyncedRowIfPresent(
    Batch batch,
    InvoiceDocument doc,
  ) async {
    final rowIndex = doc.sheetRowIndex;
    if (rowIndex == null || rowIndex < 2) return;
    final fallbackTarget = _resolveSyncTarget(batch.id);
    final spreadsheetId =
        doc.syncedSpreadsheetId ?? fallbackTarget?.spreadsheetId;
    final tabName = doc.syncedSheetTabName ?? fallbackTarget?.sheetTabName;
    if (spreadsheetId == null ||
        spreadsheetId.isEmpty ||
        tabName == null ||
        tabName.isEmpty) {
      return;
    }
    final target = SpreadsheetTarget(
      spreadsheetId: spreadsheetId,
      spreadsheetTitle: fallbackTarget?.spreadsheetTitle ?? '',
      sheetTabName: tabName,
    );
    try {
      if (_isOnline) {
        await _sheetsService.deleteDocumentRow(
          target: target,
          rowIndex: rowIndex,
        );
        await _shiftSyncedRowIndices(
          spreadsheetId: spreadsheetId,
          sheetTabName: tabName,
          fromRowIndex: rowIndex + 1,
          delta: -1,
          excludeDocumentId: doc.id,
        );
      }
    } catch (_) {
      // Best-effort remote deletion; local state is always updated cleanly.
    }
  }

  Future<void> setDocumentVerified(String documentId, bool verified) async {
    final batch = _activeBatch;
    if (batch == null) return;
    final idx = batch.documents.indexWhere((d) => d.id == documentId);
    if (idx < 0) return;
    final current = batch.documents[idx];
    if (current.verified == verified) return;

    if (!verified) {
      await _pendingSyncQueue.removeEntry(documentId);
      await _deleteSyncedRowIfPresent(batch, current);
      final latestBatch = _activeBatch;
      final latestDoc =
          latestBatch?.documents
              .where((d) => d.id == documentId)
              .firstOrNull ??
          current;
      final reverted = latestDoc.copyWith(
        verified: false,
        synced: false,
        clearSheetRowIndex: true,
        clearSyncedTarget: true,
      );
      await _upsertDocumentInActiveBatch(reverted);
      notifyListeners();
      return;
    }

    final updated = current.copyWith(verified: true);
    await _upsertDocumentInActiveBatch(updated);
    notifyListeners();

    final latestBatch = _activeBatch ?? batch;
    await _syncDocumentOrdered(latestBatch, updated);
    notifyListeners();
    _syncSharedBatchIfConnected();
  }

  Future<void> deleteDocument(String documentId) async {
    final batch = _activeBatch;
    if (batch == null) return;
    final targetDoc = batch.documents
        .where((d) => d.id == documentId)
        .firstOrNull;
    if (targetDoc == null) return;
    await _deleteSyncedRowIfPresent(batch, targetDoc);
    final latestBatch = _activeBatch ?? batch;
    final docs = latestBatch.documents
        .where((d) => d.id != documentId)
        .toList();
    _aiFixingIds.remove(documentId);
    _activeBatch = latestBatch.copyWith(documents: docs);
    await _batchStore.saveActiveBatch(_activeBatch);
    await _pendingSyncQueue.removeEntry(documentId);
    notifyListeners();
    _syncSharedBatchIfConnected();
  }

  /// Triggers non-blocking async AI correction for [documentId].
  /// Immediately marks [isAiFixing] as true so the user can navigate to
  /// other invoices while waiting; saves the corrected document on completion.
  Future<InvoiceDocument?> requestAsyncAiFix(
    String documentId, {
    required AiFixMode mode,
  }) async {
    final existing = _findDocumentById(documentId);
    if (existing == null || _aiFixingIds.contains(documentId)) return null;

    _aiFixingIds.add(documentId);
    notifyListeners();
    try {
      final fixed = await _aiFixer.fixInvoice(existing, mode: mode);
      var normalized = fixed.copyWith(recognitionSource: 'ai');
      if (_preferences.taxReverseEnabled) {
        normalized = _applyTaxReverseIfNeeded(existing, normalized);
      }
      if (_findDocumentById(documentId) == null) return null;
      return await saveInvoiceDocument(normalized);
    } finally {
      _aiFixingIds.remove(documentId);
      notifyListeners();
    }
  }

  InvoiceDocument _applyTaxReverseIfNeeded(
    InvoiceDocument previous,
    InvoiceDocument updated,
  ) {
    final digits = updated.total.replaceAll(RegExp(r'[^0-9]'), '');
    final totalAmount = int.tryParse(digits);
    if (totalAmount == null || totalAmount <= 0) return updated;

    final subEmpty = updated.subtotal.trim().isEmpty;
    final taxEmpty = updated.tax.trim().isEmpty;
    final totalChangedWithoutTaxUpdate =
        updated.total.trim() != previous.total.trim() &&
        updated.subtotal.trim() == previous.subtotal.trim() &&
        updated.tax.trim() == previous.tax.trim();

    if ((subEmpty && taxEmpty) || totalChangedWithoutTaxUpdate) {
      final preTax = (totalAmount / 1.05).round();
      final tax = totalAmount - preTax;
      return updated.copyWith(subtotal: '$preTax', tax: '$tax');
    }
    return updated;
  }

  /// Checks whether [invoiceNo] duplicates any existing document in
  /// [activeBatch], optionally excluding [excludeDocumentId] when editing an
  /// existing document.
  DuplicateCheckResult checkDuplicateInvoice(
    String invoiceNo, {
    String? excludeDocumentId,
  }) {
    final batch = _activeBatch;
    if (batch == null) {
      return DuplicateCheckResult(
        isDuplicate: false,
        normalizedInvoiceNo: DuplicateInvoiceDetector.normalizeInvoiceNo(
          invoiceNo,
        ),
      );
    }
    return _duplicateDetector.checkInBatch(
      batch,
      invoiceNo,
      excludeDocumentId: excludeDocumentId,
    );
  }

  Future<InvoiceDocument?> saveInvoiceDocument(
    InvoiceDocument document, {
    bool? syncToSheets,
  }) async {
    final batch = _activeBatch;
    if (batch == null) return null;

    final shouldSync =
        syncToSheets ?? (document.verified || document.sheetRowIndex != null);
    // Persist the user's edit first so later network write-backs only need to
    // merge sync metadata and can never overwrite newer edits.
    await _upsertDocumentInActiveBatch(document);
    if (!shouldSync) {
      notifyListeners();
      return document;
    }
    notifyListeners();
    final latestBatch = _activeBatch ?? batch;
    final syncedDoc = await _syncDocumentOrdered(latestBatch, document);
    notifyListeners();
    return syncedDoc;
  }

  /// Accepts an unverified [InvoiceDocument] pushed from a LAN-paired mobile
  /// client and places it into the Desktop pending review queue without
  /// prematurely writing to Google Sheets.
  Future<InvoiceDocument> receivePairedInvoice(InvoiceDocument document) async {
    if (_activeBatch == null) {
      await startBatch(defaultBatchName);
    }
    final pendingDoc = document.copyWith(verified: false, synced: false);
    await _upsertDocumentInActiveBatch(pendingDoc);
    notifyListeners();
    return pendingDoc;
  }

  Future<SyncRetryResult> retryPendingSync() async {
    if (!_historyLoaded &&
        _pendingSyncQueue.pendingEntries.any(
          (e) => e.batchId != _activeBatch?.id,
        )) {
      await ensureHistoryLoaded();
    }
    final result = await _pendingSyncQueue.retryAll(
      target: sheetTarget,
      schema: _preferences.fieldSchema,
      resolveDocument: (id) {
        final doc = _findDocumentById(id);
        if (doc == null) return null;
        return doc.copyWith(
          date: _preferences.dateFormat.formatString(doc.date),
        );
      },
      resolveTarget: _resolveSyncTarget,
      onDocumentSynced: (updated) async {
        await _mergeSyncResult(updated);
      },
    );
    notifyListeners();
    return result;
  }

  SpreadsheetTarget? _resolveSyncTarget(String batchId) {
    final active = _activeBatch;
    if (active != null && active.id == batchId) {
      return active.sheetTarget;
    }
    for (final b in _historyBatches) {
      if (b.id == batchId) return b.sheetTarget;
    }
    return null;
  }

  Future<void> setConnectivityOnline(bool online) async {
    final becameOnline = !_isOnline && online;
    _isOnline = online;
    notifyListeners();
    if (becameOnline && _pendingSyncQueue.pendingCount > 0) {
      await retryPendingSync();
    }
  }

  Future<void> _upsertDocumentInActiveBatch(InvoiceDocument doc) async {
    final batch = _activeBatch;
    if (batch == null) return;
    final list = List<InvoiceDocument>.of(batch.documents);
    final idx = list.indexWhere((d) => d.id == doc.id);
    if (idx >= 0) {
      final preservedOrder = doc.scanOrder ?? list[idx].scanOrder;
      list[idx] = preservedOrder != null && doc.scanOrder == null
          ? doc.copyWith(scanOrder: preservedOrder)
          : doc;
    } else {
      var toInsert = doc;
      if (toInsert.scanOrder == null) {
        final maxOrder = list.fold<int>(
          list.length,
          (maxVal, d) =>
              (d.scanOrder != null && d.scanOrder! > maxVal) ? d.scanOrder! : maxVal,
        );
        toInsert = toInsert.copyWith(scanOrder: maxOrder + 1);
      }
      list.insert(0, toInsert);
    }
    final nextBatch = batch.copyWith(documents: list);
    _activeBatch = nextBatch;
    if (_batchStore is FileLocalBatchStore) {
      final persisted = await _batchStore.persistActiveBatch(nextBatch);
      final current = _activeBatch;
      if (current != null && current.id == persisted.id) {
        final persistedById = <String, InvoiceDocument>{
          for (final d in persisted.documents) d.id: d,
        };
        _activeBatch = current.copyWith(
          documents: current.documents.map((d) {
            final p = persistedById[d.id];
            if (p == null || p.imagePath == null) return d;
            return d.copyWith(imagePath: p.imagePath, clearImageBytes: true);
          }).toList(),
        );
      }
    } else {
      await _batchStore.saveActiveBatch(nextBatch);
    }
  }

  InvoiceDocument? _findDocumentById(String id) {
    final active = _activeBatch;
    if (active != null) {
      for (final d in active.documents) {
        if (d.id == id) return d;
      }
    }
    for (final b in _historyBatches) {
      for (final d in b.documents) {
        if (d.id == id) return d;
      }
    }
    return null;
  }

  /// Merges only the sync metadata of [result] into the document with the same
  /// id that still exists in its original batch. Deleted documents are never
  /// resurrected and newer edits are never overwritten.
  Future<InvoiceDocument?> _mergeSyncResult(
    InvoiceDocument result, {
    String? batchId,
  }) async {
    InvoiceDocument mergeInto(InvoiceDocument d) => d.copyWith(
      synced: result.synced,
      sheetRowIndex: result.sheetRowIndex,
      syncedSpreadsheetId: result.syncedSpreadsheetId,
      syncedSheetTabName: result.syncedSheetTabName,
    );

    final active = _activeBatch;
    if (active != null && (batchId == null || active.id == batchId)) {
      final idx = active.documents.indexWhere((d) => d.id == result.id);
      if (idx >= 0) {
        final docs = List<InvoiceDocument>.of(active.documents);
        docs[idx] = mergeInto(docs[idx]);
        _activeBatch = active.copyWith(documents: docs);
        await _batchStore.saveActiveBatch(_activeBatch);
        return docs[idx];
      }
    }
    for (final b in _historyBatches) {
      if (batchId != null && b.id != batchId) continue;
      final idx = b.documents.indexWhere((d) => d.id == result.id);
      if (idx >= 0) {
        final docs = List<InvoiceDocument>.of(b.documents);
        docs[idx] = mergeInto(docs[idx]);
        await _batchStore.saveHistoryBatch(b.copyWith(documents: docs));
        _historyBatches = await _batchStore.loadHistoryBatches();
        return docs[idx];
      }
    }
    return null;
  }
}
