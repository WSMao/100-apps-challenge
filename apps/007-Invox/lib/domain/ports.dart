import 'models.dart';

/// External OAuth boundary requesting only the non-sensitive `drive.file` scope.
abstract interface class GoogleAuthClient {
  Future<GoogleUser?> currentUser();
  Future<GoogleUser> signIn();
  Future<void> signOut();
}

/// External persistence boundary for active and historical [Batch] records.
abstract interface class LocalBatchStore {
  Future<Batch?> loadActiveBatch();
  Future<void> saveActiveBatch(Batch? batch);
  Future<List<Batch>> loadHistoryBatches();
  Future<void> saveHistoryBatch(Batch batch);
  Future<void> clearBatchImages(String batchId);
}

/// External time boundary for deterministic batch date defaults.
abstract interface class Clock {
  DateTime now();
}

class SystemClock implements Clock {
  const SystemClock();

  @override
  DateTime now() => DateTime.now();
}

class LocalDemoGoogleAuthClient implements GoogleAuthClient {
  GoogleUser? _user;

  @override
  Future<GoogleUser?> currentUser() async => _user;

  @override
  Future<GoogleUser> signIn() async {
    _user = const GoogleUser(
      id: 'local-demo-user',
      email: 'user@example.com',
      displayName: 'Invox User',
    );
    return _user!;
  }

  @override
  Future<void> signOut() async {
    _user = null;
  }
}

class InMemoryBatchStore implements LocalBatchStore {
  Batch? _activeBatch;
  final List<Batch> _history = [];

  @override
  Future<Batch?> loadActiveBatch() async => _activeBatch;

  @override
  Future<void> saveActiveBatch(Batch? batch) async {
    _activeBatch = batch;
  }

  @override
  Future<List<Batch>> loadHistoryBatches() async => List.unmodifiable(_history);

  @override
  Future<void> saveHistoryBatch(Batch batch) async {
    final idx = _history.indexWhere((b) => b.id == batch.id);
    if (idx >= 0) {
      _history[idx] = batch;
    } else {
      _history.insert(0, batch);
    }
  }

  @override
  Future<void> clearBatchImages(String batchId) async {
    if (_activeBatch?.id == batchId) {
      _activeBatch = _activeBatch!.copyWith(
        documents: _activeBatch!.documents
            .map((d) => d.copyWith(clearImage: true))
            .toList(),
      );
    }
    final idx = _history.indexWhere((b) => b.id == batchId);
    if (idx >= 0) {
      final b = _history[idx];
      _history[idx] = b.copyWith(
        documents: b.documents.map((d) => d.copyWith(clearImage: true)).toList(),
      );
    }
  }
}
