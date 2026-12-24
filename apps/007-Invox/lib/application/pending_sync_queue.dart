import 'dart:async';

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
  Future<void>? _lock;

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

  Future<T> _locked<T>(Future<T> Function() action) async {
    while (_lock != null) {
      await _lock;
    }
    final completer = Completer<void>();
    _lock = completer.future;
    try {
      return await action();
    } finally {
      _lock = null;
      completer.complete();
    }
  }

  /// Removes any queued entry for [documentId] (e.g. when the document was deleted).
  Future<void> removeEntry(String documentId) =>
      _locked(() => _removeByDocumentId(documentId));

  /// A document may be updated in place only if it was previously written to
  /// exactly this spreadsheet + tab; otherwise it must be appended.
  bool _canUpdateIn(InvoiceDocument doc, SpreadsheetTarget target) =>
      doc.sheetRowIndex != null &&
      doc.syncedSpreadsheetId == target.spreadsheetId &&
      doc.syncedSheetTabName == target.sheetTabName;

  /// Attempts to write or update [document] in Google Sheets.
  /// On missing target or any network/HTTP error, enqueues idempotently and
  /// returns the document marked with `synced = false`.
  Future<InvoiceDocument> syncDocument({
    required SpreadsheetTarget? target,
    required FieldSchema schema,
    required String batchId,
    required InvoiceDocument document,
  }) => _locked(() async {
    final operation = target != null && _canUpdateIn(document, target)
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
      final written = await _writeDocumentRow(
        target: target,
        schema: schema,
        document: document,
      );
      await _removeByDocumentId(document.id);
      return written;
    } catch (error) {
      await _enqueueIdempotent(
        documentId: document.id,
        batchId: batchId,
        operation: operation,
        error: error.toString(),
      );
      return document.copyWith(synced: false);
    }
  });

  /// Idempotently retries all queued entries in FIFO order, persisting after
  /// every entry. The target is resolved per entry via [resolveTarget] (by
  /// batchId), falling back to [target].
  Future<SyncRetryResult> retryAll({
    required SpreadsheetTarget? target,
    required FieldSchema schema,
    required InvoiceDocument? Function(String documentId) resolveDocument,
    required Future<void> Function(InvoiceDocument updated) onDocumentSynced,
    SpreadsheetTarget? Function(String batchId)? resolveTarget,
  }) async {
    if (_isRetrying || _entries.isEmpty) {
      return SyncRetryResult(
        succeededCount: 0,
        failedCount: 0,
        remainingCount: _entries.length,
      );
    }
    if (target == null && resolveTarget == null) {
      return SyncRetryResult(
        succeededCount: 0,
        failedCount: 0,
        remainingCount: _entries.length,
      );
    }

    _isRetrying = true;
    try {
      return await _locked(() async {
        var succeeded = 0;
        var failed = 0;
        final snapshot = List<PendingSyncEntry>.of(_entries);
        for (final entry in snapshot) {
          if (!_entries.any((e) => e.documentId == entry.documentId)) continue;
          final doc = resolveDocument(entry.documentId);
          if (doc == null) {
            await _removeByDocumentId(entry.documentId);
            continue;
          }
          final entryTarget = resolveTarget != null
              ? resolveTarget(entry.batchId)
              : target;
          if (entryTarget == null) continue;
          try {
            final written = await _writeDocumentRow(
              target: entryTarget,
              schema: schema,
              document: doc,
            );
            await onDocumentSynced(written);
            await _removeByDocumentId(entry.documentId);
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
              await _store.savePendingEntries(_entries);
            }
            failed++;
          }
        }
        return SyncRetryResult(
          succeededCount: succeeded,
          failedCount: failed,
          remainingCount: _entries.length,
        );
      });
    } finally {
      _isRetrying = false;
    }
  }

  /// Writes the row (update in place only for the same spreadsheet + tab,
  /// otherwise append) and returns the document stamped with the sync target.
  Future<InvoiceDocument> _writeDocumentRow({
    required SpreadsheetTarget target,
    required FieldSchema schema,
    required InvoiceDocument document,
  }) async {
    final int rowIndex;
    if (_canUpdateIn(document, target)) {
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
    return document.copyWith(
      synced: true,
      sheetRowIndex: rowIndex,
      syncedSpreadsheetId: target.spreadsheetId,
      syncedSheetTabName: target.sheetTabName,
    );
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
