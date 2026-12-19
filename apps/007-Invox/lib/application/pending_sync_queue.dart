import '../domain/field_schema.dart';
import '../domain/models.dart';
import '../domain/ports.dart';
import '../services/google_sheets_client.dart';

enum PendingSyncOperation { append, update }

class PendingSyncEntry {
  const PendingSyncEntry({
    required this.documentId,
    required this.batchId,
    required this.operation,
    required this.enqueuedAt,
    this.attempts = 0,
    this.lastError,
  });

  final String documentId;
  final String batchId;
  final PendingSyncOperation operation;
  final DateTime enqueuedAt;
  final int attempts;
  final String? lastError;

  PendingSyncEntry copyWith({
    PendingSyncOperation? operation,
    int? attempts,
    String? lastError,
  }) {
    return PendingSyncEntry(
      documentId: documentId,
      batchId: batchId,
      operation: operation ?? this.operation,
      enqueuedAt: enqueuedAt,
      attempts: attempts ?? this.attempts,
      lastError: lastError ?? this.lastError,
    );
  }
}

class SyncRetryResult {
  const SyncRetryResult({
    required this.succeededCount,
    required this.failedCount,
    required this.remainingCount,
  });

  final int succeededCount;
  final int failedCount;
  final int remainingCount;
}

/// External persistence boundary for [PendingSyncQueue].
abstract interface class LocalPendingSyncStore {
  Future<List<PendingSyncEntry>> loadPendingEntries();
  Future<void> savePendingEntries(List<PendingSyncEntry> entries);
}

class InMemoryPendingSyncStore implements LocalPendingSyncStore {
  List<PendingSyncEntry> _entries = const [];

  @override
  Future<List<PendingSyncEntry>> loadPendingEntries() async =>
      List<PendingSyncEntry>.of(_entries);

  @override
  Future<void> savePendingEntries(List<PendingSyncEntry> entries) async {
    _entries = List<PendingSyncEntry>.unmodifiable(entries);
  }
}

/// Local idempotent Pending Sync Queue for confirmed [InvoiceDocument]s whose
/// Google Sheets write failed or occurred offline.
class PendingSyncQueue {
  PendingSyncQueue({
    required this._sheetsService,
    required this._store,
    this._clock = const SystemClock(),
  });

  final GoogleSheetsService _sheetsService;
  final LocalPendingSyncStore _store;
  final Clock _clock;

  final List<PendingSyncEntry> _entries = [];
  bool _isRetrying = false;

  List<PendingSyncEntry> get pendingEntries =>
      List<PendingSyncEntry>.unmodifiable(_entries);
  int get pendingCount => _entries.length;
  bool get isRetrying => _isRetrying;

  Future<void> initialize() async {
    final loaded = await _store.loadPendingEntries();
    _entries
      ..clear()
      ..addAll(loaded);
  }

  /// Attempts to write or update [document] in Google Sheets.
  /// On missing target or any network/HTTP error, enqueues idempotently and
  /// returns the document marked with `synced = false`.
  Future<InvoiceDocument> syncDocument({
    required SpreadsheetTarget? target,
    required FieldSchema schema,
    required String batchId,
    required InvoiceDocument document,
  }) async {
    final operation = document.sheetRowIndex != null
        ? PendingSyncOperation.update
        : PendingSyncOperation.append;

    if (target == null) {
      await _enqueueIdempotent(
        documentId: document.id,
        batchId: batchId,
        operation: operation,
        error: '尚未連結 Google Sheets 試算表',
      );
      return document.copyWith(synced: false);
    }

    try {
      final int rowIndex;
      if (document.sheetRowIndex != null) {
        rowIndex = await _sheetsService.updateDocumentRow(
          target: target,
          schema: schema,
          document: document,
          rowIndex: document.sheetRowIndex!,
        );
      } else {
        rowIndex = await _sheetsService.appendDocumentRow(
          target: target,
          schema: schema,
          document: document,
        );
      }

      await _removeByDocumentId(document.id);
      return document.copyWith(synced: true, sheetRowIndex: rowIndex);
    } catch (error) {
      await _enqueueIdempotent(
        documentId: document.id,
        batchId: batchId,
        operation: operation,
        error: error.toString(),
      );
      return document.copyWith(synced: false);
    }
  }

  /// Idempotently retries all queued entries in FIFO order.
  Future<SyncRetryResult> retryAll({
    required SpreadsheetTarget? target,
    required FieldSchema schema,
    required InvoiceDocument? Function(String documentId) resolveDocument,
    required Future<void> Function(InvoiceDocument updated) onDocumentSynced,
  }) async {
    if (_isRetrying || target == null || _entries.isEmpty) {
      return SyncRetryResult(
        succeededCount: 0,
        failedCount: 0,
        remainingCount: _entries.length,
      );
    }

    _isRetrying = true;
    var succeeded = 0;
    var failed = 0;
    try {
      final snapshot = List<PendingSyncEntry>.of(_entries);
      for (final entry in snapshot) {
        final doc = resolveDocument(entry.documentId);
        if (doc == null) {
          _entries.removeWhere((e) => e.documentId == entry.documentId);
          continue;
        }
        try {
          final int rowIndex;
          if (doc.sheetRowIndex != null) {
            rowIndex = await _sheetsService.updateDocumentRow(
              target: target,
              schema: schema,
              document: doc,
              rowIndex: doc.sheetRowIndex!,
            );
          } else {
            rowIndex = await _sheetsService.appendDocumentRow(
              target: target,
              schema: schema,
              document: doc,
            );
          }
          await onDocumentSynced(
            doc.copyWith(synced: true, sheetRowIndex: rowIndex),
          );
          _entries.removeWhere((e) => e.documentId == entry.documentId);
          succeeded++;
        } catch (error) {
          final idx = _entries.indexWhere(
            (e) => e.documentId == entry.documentId,
          );
          if (idx >= 0) {
            _entries[idx] = _entries[idx].copyWith(
              attempts: _entries[idx].attempts + 1,
              lastError: error.toString(),
            );
          }
          failed++;
        }
      }
      await _store.savePendingEntries(_entries);
      return SyncRetryResult(
        succeededCount: succeeded,
        failedCount: failed,
        remainingCount: _entries.length,
      );
    } finally {
      _isRetrying = false;
    }
  }

  Future<void> _enqueueIdempotent({
    required String documentId,
    required String batchId,
    required PendingSyncOperation operation,
    required String error,
  }) async {
    final existingIdx = _entries.indexWhere((e) => e.documentId == documentId);
    if (existingIdx >= 0) {
      final existing = _entries[existingIdx];
      _entries[existingIdx] = existing.copyWith(
        operation: existing.operation == PendingSyncOperation.append
            ? PendingSyncOperation.append
            : operation,
        attempts: existing.attempts + 1,
        lastError: error,
      );
    } else {
      _entries.add(
        PendingSyncEntry(
          documentId: documentId,
          batchId: batchId,
          operation: operation,
          enqueuedAt: _clock.now(),
          attempts: 1,
          lastError: error,
        ),
      );
    }
    await _store.savePendingEntries(_entries);
  }

  Future<void> _removeByDocumentId(String documentId) async {
    final before = _entries.length;
    _entries.removeWhere((e) => e.documentId == documentId);
    if (_entries.length != before) {
      await _store.savePendingEntries(_entries);
    }
  }
}
