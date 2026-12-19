import 'package:flutter/foundation.dart';

import '../domain/field_schema.dart';
import '../domain/models.dart';
import '../domain/ports.dart';
import '../domain/recognition/recognition.dart';
import '../services/google_sheets_client.dart';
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
    this._clock = const SystemClock(),
  }) : _settingsStore = settingsStore ?? InMemorySettingsStore(),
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
  }

  final GoogleAuthClient _authClient;
  final LocalBatchStore _batchStore;
  final LocalSettingsStore _settingsStore;
  final GoogleSheetsService _sheetsService;
  late final PendingSyncQueue _pendingSyncQueue;
  final ExternalUrlLauncher _urlLauncher;
  final PdfMergerService _pdfMergerService;
  final ShareService _shareService;
  final Clock _clock;
  final DuplicateInvoiceDetector _duplicateDetector =
      const DuplicateInvoiceDetector();

  GoogleUser? _currentUser;
  MobileTab _activeTab = MobileTab.work;
  Batch? _activeBatch;
  List<Batch> _historyBatches = const [];
  AppPreferences _preferences = AppPreferences();
  bool _isSigningIn = false;
  bool _isOnline = true;
  int _documentSeq = 0;

  GoogleUser? get currentUser => _currentUser;
  bool get isSignedIn => _currentUser != null;
  bool get isSigningIn => _isSigningIn;
  MobileTab get activeTab => _activeTab;
  Batch? get activeBatch => _activeBatch;
  List<Batch> get historyBatches => _historyBatches;

  AppPreferences get preferences => _preferences;
  FieldSchema get fieldSchema => _preferences.fieldSchema;
  bool get taxReverseEnabled => _preferences.taxReverseEnabled;
  bool get pdfHeaderEnabled => _preferences.pdfHeaderEnabled;
  SpreadsheetTarget? get sheetTarget => _preferences.sheetTarget;
  int get pendingSyncCount => _pendingSyncQueue.pendingCount;
  bool get isSyncing => _pendingSyncQueue.isRetrying;
  bool get isOnline => _isOnline;

  String get defaultBatchName {
    final d = _clock.now();
    final y = d.year.toString().padLeft(4, '0');
    final m = d.month.toString().padLeft(2, '0');
    final day = d.day.toString().padLeft(2, '0');
    return '$y-$m-$day';
  }

  Future<void> initialize() async {
    _currentUser = await _authClient.currentUser();
    _activeBatch = await _batchStore.loadActiveBatch();
    _historyBatches = await _batchStore.loadHistoryBatches();
    _preferences = await _settingsStore.loadPreferences();
    await _pendingSyncQueue.initialize();
    notifyListeners();
  }

  Future<void> signInWithGoogle() async {
    if (_isSigningIn) return;
    _isSigningIn = true;
    notifyListeners();
    try {
      _currentUser = await _authClient.signIn();
      _activeTab = MobileTab.work;
    } finally {
      _isSigningIn = false;
      notifyListeners();
    }
  }

  Future<void> signOut() async {
    await _authClient.signOut();
    _currentUser = null;
    _activeBatch = null;
    _activeTab = MobileTab.work;
    notifyListeners();
  }

  void selectTab(MobileTab tab) {
    if (_activeTab == tab) return;
    _activeTab = tab;
    notifyListeners();
  }

  void setPdfHeaderEnabled(bool enabled) {
    togglePdfHeader(enabled);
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
  }

  Future<void> renameActiveBatch(String rawName) async {
    final batch = _activeBatch;
    final trimmed = rawName.trim();
    if (batch == null || trimmed.isEmpty || trimmed == batch.name) return;
    final updated = batch.copyWith(name: trimmed);
    _activeBatch = updated;
    await _batchStore.saveActiveBatch(updated);
    notifyListeners();
  }

  Future<void> endActiveBatch() async {
    final batch = _activeBatch;
    if (batch == null) return;
    await _batchStore.saveHistoryBatch(batch.copyWith(isArchived: true));
    _historyBatches = await _batchStore.loadHistoryBatches();
    _activeBatch = null;
    await _batchStore.saveActiveBatch(null);
    notifyListeners();
  }

  Future<void> reopenHistoryBatch(String batchId) async {
    final idx = _historyBatches.indexWhere((b) => b.id == batchId);
    if (idx < 0) return;
    final target = _historyBatches[idx];

    final current = _activeBatch;
    if (current != null && current.id != target.id) {
      await _batchStore.saveHistoryBatch(current);
      _historyBatches = await _batchStore.loadHistoryBatches();
    }

    final reopened = target.copyWith(isArchived: false);
    _activeBatch = reopened;
    await _batchStore.saveActiveBatch(reopened);
    _activeTab = MobileTab.work;
    notifyListeners();
  }

  Future<Uint8List> exportBatchPdf(
    Batch batch, {
    required ShareDestination destination,
  }) async {
    final bytes = await _pdfMergerService.generateBatchPdf(
      batch: batch,
      includeHeaderSummary: _preferences.pdfHeaderEnabled,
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

  Future<void> toggleFieldEnabled(String key, bool enabled) async {
    _preferences = _preferences.copyWith(
      fieldSchema: _preferences.fieldSchema.toggleField(key, enabled),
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

  Future<List<SpreadsheetTarget>> listAccessibleSpreadsheets() {
    return _sheetsService.listAccessibleSpreadsheets();
  }

  Future<List<String>> listSheetTabs(String spreadsheetId) {
    return _sheetsService.listSheetTabs(spreadsheetId);
  }

  Future<void> selectSpreadsheetTarget(SpreadsheetTarget target) async {
    _preferences = _preferences.copyWith(sheetTarget: target);
    await _settingsStore.savePreferences(_preferences);
    notifyListeners();
  }

  Future<bool> openTargetSpreadsheet() async {
    final target = _preferences.sheetTarget;
    if (target == null) return false;
    return _urlLauncher.launchExternalUrl(Uri.parse(target.spreadsheetUrl));
  }

  /// Converts a [RecognizedInvoice] and optional perspective-corrected JPEG
  /// bytes into a new [InvoiceDocument], populating default values for any
  /// enabled custom fields in [fieldSchema].
  InvoiceDocument createDocumentFromRecognition(
    RecognizedInvoice recognized, {
    Uint8List? flattenedJpeg,
    String? imagePath,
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

    return InvoiceDocument(
      id: 'inv-${now.microsecondsSinceEpoch}-$_documentSeq',
      invoiceNo: recognized.invoiceNo ?? '',
      date: recognized.date ?? '',
      sellerName: recognized.sellerName ?? '',
      sellerTaxId: recognized.sellerTaxId ?? '',
      buyerTaxId: recognized.buyerTaxId ?? '',
      subtotal: recognized.preTaxAmount?.toString() ?? '',
      tax: recognized.taxAmount?.toString() ?? '',
      total: recognized.totalAmount?.toString() ?? '',
      invoiceType: recognized.invoiceType ?? '',
      itemSummary: recognized.itemsSummary ?? '',
      customFields: customDefaults,
      imagePath: imagePath,
      imageBytes: flattenedJpeg,
    );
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

  Future<InvoiceDocument?> saveInvoiceDocument(InvoiceDocument document) async {
    final batch = _activeBatch;
    if (batch == null) return null;

    final syncedDoc = await _pendingSyncQueue.syncDocument(
      target: _preferences.sheetTarget,
      schema: _preferences.fieldSchema,
      batchId: batch.id,
      document: document,
    );

    await _upsertDocumentInActiveBatch(syncedDoc);
    notifyListeners();
    return syncedDoc;
  }

  Future<SyncRetryResult> retryPendingSync() async {
    final result = await _pendingSyncQueue.retryAll(
      target: _preferences.sheetTarget,
      schema: _preferences.fieldSchema,
      resolveDocument: _findDocumentById,
      onDocumentSynced: _replaceDocumentAcrossBatches,
    );
    notifyListeners();
    return result;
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
      list[idx] = doc;
    } else {
      list.insert(0, doc);
    }
    _activeBatch = batch.copyWith(documents: list);
    await _batchStore.saveActiveBatch(_activeBatch);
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

  Future<void> _replaceDocumentAcrossBatches(InvoiceDocument updated) async {
    final active = _activeBatch;
    if (active != null) {
      final idx = active.documents.indexWhere((d) => d.id == updated.id);
      if (idx >= 0) {
        final docs = List<InvoiceDocument>.of(active.documents);
        docs[idx] = updated;
        _activeBatch = active.copyWith(documents: docs);
        await _batchStore.saveActiveBatch(_activeBatch);
        return;
      }
    }
    for (var i = 0; i < _historyBatches.length; i++) {
      final b = _historyBatches[i];
      final idx = b.documents.indexWhere((d) => d.id == updated.id);
      if (idx >= 0) {
        final docs = List<InvoiceDocument>.of(b.documents);
        docs[idx] = updated;
        final updatedBatch = b.copyWith(documents: docs);
        await _batchStore.saveHistoryBatch(updatedBatch);
        _historyBatches = await _batchStore.loadHistoryBatches();
        return;
      }
    }
  }
}
