import 'package:flutter/foundation.dart';

import '../domain/field_schema.dart';
import '../domain/models.dart';
import '../domain/ports.dart';
import '../domain/recognition/recognition.dart';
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
  }) : _settingsStore = settingsStore ?? InMemorySettingsStore(),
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
  final ExternalUrlLauncher _urlLauncher;
  final PdfMergerService _pdfMergerService;
  final ShareService _shareService;
  final AiInvoiceFixer _aiFixer;
  final Clock _clock;
  final DuplicateInvoiceDetector _duplicateDetector =
      const DuplicateInvoiceDetector();

  GoogleUser? _currentUser;
  MobileTab _activeTab = MobileTab.work;
  Batch? _activeBatch;
  List<Batch> _historyBatches = const [];
  AppPreferences _preferences = AppPreferences();
  bool _isSigningIn = false;
  String? _signInError;
  bool _isOnline = true;
  int _documentSeq = 0;
  final Set<String> _aiFixingIds = <String>{};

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
  SpreadsheetTarget? get sheetTarget => _preferences.sheetTarget;
  int get pendingSyncCount => _pendingSyncQueue.pendingCount;
  bool get isSyncing => _pendingSyncQueue.isRetrying;
  bool get isOnline => _isOnline;
  bool isAiFixing(String documentId) => _aiFixingIds.contains(documentId);
  bool get isPairedWithDesktop => _lanPairingClient.isConnected;
  LanPairingInfo? get pairedDesktopInfo => _lanPairingClient.connectedInfo;
  List<InvoiceDocument> get sentToDesktopDocuments =>
      _lanPairingClient.sentDocuments;

  Future<void> pairWithDesktop(LanPairingInfo info) async {
    await _lanPairingClient.connect(info);
    notifyListeners();
  }

  Future<void> disconnectDesktop() async {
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

  Future<void> startBatch(String rawName) async {
    final trimmed = rawName.trim();
    final name = trimmed.isEmpty ? defaultBatchName : trimmed;
    final now = _clock.now();
    final batch = Batch(
      id: 'batch-${now.microsecondsSinceEpoch}',
      name: name,
      createdAt: now,
      sheetTarget: _preferences.sheetTarget,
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
    final archived = batch.copyWith(
      isArchived: true,
      sheetTarget: batch.sheetTarget ?? _preferences.sheetTarget,
    );
    await _batchStore.saveHistoryBatch(archived);
    _historyBatches = await _batchStore.loadHistoryBatches();
    _activeBatch = null;
    await _batchStore.saveActiveBatch(null);
    notifyListeners();
  }

  Future<void> reopenHistoryBatch(
    String batchId, {
    bool saveCurrent = true,
  }) async {
    final idx = _historyBatches.indexWhere((b) => b.id == batchId);
    if (idx < 0) return;
    final target = _historyBatches[idx];

    final current = _activeBatch;
    if (current != null && current.id != target.id) {
      if (saveCurrent) {
        await _batchStore.saveHistoryBatch(current);
        _historyBatches = await _batchStore.loadHistoryBatches();
      } else {
        await _batchStore.clearBatchImages(current.id);
      }
    }

    final reopened = target.copyWith(isArchived: false);
    _activeBatch = reopened;
    await _batchStore.saveActiveBatch(reopened);
    _activeTab = MobileTab.work;
    notifyListeners();
  }

  Future<void> deleteHistoryBatch(String batchId) async {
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
    final active = _activeBatch;
    if (active != null) {
      final updatedActive = active.copyWith(sheetTarget: target);
      _activeBatch = updatedActive;
      await _batchStore.saveActiveBatch(updatedActive);
    }
    notifyListeners();
  }

  Future<bool> openTargetSpreadsheet() async {
    final target = _preferences.sheetTarget;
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

  Future<void> setDocumentVerified(String documentId, bool verified) async {
    final batch = _activeBatch;
    if (batch == null) return;
    final idx = batch.documents.indexWhere((d) => d.id == documentId);
    if (idx < 0) return;
    final current = batch.documents[idx];
    if (current.verified == verified) return;

    var updated = current.copyWith(verified: verified);
    await _upsertDocumentInActiveBatch(updated);
    notifyListeners();

    if (verified) {
      final syncedDoc = await _pendingSyncQueue.syncDocument(
        target: _preferences.sheetTarget,
        schema: _preferences.fieldSchema,
        batchId: batch.id,
        document: updated,
      );
      await _upsertDocumentInActiveBatch(syncedDoc);
      notifyListeners();
    }
  }

  Future<void> deleteDocument(String documentId) async {
    final batch = _activeBatch;
    if (batch == null) return;
    final docs = batch.documents.where((d) => d.id != documentId).toList();
    if (docs.length == batch.documents.length) return;
    _aiFixingIds.remove(documentId);
    _activeBatch = batch.copyWith(documents: docs);
    await _batchStore.saveActiveBatch(_activeBatch);
    notifyListeners();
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
      final normalized = fixed.copyWith(recognitionSource: 'ai');
      if (_findDocumentById(documentId) == null) return null;
      return await saveInvoiceDocument(normalized);
    } finally {
      _aiFixingIds.remove(documentId);
      notifyListeners();
    }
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
    final savedDoc = shouldSync
        ? await _pendingSyncQueue.syncDocument(
            target: _preferences.sheetTarget,
            schema: _preferences.fieldSchema,
            batchId: batch.id,
            document: document,
          )
        : document;

    await _upsertDocumentInActiveBatch(savedDoc);
    notifyListeners();
    return savedDoc;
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
