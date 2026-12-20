import 'dart:convert';
import 'dart:io';

import '../domain/models.dart';
import '../domain/ports.dart';

/// File-backed [LocalBatchStore] that persists active and historical [Batch]
/// JSON metadata alongside compressed invoice image files on local disk.
class FileLocalBatchStore implements LocalBatchStore {
  FileLocalBatchStore({required Directory rootDirectory})
      : _rootDir = rootDirectory;

  final Directory _rootDir;

  File get _activeFile => File('${_rootDir.path}/active_batch.json');
  File get _historyFile => File('${_rootDir.path}/history_batches.json');
  Directory _batchImagesDir(String batchId) =>
      Directory('${_rootDir.path}/images/$batchId');

  @override
  Future<Batch?> loadActiveBatch() async {
    if (!await _activeFile.exists()) return null;
    final raw = await _activeFile.readAsString();
    if (raw.trim().isEmpty) return null;
    final decoded = jsonDecode(raw) as Map<Object?, Object?>;
    return _resolveStoredImagePaths(
      Batch.fromJson(decoded.cast<String, Object?>()),
    );
  }

  @override
  Future<void> saveActiveBatch(Batch? batch) async {
    await _rootDir.create(recursive: true);
    if (batch == null) {
      if (await _activeFile.exists()) {
        await _activeFile.delete();
      }
      return;
    }
    final persisted = await _persistDocumentImages(batch);
    await _activeFile.writeAsString(jsonEncode(persisted.toJson()));
  }

  @override
  Future<List<Batch>> loadHistoryBatches() async {
    if (!await _historyFile.exists()) return const [];
    final raw = await _historyFile.readAsString();
    if (raw.trim().isEmpty) return const [];
    final decoded = jsonDecode(raw) as List<Object?>;
    return decoded
        .whereType<Map<Object?, Object?>>()
        .map(
          (m) => _resolveStoredImagePaths(
            Batch.fromJson(m.cast<String, Object?>()),
          ),
        )
        .toList();
  }

  @override
  Future<void> saveHistoryBatch(Batch batch) async {
    await _rootDir.create(recursive: true);
    final persisted = await _persistDocumentImages(batch);
    final history = List<Batch>.from(await loadHistoryBatches());
    final idx = history.indexWhere((b) => b.id == persisted.id);
    if (idx >= 0) {
      history[idx] = persisted;
    } else {
      history.insert(0, persisted);
    }
    await _historyFile.writeAsString(
      jsonEncode(history.map((b) => b.toJson()).toList()),
    );
  }

  @override
  Future<void> deleteHistoryBatch(String batchId) async {
    final imagesDir = _batchImagesDir(batchId);
    if (await imagesDir.exists()) {
      await imagesDir.delete(recursive: true);
    }
    final history = List<Batch>.from(await loadHistoryBatches());
    history.removeWhere((b) => b.id == batchId);
    await _rootDir.create(recursive: true);
    await _historyFile.writeAsString(
      jsonEncode(history.map((item) => item.toJson()).toList()),
    );
  }

  @override
  Future<void> clearBatchImages(String batchId) async {
    final imagesDir = _batchImagesDir(batchId);
    if (await imagesDir.exists()) {
      await imagesDir.delete(recursive: true);
    }

    final active = await loadActiveBatch();
    if (active != null && active.id == batchId) {
      final clearedActive = active.copyWith(
        documents: active.documents
            .map((d) => d.copyWith(clearImage: true))
            .toList(),
      );
      await _activeFile.writeAsString(jsonEncode(clearedActive.toJson()));
    }

    final history = List<Batch>.from(await loadHistoryBatches());
    final idx = history.indexWhere((b) => b.id == batchId);
    if (idx >= 0) {
      final b = history[idx];
      history[idx] = b.copyWith(
        documents:
            b.documents.map((d) => d.copyWith(clearImage: true)).toList(),
      );
      await _historyFile.writeAsString(
        jsonEncode(history.map((item) => item.toJson()).toList()),
      );
    }
  }

  Future<Batch> _persistDocumentImages(Batch batch) async {
    if (batch.documents.isEmpty) return batch;
    final updatedDocs = <InvoiceDocument>[];
    for (final doc in batch.documents) {
      final bytes = doc.imageBytes;
      if (bytes != null && bytes.isNotEmpty) {
        final dir = _batchImagesDir(batch.id);
        await dir.create(recursive: true);
        final relPath = 'images/${batch.id}/${doc.id}.jpg';
        final imageFile = File('${_rootDir.path}/$relPath');
        await imageFile.writeAsBytes(bytes, flush: true);
        updatedDocs.add(doc.copyWith(imagePath: relPath));
      } else {
        updatedDocs.add(doc);
      }
    }
    return batch.copyWith(documents: updatedDocs);
  }

  /// Resolves relative image paths (or stale iOS sandbox paths after container
  /// UUID changes) back to the current [_rootDir].
  Batch _resolveStoredImagePaths(Batch batch) {
    if (batch.documents.isEmpty) return batch;
    final resolvedDocs = batch.documents.map((doc) {
      final p = doc.imagePath;
      if (p == null || p.isEmpty) return doc;
      if (File(p).existsSync()) return doc;
      final relative = '${_rootDir.path}/$p';
      if (File(relative).existsSync()) {
        return doc.copyWith(imagePath: relative);
      }
      final imagesIdx = p.indexOf('images/');
      if (imagesIdx >= 0) {
        final recovered = '${_rootDir.path}/${p.substring(imagesIdx)}';
        if (File(recovered).existsSync()) {
          return doc.copyWith(imagePath: recovered);
        }
      }
      return doc;
    }).toList();
    return batch.copyWith(documents: resolvedDocs);
  }
}
