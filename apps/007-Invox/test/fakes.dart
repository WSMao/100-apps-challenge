import 'package:invox/domain/models.dart';
import 'package:invox/domain/ports.dart';

class FakeGoogleAuthClient implements GoogleAuthClient {
  FakeGoogleAuthClient({GoogleUser? initialUser}) : _user = initialUser;

  GoogleUser? _user;
  int signInCalls = 0;
  int signOutCalls = 0;

  @override
  Future<GoogleUser?> currentUser() async => _user;

  @override
  Future<GoogleUser> signIn() async {
    signInCalls++;
    _user = const GoogleUser(
      id: 'user-1',
      email: 'alice@example.com',
      displayName: 'Alice',
    );
    return _user!;
  }

  @override
  Future<void> signOut() async {
    signOutCalls++;
    _user = null;
  }
}

class InMemoryLocalBatchStore implements LocalBatchStore {
  Batch? activeBatch;
  final List<Batch> history = [];

  @override
  Future<Batch?> loadActiveBatch() async => activeBatch;

  @override
  Future<void> saveActiveBatch(Batch? batch) async {
    activeBatch = batch;
  }

  @override
  Future<List<Batch>> loadHistoryBatches() async => List.unmodifiable(history);

  @override
  Future<void> saveHistoryBatch(Batch batch) async {
    final idx = history.indexWhere((b) => b.id == batch.id);
    if (idx >= 0) {
      history[idx] = batch;
    } else {
      history.insert(0, batch);
    }
  }
}

class FixedClock implements Clock {
  FixedClock(this.fixedNow);
  final DateTime fixedNow;

  @override
  DateTime now() => fixedNow;
}
