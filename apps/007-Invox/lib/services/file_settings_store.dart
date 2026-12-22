import 'dart:convert';
import 'dart:io';

import '../domain/field_schema.dart';
import '../domain/models.dart';
import '../domain/ports.dart';

/// File-backed [LocalSettingsStore] persisting [AppPreferences] (including
/// field schema, toggles, and linked Google Sheets target) to disk.
class FileLocalSettingsStore implements LocalSettingsStore {
  FileLocalSettingsStore({required this.rootDirectory});

  final Directory rootDirectory;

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
      final rawAi = map['aiConfig'];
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
        aiConfig: rawAi is Map<Object?, Object?>
            ? AiProviderConfig.fromJson(rawAi.cast<String, Object?>())
            : const AiProviderConfig(),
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
      'aiConfig': preferences.aiConfig.toJson(),
      'pdfHeaderFieldOrder': preferences.pdfHeaderFieldOrder,
      'pdfHeaderEnabledKeys': preferences.pdfHeaderEnabledKeys,
      'hiddenSpreadsheetIds': preferences.hiddenSpreadsheetIds,
    };
    await _prefsFile.writeAsString(jsonEncode(payload));
    if (!Platform.isWindows) {
      try {
        await Process.run('chmod', ['600', _prefsFile.path]);
      } catch (_) {}
    }
  }
}
