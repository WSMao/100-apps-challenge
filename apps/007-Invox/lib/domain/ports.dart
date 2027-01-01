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
  Future<void> deleteHistoryBatch(String batchId);
  Future<void> clearBatchImages(String batchId);
}

/// External persistence boundary for [AppPreferences] (Field Schema, toggles, Sheet target).
abstract interface class LocalSettingsStore {
  Future<AppPreferences> loadPreferences();
  Future<void> savePreferences(AppPreferences preferences);
}

/// External OS URL launcher boundary (e.g., opening target Google Sheet in browser/app).
abstract interface class ExternalUrlLauncher {
  Future<bool> launchExternalUrl(Uri uri);
}

class NoOpUrlLauncher implements ExternalUrlLauncher {
  const NoOpUrlLauncher();

  @override
  Future<bool> launchExternalUrl(Uri uri) async => true;
}

class InMemorySettingsStore implements LocalSettingsStore {
  AppPreferences _preferences = AppPreferences();

  @override
  Future<AppPreferences> loadPreferences() async => _preferences;

  @override
  Future<void> savePreferences(AppPreferences preferences) async {
    _preferences = preferences;
  }
}

/// External AI semantic correction boundary (BYOK text/vision LLM in Issue #353).
abstract interface class AiInvoiceFixer {
  Future<InvoiceDocument> fixInvoice(
    InvoiceDocument document, {
    required AiFixMode mode,
  });

  /// Verifies the active BYOK provider credentials and model availability.
  Future<String> testConnection() async => '已連線（本機模擬）';
}

/// Default local placeholder implementation until BYOK provider keys are configured.
class LocalStubAiInvoiceFixer implements AiInvoiceFixer {
  const LocalStubAiInvoiceFixer({
    this.simulatedDelay = const Duration(milliseconds: 900),
  });

  final Duration simulatedDelay;

  @override
  Future<InvoiceDocument> fixInvoice(
    InvoiceDocument document, {
    required AiFixMode mode,
  }) async {
    if (simulatedDelay > Duration.zero) {
      await Future<void>.delayed(simulatedDelay);
    }
    return document.copyWith(recognitionSource: 'ai');
  }

  @override
  Future<String> testConnection() async => '已連線（本機模擬）';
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
  Future<void> deleteHistoryBatch(String batchId) async {
    _history.removeWhere((b) => b.id == batchId);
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

/// Encrypted storage for credentials (the system keychain in the app).
abstract class SecretStore {
  Future<String?> read(String key);

  /// Saves [value]; a null or empty value removes [key].
  Future<void> write(String key, String? value);
}
