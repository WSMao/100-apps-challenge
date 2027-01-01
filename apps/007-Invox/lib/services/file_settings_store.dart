import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart' show debugPrint;

import '../domain/field_schema.dart';
import '../domain/models.dart';
import '../domain/ports.dart';

/// File-backed [LocalSettingsStore] persisting [AppPreferences] (including
/// field schema, toggles, and linked Google Sheets target) to disk.
class FileLocalSettingsStore implements LocalSettingsStore {
  FileLocalSettingsStore({
    required this.rootDirectory,
    required this.secretStore,
  });

  final Directory rootDirectory;
  final SecretStore secretStore;

  /// AI API keys live in [secretStore], not in the preferences file.
  static const _secretKeys = ['geminiApiKey', 'openaiApiKey'];

  File get _prefsFile => File('${rootDirectory.path}/preferences.json');

  @override
  Future<AppPreferences> loadPreferences() async {
    final file = _prefsFile;
    if (!await file.exists()) {
      return AppPreferences();
    }
    try {
      final raw = jsonDecode(await file.readAsString());
      if (raw is! Map<Object?, Object?>) return AppPreferences();
      final map = raw.cast<String, Object?>();
      final rawFields = map['fieldSchema'];
      final rawSheet = map['sheetTarget'];
      final rawAi = await _loadAiConfig(map);
      final rawPdfOrder = map['pdfHeaderFieldOrder'];
      final rawPdfEnabled = map['pdfHeaderEnabledKeys'];
      final rawHiddenSheets = map['hiddenSpreadsheetIds'];
      return AppPreferences(
        fieldSchema: rawFields is List<Object?>
            ? FieldSchema.fromJsonList(rawFields)
            : FieldSchema.defaults(),
        taxReverseEnabled: (map['taxReverseEnabled'] as bool?) ?? false,
        pdfHeaderEnabled: (map['pdfHeaderEnabled'] as bool?) ?? true,
        dateFormat: InvoiceDateFormat.fromId(map['dateFormat'] as String?),
        sheetTarget: rawSheet is Map<Object?, Object?>
            ? SpreadsheetTarget.fromJson(rawSheet.cast<String, Object?>())
            : null,
        aiConfig: AiProviderConfig.fromJson(rawAi),
        pdfHeaderFieldOrder: rawPdfOrder is List<Object?>
            ? [for (final e in rawPdfOrder) if (e is String) e]
            : null,
        pdfHeaderEnabledKeys: rawPdfEnabled is List<Object?>
            ? [for (final e in rawPdfEnabled) if (e is String) e]
            : null,
        hiddenSpreadsheetIds: rawHiddenSheets is List<Object?>
            ? [for (final e in rawHiddenSheets) if (e is String) e]
            : null,
      );
    } catch (_) {
      return AppPreferences();
    }
  }

  @override
  Future<void> savePreferences(AppPreferences preferences) async {
    await rootDirectory.create(recursive: true);
    final payload = <String, Object?>{
      'fieldSchema': preferences.fieldSchema.toJsonList(),
      'taxReverseEnabled': preferences.taxReverseEnabled,
      'pdfHeaderEnabled': preferences.pdfHeaderEnabled,
      'dateFormat': preferences.dateFormat.id,
      if (preferences.sheetTarget != null)
        'sheetTarget': preferences.sheetTarget!.toJson(),
      'aiConfig': await _storeKeys(preferences.aiConfig.toJson()),
      'pdfHeaderFieldOrder': preferences.pdfHeaderFieldOrder,
      'pdfHeaderEnabledKeys': preferences.pdfHeaderEnabledKeys,
      'hiddenSpreadsheetIds': preferences.hiddenSpreadsheetIds,
    };
    await _write(payload);
  }

  Future<void> _write(Map<String, Object?> payload) async {
    await _prefsFile.writeAsString(jsonEncode(payload));
    if (!Platform.isWindows) {
      try {
        await Process.run('chmod', ['600', _prefsFile.path]);
      } catch (_) {}
    }
  }

  /// Moves the API keys in [aiConfig] into [secretStore]. A key the keychain
  /// refuses stays in the returned map, so it is never lost.
  Future<Map<String, Object?>> _storeKeys(Map<String, Object?> aiConfig) async {
    final rest = Map<String, Object?>.of(aiConfig);
    for (final key in _secretKeys) {
      final value = (rest[key] as String?) ?? '';
      try {
        await secretStore.write(key, value);
        rest.remove(key);
      } catch (e) {
        debugPrint('Invox could not save $key to the keychain: ${e.runtimeType}');
      }
    }
    return rest;
  }

  /// The AI settings with their keys, migrating any still held in the file.
  Future<Map<String, Object?>> _loadAiConfig(Map<String, Object?> prefs) async {
    final raw = prefs['aiConfig'];
    final config = raw is Map<Object?, Object?>
        ? Map<String, Object?>.of(raw.cast<String, Object?>())
        : <String, Object?>{};
    var migrated = false;
    for (final key in _secretKeys) {
      final inFile = (config[key] as String?) ?? '';
      try {
        if (inFile.isEmpty) {
          config[key] = await secretStore.read(key) ?? '';
        } else {
          await secretStore.write(key, inFile);
          migrated = true;
        }
      } catch (e) {
        debugPrint('Invox keychain unavailable for $key: ${e.runtimeType}');
      }
    }
    if (migrated) {
      final scrubbed = Map<String, Object?>.of(config);
      for (final key in _secretKeys) {
        // Only drop what the keychain now holds.
        if (await _isStored(key, scrubbed[key])) scrubbed.remove(key);
      }
      await _write({...prefs, 'aiConfig': scrubbed});
    }
    return config;
  }

  Future<bool> _isStored(String key, Object? value) async {
    try {
      return await secretStore.read(key) == value;
    } catch (_) {
      return false;
    }
  }
}

