import 'dart:async';
import 'dart:convert';
import 'dart:io';

import '../domain/models.dart';
import '../domain/ports.dart';

/// File-backed [LocalBatchStore] that persists active and historical [Batch]
/// JSON metadata alongside compressed invoice image files on local disk.
///
/// All mutating operations are serialized through a single async queue, JSON
/// files are written atomically (`.tmp` + rename) and corrupt JSON is backed up
/// (`*.corrupt-<ts>`) and degraded to an empty state instead of crashing.
class FileLocalBatchStore implements LocalBatchStore {
  FileLocalBatchStore({required Directory rootDirectory})
    : _rootDir = rootDirectory;

  final Directory _rootDir;
  Future<void>? _queue;

  File get _activeFile => File('${_rootDir.path}/active_batch.json');
  File get _historyFile => File('${_rootDir.path}/history_batches.json');
  Directory _batchImagesDir(String batchId) =>
      Directory('${_rootDir.path}/images/$batchId');

  Future<T> _enqueue<T>(Future<T> Function() action) {
    final prev = _queue;
    final completer = Completer<T>();
    Future<void> run() async {
      try {
        completer.complete(await action());
      } catch (e, st) {
        completer.completeError(e, st);
      }
    }

    late final Future<void> tail;
    tail = (prev == null ? run() : prev.whenComplete(run)).whenComplete(() {
      if (identical(_queue, tail)) _queue = null;
    });
    _queue = tail;
    return completer.future;
  }

  @override
  Future<Batch?> loadActiveBatch() => _enqueue(_loadActive);

  @override
  Future<void> saveActiveBatch(Batch? batch) => _enqueue(() async {
    await _rootDir.create(recursive: true);
    final previous = await _loadActive();
    if (batch == null) {
      if (await _activeFile.exists()) await _activeFile.delete();
      if (previous != null) {
        await _deleteOrphanImages(previous.id, await _keepIds(previous.id));
      }
      return;
    }
    await _saveActiveInner(batch);
  });

  /// Saves [batch] as the active batch and returns the persisted copy with
  /// resolved on-disk `imagePath`s and cleared in-memory `imageBytes`.
  Future<Batch> persistActiveBatch(Batch batch) => _enqueue(() async {
    await _rootDir.create(recursive: true);
    final persisted = await _saveActiveInner(batch);
    return _resolveStoredImagePaths(persisted);
  });

  Future<Batch> _saveActiveInner(Batch batch) async {
    final persisted = await _persistDocumentImages(batch);
    await _writeAtomic(
      _activeFile,
      jsonEncode(_relativized(persisted).toJson()),
    );
    await _deleteOrphanImages(batch.id, await _keepIds(batch.id));
    return persisted;
  }

  @override
  Future<List<Batch>> loadHistoryBatches() => _enqueue(_loadHistory);

  @override
  Future<void> saveHistoryBatch(Batch batch) => _enqueue(() async {
    await _rootDir.create(recursive: true);
    final persisted = await _persistDocumentImages(batch);
    final history = List<Batch>.from(await _loadHistory());
    final idx = history.indexWhere((b) => b.id == persisted.id);
    if (idx >= 0) {
      history[idx] = persisted;
    } else {
      history.insert(0, persisted);
    }
    await _writeHistory(history);
    await _deleteOrphanImages(batch.id, await _keepIds(batch.id));
  });

  @override
  Future<void> deleteHistoryBatch(String batchId) => _enqueue(() async {
    final history = List<Batch>.from(await _loadHistory());
    history.removeWhere((b) => b.id == batchId);
    await _rootDir.create(recursive: true);
    await _writeHistory(history);
    // Keep images when the same batch is still the active batch.
    final active = await _loadActive();
    if (active != null && active.id == batchId) {
      await _deleteOrphanImages(batchId, await _keepIds(batchId));
      return;
    }
    final imagesDir = _batchImagesDir(batchId);
    if (await imagesDir.exists()) {
      await imagesDir.delete(recursive: true);
    }
  });

  @override
  Future<void> clearBatchImages(String batchId) => _enqueue(() async {
    final imagesDir = _batchImagesDir(batchId);
    if (await imagesDir.exists()) {
      await imagesDir.delete(recursive: true);
    }

    final active = await _loadActive();
    if (active != null && active.id == batchId) {
      final clearedActive = active.copyWith(
        documents: active.documents
            .map((d) => d.copyWith(clearImage: true))
            .toList(),
      );
      await _writeAtomic(
        _activeFile,
        jsonEncode(_relativized(clearedActive).toJson()),
      );
    }

    final history = List<Batch>.from(await _loadHistory());
    final idx = history.indexWhere((b) => b.id == batchId);
    if (idx >= 0) {
      final b = history[idx];
      history[idx] = b.copyWith(
        documents: b.documents
            .map((d) => d.copyWith(clearImage: true))
            .toList(),
      );
      await _writeHistory(history);
    }
  });

  // ---- internals (must only be called from inside the queue) ----

  Future<Batch?> _loadActive() async {
    final decoded = await _readJson(_activeFile);
    if (decoded is! Map<Object?, Object?>) return null;
    try {
      return _resolveStoredImagePaths(
        Batch.fromJson(decoded.cast<String, Object?>()),
      );
    } catch (_) {
      await _backupCorrupt(_activeFile);
      return null;
    }
  }

  Future<List<Batch>> _loadHistory() async {
    final decoded = await _readJson(_historyFile);
    if (decoded is! List<Object?>) return const [];
    try {
      return decoded
          .whereType<Map<Object?, Object?>>()
          .map(
            (m) => _resolveStoredImagePaths(
              Batch.fromJson(m.cast<String, Object?>()),
            ),
          )
          .toList();
    } catch (_) {
      await _backupCorrupt(_historyFile);
      return const [];
    }
  }

  Future<void> _writeHistory(List<Batch> history) => _writeAtomic(
    _historyFile,
    jsonEncode(history.map((b) => _relativized(b).toJson()).toList()),
  );

  Future<Object?> _readJson(File file) async {
    if (!await file.exists()) return null;
    final raw = await file.readAsString();
    if (raw.trim().isEmpty) return null;
    try {
      return jsonDecode(raw);
    } on FormatException {
      await _backupCorrupt(file);
      return null;
    }
  }

  Future<void> _backupCorrupt(File file) async {
    try {
      final ts = DateTime.now().millisecondsSinceEpoch;
      await file.rename('${file.path}.corrupt-$ts');
    } catch (_) {
      // Best effort only.
    }
  }

  Future<void> _writeAtomic(File target, String content) async {
    final tmp = File('${target.path}.tmp');
    await tmp.writeAsString(content, flush: true);
    await tmp.rename(target.path);
  }

  Future<Batch> _persistDocumentImages(Batch batch) async {
    if (batch.documents.isEmpty) return batch;
    final updatedDocs = <InvoiceDocument>[];
    for (final doc in batch.documents) {
      final bytes = doc.imageBytes;
      if (bytes != null && bytes.isNotEmpty) {
        final relPath = 'images/${batch.id}/${doc.id}.jpg';
        final imageFile = File('${_rootDir.path}/$relPath');
        await imageFile.parent.create(recursive: true);
        if (!(await imageFile.exists() &&
            await imageFile.length() == bytes.length)) {
          await imageFile.writeAsBytes(bytes, flush: true);
        }
        updatedDocs.add(
          doc.copyWith(imagePath: relPath, clearImageBytes: true),
        );
      } else {
        updatedDocs.add(doc);
      }
    }
    return batch.copyWith(documents: updatedDocs);
  }

  /// Converts absolute paths under [_rootDir] back to relative ones so that the
  /// persisted JSON survives iOS container UUID changes.
  Batch _relativized(Batch batch) {
    final prefix = '${_rootDir.path}/';
    return batch.copyWith(
      documents: batch.documents.map((doc) {
        final p = doc.imagePath;
        if (p == null || p.isEmpty) return doc;
        if (p.startsWith(prefix)) {
          return doc.copyWith(imagePath: p.substring(prefix.length));
        }
        final idx = p.indexOf('images/');
        if (p.startsWith('/') && idx >= 0) {
          return doc.copyWith(imagePath: p.substring(idx));
        }
        return doc;
      }).toList(),
    );
  }

  /// Document ids of [batchId] still referenced by the active or history file.
  Future<Set<String>> _keepIds(String batchId) async {
    final ids = <String>{};
    final active = await _loadActive();
    if (active != null && active.id == batchId) {
      ids.addAll(active.documents.map((d) => d.id));
    }
    for (final b in await _loadHistory()) {
      if (b.id == batchId) ids.addAll(b.documents.map((d) => d.id));
    }
    return ids;
  }

  Future<void> _deleteOrphanImages(String batchId, Set<String> keepIds) async {
    final dir = _batchImagesDir(batchId);
    if (!await dir.exists()) return;
    await for (final entity in dir.list()) {
      if (entity is! File || !entity.path.endsWith('.jpg')) continue;
      final name = entity.uri.pathSegments.last;
      final id = name.substring(0, name.length - 4);
      if (!keepIds.contains(id)) {
        try {
          await entity.delete();
        } catch (_) {}
      }
    }
  }

  /// Resolves stored image paths (relative, or stale absolute iOS sandbox
  /// paths after container UUID changes) to the current [_rootDir] using pure
  /// path arithmetic (no synchronous disk access).
  Batch _resolveStoredImagePaths(Batch batch) {
    if (batch.documents.isEmpty) return batch;
    final resolvedDocs = batch.documents.map((doc) {
      final p = doc.imagePath;
      if (p == null || p.isEmpty) return doc;
      String rel;
      if (p.startsWith('/')) {
        final imagesIdx = p.indexOf('images/');
        if (imagesIdx < 0) return doc;
        rel = p.substring(imagesIdx);
      } else {
        rel = p;
      }
      return doc.copyWith(imagePath: '${_rootDir.path}/$rel');
    }).toList();
    return batch.copyWith(documents: resolvedDocs);
  }
}
