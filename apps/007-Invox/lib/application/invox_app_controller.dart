import 'package:flutter/foundation.dart';

import '../domain/models.dart';
import '../domain/ports.dart';

class InvoxAppController extends ChangeNotifier {
  InvoxAppController({
    required this._authClient,
    required this._batchStore,
    this._clock = const SystemClock(),
  });

  final GoogleAuthClient _authClient;
  final LocalBatchStore _batchStore;
  final Clock _clock;

  GoogleUser? _currentUser;
  MobileTab _activeTab = MobileTab.work;
  Batch? _activeBatch;
  List<Batch> _historyBatches = const [];
  bool _isSigningIn = false;

  GoogleUser? get currentUser => _currentUser;
  bool get isSignedIn => _currentUser != null;
  bool get isSigningIn => _isSigningIn;
  MobileTab get activeTab => _activeTab;
  Batch? get activeBatch => _activeBatch;
  List<Batch> get historyBatches => _historyBatches;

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
    await _batchStore.saveHistoryBatch(batch);
    _historyBatches = await _batchStore.loadHistoryBatches();
    _activeBatch = null;
    await _batchStore.saveActiveBatch(null);
    notifyListeners();
  }
}
