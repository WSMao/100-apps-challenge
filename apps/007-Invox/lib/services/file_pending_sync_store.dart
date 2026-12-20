import 'dart:convert';
import 'dart:io';

import '../application/pending_sync_queue.dart';

/// File-backed [LocalPendingSyncStore] persisting offline pending sync entries
/// across app restarts.
class FileLocalPendingSyncStore implements LocalPendingSyncStore {
  FileLocalPendingSyncStore({required this.rootDirectory});

  final Directory rootDirectory;

  File get _queueFile => File('${rootDirectory.path}/pending_sync_queue.json');

  @override
  Future<List<PendingSyncEntry>> loadPendingEntries() async {
    final file = _queueFile;
    if (!await file.exists()) return const [];
    try {
      final raw = jsonDecode(await file.readAsString());
      if (raw is! List<Object?>) return const [];
      return [
        for (final item in raw.whereType<Map<Object?, Object?>>())
          PendingSyncEntry(
            documentId: (item['documentId'] as String?) ?? '',
            batchId: (item['batchId'] as String?) ?? '',
            operation: (item['operation'] as String?) == 'update'
                ? PendingSyncOperation.update
                : PendingSyncOperation.append,
            enqueuedAt:
                DateTime.tryParse((item['enqueuedAt'] as String?) ?? '') ??
                DateTime.fromMillisecondsSinceEpoch(0),
            attempts: (item['attempts'] as int?) ?? 0,
            lastError: item['lastError'] as String?,
          ),
      ].where((e) => e.documentId.isNotEmpty).toList();
    } catch (_) {
      return const [];
    }
  }

  @override
  Future<void> savePendingEntries(List<PendingSyncEntry> entries) async {
    await rootDirectory.create(recursive: true);
    final payload = [
      for (final e in entries)
        {
          'documentId': e.documentId,
          'batchId': e.batchId,
          'operation': e.operation == PendingSyncOperation.update
              ? 'update'
              : 'append',
          'enqueuedAt': e.enqueuedAt.toIso8601String(),
          'attempts': e.attempts,
          if (e.lastError != null) 'lastError': e.lastError,
        },
    ];
    await _queueFile.writeAsString(jsonEncode(payload));
  }
}
