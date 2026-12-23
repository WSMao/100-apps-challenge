import 'dart:typed_data';

import 'field_schema.dart';

enum MobileTab { work, history, settings }

enum InvoiceDateFormat {
  isoDash(
    id: 'yyyy-MM-dd',
    patternLabel: 'YYYY-MM-DD',
    example: '2026-12-21',
  ),
  isoSlash(
    id: 'yyyy/MM/dd',
    patternLabel: 'YYYY/MM/DD',
    example: '2026/12/21',
  ),
  compact(
    id: 'yyyyMMdd',
    patternLabel: 'YYYYMMDD',
    example: '20261221',
  ),
  rocSlash(
    id: 'yyy/MM/dd',
    patternLabel: '民國 YYY/MM/DD',
    example: '115/12/21',
  ),
  rocDash(
    id: 'yyy-MM-dd',
    patternLabel: '民國 YYY-MM-DD',
    example: '115-12-21',
  );

  const InvoiceDateFormat({
    required this.id,
    required this.patternLabel,
    required this.example,
  });

  final String id;
  final String patternLabel;
  final String example;

  static InvoiceDateFormat fromId(String? id) {
    if (id == null) return InvoiceDateFormat.isoDash;
    for (final value in InvoiceDateFormat.values) {
      if (value.id == id) return value;
    }
    return InvoiceDateFormat.isoDash;
  }

  String format(DateTime date) {
    final y4 = date.year.toString().padLeft(4, '0');
    final m2 = date.month.toString().padLeft(2, '0');
    final d2 = date.day.toString().padLeft(2, '0');
    final rocYear = date.year - 1911;
    switch (this) {
      case InvoiceDateFormat.isoDash:
        return '$y4-$m2-$d2';
      case InvoiceDateFormat.isoSlash:
        return '$y4/$m2/$d2';
      case InvoiceDateFormat.compact:
        return '$y4$m2$d2';
      case InvoiceDateFormat.rocSlash:
        if (rocYear <= 0) return '$y4/$m2/$d2';
        return '${rocYear.toString().padLeft(3, '0')}/$m2/$d2';
      case InvoiceDateFormat.rocDash:
        if (rocYear <= 0) return '$y4-$m2-$d2';
        return '${rocYear.toString().padLeft(3, '0')}-$m2-$d2';
    }
  }

  /// Parses Gregorian (`YYYY-MM-DD`, `YYYY/MM/DD`, `YYYY.MM.DD`, `YYYYMMDD`)
  /// and Taiwan ROC (`YYY/MM/DD`, `YYY-MM-DD`, `YYY.MM.DD`, `YYYMMDD`) dates.
  static DateTime? tryParse(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;

    int? year;
    int? month;
    int? day;

    final sepMatch = RegExp(
      r'^(\d{2,4})[-/.](\d{1,2})[-/.](\d{1,2})$',
    ).firstMatch(trimmed);
    if (sepMatch != null) {
      final rawY = int.tryParse(sepMatch.group(1)!);
      month = int.tryParse(sepMatch.group(2)!);
      day = int.tryParse(sepMatch.group(3)!);
      if (rawY != null) {
        year = rawY < 1911 ? rawY + 1911 : rawY;
      }
    } else if (RegExp(r'^\d{8}$').hasMatch(trimmed)) {
      year = int.tryParse(trimmed.substring(0, 4));
      month = int.tryParse(trimmed.substring(4, 6));
      day = int.tryParse(trimmed.substring(6, 8));
    } else if (RegExp(r'^\d{7}$').hasMatch(trimmed)) {
      final rocY = int.tryParse(trimmed.substring(0, 3));
      year = rocY != null ? rocY + 1911 : null;
      month = int.tryParse(trimmed.substring(3, 5));
      day = int.tryParse(trimmed.substring(5, 7));
    }

    if (year == null || month == null || day == null) return null;
    if (year < 1912 || year > 2199 || month < 1 || month > 12 || day < 1) {
      return null;
    }
    final maxDay = DateTime(year, month + 1, 0).day;
    if (day > maxDay) return null;
    return DateTime(year, month, day);
  }

  /// Reformats any parseable date string into this format; returns [raw]
  /// trimmed if unparseable or empty.
  String formatString(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return '';
    final parsed = tryParse(trimmed);
    return parsed != null ? format(parsed) : trimmed;
  }
}

class GoogleUser {
  const GoogleUser({
    required this.id,
    required this.email,
    required this.displayName,
  });

  final String id;
  final String email;
  final String displayName;
}

class SpreadsheetTarget {
  const SpreadsheetTarget({
    required this.spreadsheetId,
    required this.spreadsheetTitle,
    required this.sheetTabName,
  });

  final String spreadsheetId;
  final String spreadsheetTitle;
  final String sheetTabName;

  String get spreadsheetUrl =>
      'https://docs.google.com/spreadsheets/d/$spreadsheetId';

  SpreadsheetTarget copyWith({String? spreadsheetTitle, String? sheetTabName}) {
    return SpreadsheetTarget(
      spreadsheetId: spreadsheetId,
      spreadsheetTitle: spreadsheetTitle ?? this.spreadsheetTitle,
      sheetTabName: sheetTabName ?? this.sheetTabName,
    );
  }

  Map<String, Object?> toJson() => {
    'spreadsheetId': spreadsheetId,
    'spreadsheetTitle': spreadsheetTitle,
    'sheetTabName': sheetTabName,
  };

  factory SpreadsheetTarget.fromJson(Map<String, Object?> json) {
    return SpreadsheetTarget(
      spreadsheetId: (json['spreadsheetId'] as String?) ?? '',
      spreadsheetTitle: (json['spreadsheetTitle'] as String?) ?? '',
      sheetTabName: (json['sheetTabName'] as String?) ?? 'Invox',
    );
  }
}

enum AiProvider {
  gemini('gemini', 'Google Gemini', 'gemini-2.5-flash'),
  openai('openai', 'OpenAI', 'gpt-4o-mini');

  const AiProvider(this.id, this.displayName, this.defaultModel);

  final String id;
  final String displayName;
  final String defaultModel;

  static AiProvider fromId(String? id) {
    for (final p in AiProvider.values) {
      if (p.id == id) return p;
    }
    return AiProvider.gemini;
  }
}

class AiProviderConfig {
  const AiProviderConfig({
    this.provider = AiProvider.gemini,
    this.geminiApiKey = '',
    this.geminiModel = 'gemini-2.5-flash',
    this.openaiApiKey = '',
    this.openaiModel = 'gpt-4o-mini',
  });

  final AiProvider provider;
  final String geminiApiKey;
  final String geminiModel;
  final String openaiApiKey;
  final String openaiModel;

  String get activeApiKey =>
      provider == AiProvider.gemini ? geminiApiKey.trim() : openaiApiKey.trim();

  String get activeModel {
    final raw = provider == AiProvider.gemini
        ? geminiModel.trim()
        : openaiModel.trim();
    return raw.isNotEmpty ? raw : provider.defaultModel;
  }

  bool get isConfigured => activeApiKey.isNotEmpty;

  AiProviderConfig copyWith({
    AiProvider? provider,
    String? geminiApiKey,
    String? geminiModel,
    String? openaiApiKey,
    String? openaiModel,
  }) {
    return AiProviderConfig(
      provider: provider ?? this.provider,
      geminiApiKey: geminiApiKey ?? this.geminiApiKey,
      geminiModel: geminiModel ?? this.geminiModel,
      openaiApiKey: openaiApiKey ?? this.openaiApiKey,
      openaiModel: openaiModel ?? this.openaiModel,
    );
  }

  Map<String, Object?> toJson() => {
    'provider': provider.id,
    'geminiApiKey': geminiApiKey,
    'geminiModel': geminiModel,
    'openaiApiKey': openaiApiKey,
    'openaiModel': openaiModel,
  };

  factory AiProviderConfig.fromJson(Map<String, Object?> json) {
    return AiProviderConfig(
      provider: AiProvider.fromId(json['provider'] as String?),
      geminiApiKey: (json['geminiApiKey'] as String?) ?? '',
      geminiModel: (json['geminiModel'] as String?) ?? 'gemini-2.5-flash',
      openaiApiKey: (json['openaiApiKey'] as String?) ?? '',
      openaiModel: (json['openaiModel'] as String?) ?? 'gpt-4o-mini',
    );
  }
}

class AppPreferences {
  AppPreferences({
    FieldSchema? fieldSchema,
    this.taxReverseEnabled = false,
    this.pdfHeaderEnabled = true,
    this.dateFormat = InvoiceDateFormat.isoDash,
    this.sheetTarget,
    this.aiConfig = const AiProviderConfig(),
    List<String>? pdfHeaderFieldOrder,
    List<String>? pdfHeaderEnabledKeys,
    List<String>? hiddenSpreadsheetIds,
  }) : fieldSchema = fieldSchema ?? FieldSchema.defaults(),
       pdfHeaderFieldOrder = pdfHeaderFieldOrder ?? const [],
       pdfHeaderEnabledKeys =
           pdfHeaderEnabledKeys ?? defaultPdfHeaderEnabledKeys,
       hiddenSpreadsheetIds = hiddenSpreadsheetIds ?? const [];

  static const List<String> defaultPdfHeaderEnabledKeys = [
    StandardFieldKeys.date,
    StandardFieldKeys.invoiceNo,
    StandardFieldKeys.sellerTaxId,
    StandardFieldKeys.total,
  ];

  final FieldSchema fieldSchema;
  final bool taxReverseEnabled;
  final bool pdfHeaderEnabled;
  final InvoiceDateFormat dateFormat;
  final SpreadsheetTarget? sheetTarget;
  final AiProviderConfig aiConfig;
  final List<String> pdfHeaderFieldOrder;
  final List<String> pdfHeaderEnabledKeys;
  final List<String> hiddenSpreadsheetIds;

  /// All fields from [fieldSchema] ordered according to [pdfHeaderFieldOrder],
  /// with any newly added custom fields appended at the end.
  List<FieldDefinition> get orderedPdfHeaderFields {
    final byKey = {for (final f in fieldSchema.fields) f.key: f};
    final result = <FieldDefinition>[];
    final seen = <String>{};
    for (final key in pdfHeaderFieldOrder) {
      final f = byKey[key];
      if (f != null && seen.add(key)) {
        result.add(f);
      }
    }
    for (final f in fieldSchema.fields) {
      if (seen.add(f.key)) {
        result.add(f);
      }
    }
    return List<FieldDefinition>.unmodifiable(result);
  }

  /// Enabled PDF header field keys in the exact display/export order.
  List<String> get orderedEnabledPdfHeaderKeys {
    final enabledSet = pdfHeaderEnabledKeys.toSet();
    return [
      for (final f in orderedPdfHeaderFields)
        if (enabledSet.contains(f.key)) f.key,
    ];
  }

  AppPreferences copyWith({
    FieldSchema? fieldSchema,
    bool? taxReverseEnabled,
    bool? pdfHeaderEnabled,
    InvoiceDateFormat? dateFormat,
    SpreadsheetTarget? sheetTarget,
    bool clearSheetTarget = false,
    AiProviderConfig? aiConfig,
    List<String>? pdfHeaderFieldOrder,
    List<String>? pdfHeaderEnabledKeys,
    List<String>? hiddenSpreadsheetIds,
  }) {
    return AppPreferences(
      fieldSchema: fieldSchema ?? this.fieldSchema,
      taxReverseEnabled: taxReverseEnabled ?? this.taxReverseEnabled,
      pdfHeaderEnabled: pdfHeaderEnabled ?? this.pdfHeaderEnabled,
      dateFormat: dateFormat ?? this.dateFormat,
      sheetTarget: clearSheetTarget ? null : (sheetTarget ?? this.sheetTarget),
      aiConfig: aiConfig ?? this.aiConfig,
      pdfHeaderFieldOrder: pdfHeaderFieldOrder ?? this.pdfHeaderFieldOrder,
      pdfHeaderEnabledKeys: pdfHeaderEnabledKeys ?? this.pdfHeaderEnabledKeys,
      hiddenSpreadsheetIds: hiddenSpreadsheetIds ?? this.hiddenSpreadsheetIds,
    );
  }
}

enum AiFixMode {
  ocrText('以 OCR 文字進行辨識', '較節省 tokens'),
  fullImage('以圖片進行辨識', '較耗費 tokens'),
  autoTextThenImage('自動先文字後圖片', '先嘗試文字辨識，無法辨識則自動改用圖片');

  const AiFixMode(this.label, this.hoverHint);

  final String label;
  final String hoverHint;
}

class OcrOverlayBox {
  const OcrOverlayBox({
    required this.text,
    required this.left,
    required this.top,
    required this.width,
    required this.height,
    this.charEdges = const [],
    this.fieldKey,
    this.fieldLabel,
  });

  final String text;
  final double left;
  final double top;
  final double width;
  final double height;
  /// Optional normalized X-coordinates (length == text.length + 1) for each
  /// character boundary in image space (0.0..1.0), from Vision boundingBox(for:).
  final List<double> charEdges;
  final String? fieldKey;
  final String? fieldLabel;

  Map<String, Object?> toJson() => {
    'text': text,
    'left': left,
    'top': top,
    'width': width,
    'height': height,
    if (charEdges.isNotEmpty) 'charEdges': charEdges,
    'fieldKey': fieldKey,
    'fieldLabel': fieldLabel,
  };

  factory OcrOverlayBox.fromJson(Map<Object?, Object?> json) {
    double toD(Object? v) => v is num ? v.toDouble() : 0.0;
    final rawEdges = json['charEdges'];
    final edges = rawEdges is List<Object?>
        ? rawEdges
              .whereType<num>()
              .map((n) => n.toDouble().clamp(0.0, 1.0))
              .toList(growable: false)
        : const <double>[];
    return OcrOverlayBox(
      text: (json['text'] as String?) ?? '',
      left: toD(json['left']).clamp(0.0, 1.0),
      top: toD(json['top']).clamp(0.0, 1.0),
      width: toD(json['width']).clamp(0.0, 1.0),
      height: toD(json['height']).clamp(0.0, 1.0),
      charEdges: edges,
      fieldKey: json['fieldKey'] as String?,
      fieldLabel: json['fieldLabel'] as String?,
    );
  }
}

class InvoiceDocument {
  const InvoiceDocument({
    required this.id,
    required this.invoiceNo,
    required this.date,
    required this.sellerName,
    required this.total,
    this.sellerTaxId = '',
    this.buyerTaxId = '',
    this.subtotal = '',
    this.tax = '',
    this.invoiceType = '',
    this.itemSummary = '',
    this.note = '',
    this.customFields = const {},
    this.synced = false,
    this.verified = false,
    this.recognitionSource = 'ocr',
    this.ocrOverlays = const [],
    this.rawOcrBlocks = const [],
    this.imageAspectRatio = 0.68,
    this.rotationQuarterTurns = 0,
    this.scanOrder,
    this.sheetRowIndex,
    this.syncedSpreadsheetId,
    this.syncedSheetTabName,
    this.imagePath,
    this.imageBytes,
  });

  final String id;
  final String invoiceNo;
  final String date;
  final String sellerName;
  final String total;
  final String sellerTaxId;
  final String buyerTaxId;
  final String subtotal;
  final String tax;
  final String invoiceType;
  final String itemSummary;
  final String note;
  final Map<String, String> customFields;
  final bool synced;
  final bool verified;
  final String recognitionSource;
  final List<OcrOverlayBox> ocrOverlays;
  final List<OcrOverlayBox> rawOcrBlocks;
  final double imageAspectRatio;
  final int rotationQuarterTurns;
  final int? scanOrder;
  final int? sheetRowIndex;
  final String? syncedSpreadsheetId;
  final String? syncedSheetTabName;
  final String? imagePath;
  final Uint8List? imageBytes;

  bool get hasLocalImage =>
      (imagePath != null && imagePath!.isNotEmpty) ||
      (imageBytes != null && imageBytes!.isNotEmpty);

  int get numericTotal {
    final digitsOnly = total.replaceAll(RegExp(r'[^0-9-]'), '');
    return int.tryParse(digitsOnly) ?? 0;
  }

  Map<String, String> toFieldValueMap({InvoiceDateFormat? dateFormat}) {
    return {
      StandardFieldKeys.date: dateFormat != null
          ? dateFormat.formatString(date)
          : date,
      StandardFieldKeys.invoiceNo: invoiceNo,
      StandardFieldKeys.sellerTaxId: sellerTaxId,
      StandardFieldKeys.buyerTaxId: buyerTaxId,
      StandardFieldKeys.sellerName: sellerName,
      StandardFieldKeys.subtotal: subtotal,
      StandardFieldKeys.tax: tax,
      StandardFieldKeys.total: total,
      StandardFieldKeys.invoiceType: invoiceType,
      StandardFieldKeys.itemSummary: itemSummary,
      StandardFieldKeys.note: note,
      ...customFields,
    };
  }

  InvoiceDocument copyWith({
    String? invoiceNo,
    String? date,
    String? sellerName,
    String? total,
    String? sellerTaxId,
    String? buyerTaxId,
    String? subtotal,
    String? tax,
    String? invoiceType,
    String? itemSummary,
    String? note,
    Map<String, String>? customFields,
    bool? synced,
    bool? verified,
    String? recognitionSource,
    List<OcrOverlayBox>? ocrOverlays,
    List<OcrOverlayBox>? rawOcrBlocks,
    double? imageAspectRatio,
    int? rotationQuarterTurns,
    int? scanOrder,
    int? sheetRowIndex,
    bool clearSheetRowIndex = false,
    String? syncedSpreadsheetId,
    String? syncedSheetTabName,
    bool clearSyncedTarget = false,
    String? imagePath,
    Uint8List? imageBytes,
    bool clearImage = false,
    bool clearImageBytes = false,
  }) {
    return InvoiceDocument(
      id: id,
      invoiceNo: invoiceNo ?? this.invoiceNo,
      date: date ?? this.date,
      sellerName: sellerName ?? this.sellerName,
      total: total ?? this.total,
      sellerTaxId: sellerTaxId ?? this.sellerTaxId,
      buyerTaxId: buyerTaxId ?? this.buyerTaxId,
      subtotal: subtotal ?? this.subtotal,
      tax: tax ?? this.tax,
      invoiceType: invoiceType ?? this.invoiceType,
      itemSummary: itemSummary ?? this.itemSummary,
      note: note ?? this.note,
      customFields: customFields ?? this.customFields,
      synced: synced ?? this.synced,
      verified: verified ?? this.verified,
      recognitionSource: recognitionSource ?? this.recognitionSource,
      ocrOverlays: ocrOverlays ?? this.ocrOverlays,
      rawOcrBlocks: rawOcrBlocks ?? this.rawOcrBlocks,
      imageAspectRatio: imageAspectRatio ?? this.imageAspectRatio,
      rotationQuarterTurns: rotationQuarterTurns ?? this.rotationQuarterTurns,
      scanOrder: scanOrder ?? this.scanOrder,
      sheetRowIndex: clearSheetRowIndex
          ? null
          : (sheetRowIndex ?? this.sheetRowIndex),
      syncedSpreadsheetId: clearSyncedTarget
          ? null
          : (syncedSpreadsheetId ?? this.syncedSpreadsheetId),
      syncedSheetTabName: clearSyncedTarget
          ? null
          : (syncedSheetTabName ?? this.syncedSheetTabName),
      imagePath: clearImage ? null : (imagePath ?? this.imagePath),
      imageBytes: (clearImage || clearImageBytes)
          ? null
          : (imageBytes ?? this.imageBytes),
    );
  }

  Map<String, Object?> toJson() => {
    'id': id,
    'invoiceNo': invoiceNo,
    'date': date,
    'sellerName': sellerName,
    'sellerTaxId': sellerTaxId,
    'buyerTaxId': buyerTaxId,
    'subtotal': subtotal,
    'tax': tax,
    'total': total,
    'invoiceType': invoiceType,
    'itemSummary': itemSummary,
    'note': note,
    'customFields': customFields,
    'synced': synced,
    'verified': verified,
    'recognitionSource': recognitionSource,
    'ocrOverlays': ocrOverlays.map((e) => e.toJson()).toList(),
    'rawOcrBlocks': rawOcrBlocks.map((e) => e.toJson()).toList(),
    'imageAspectRatio': imageAspectRatio,
    'rotationQuarterTurns': rotationQuarterTurns,
    if (scanOrder != null) 'scanOrder': scanOrder,
    'sheetRowIndex': sheetRowIndex,
    'syncedSpreadsheetId': syncedSpreadsheetId,
    'syncedSheetTabName': syncedSheetTabName,
    'imagePath': imagePath,
  };

  factory InvoiceDocument.fromJson(Map<String, Object?> json) {
    final rawCustom =
        (json['customFields'] as Map<Object?, Object?>?) ?? const {};
    final rawOcr = (json['ocrOverlays'] as List<Object?>?) ?? const [];
    final rawAllOcr = (json['rawOcrBlocks'] as List<Object?>?) ?? const [];
    final aspect = json['imageAspectRatio'];
    return InvoiceDocument(
      id: (json['id'] as String?) ?? '',
      invoiceNo: (json['invoiceNo'] as String?) ?? '',
      date: (json['date'] as String?) ?? '',
      sellerName: (json['sellerName'] as String?) ?? '',
      sellerTaxId: (json['sellerTaxId'] as String?) ?? '',
      buyerTaxId: (json['buyerTaxId'] as String?) ?? '',
      subtotal: (json['subtotal'] as String?) ?? '',
      tax: (json['tax'] as String?) ?? '',
      total: (json['total'] as String?) ?? '0',
      invoiceType: (json['invoiceType'] as String?) ?? '',
      itemSummary: (json['itemSummary'] as String?) ?? '',
      note: (json['note'] as String?) ?? '',
      customFields: rawCustom.map(
        (k, v) => MapEntry(k.toString(), v?.toString() ?? ''),
      ),
      synced: (json['synced'] as bool?) ?? false,
      verified: (json['verified'] as bool?) ?? false,
      recognitionSource: (json['recognitionSource'] as String?) ?? 'ocr',
      ocrOverlays: rawOcr
          .whereType<Map<Object?, Object?>>()
          .map(OcrOverlayBox.fromJson)
          .toList(),
      rawOcrBlocks: rawAllOcr
          .whereType<Map<Object?, Object?>>()
          .map(OcrOverlayBox.fromJson)
          .toList(),
      imageAspectRatio: aspect is num && aspect > 0 ? aspect.toDouble() : 0.68,
      rotationQuarterTurns:
          (((json['rotationQuarterTurns'] as num?)?.toInt() ?? 0) % 4 + 4) % 4,
      scanOrder: (json['scanOrder'] as num?)?.toInt(),
      sheetRowIndex: json['sheetRowIndex'] as int?,
      syncedSpreadsheetId: json['syncedSpreadsheetId'] as String?,
      syncedSheetTabName: json['syncedSheetTabName'] as String?,
      imagePath: json['imagePath'] as String?,
    );
  }
}

class Batch {
  const Batch({
    required this.id,
    required this.name,
    required this.createdAt,
    this.isArchived = false,
    this.documents = const [],
    this.sheetTarget,
  });

  final String id;
  final String name;
  final DateTime createdAt;
  final bool isArchived;
  final List<InvoiceDocument> documents;
  final SpreadsheetTarget? sheetTarget;

  int get totalAmount =>
      documents.fold<int>(0, (sum, doc) => sum + doc.numericTotal);

  bool get hasLocalImages => documents.any((doc) => doc.hasLocalImage);

  Batch copyWith({
    String? name,
    bool? isArchived,
    List<InvoiceDocument>? documents,
    SpreadsheetTarget? sheetTarget,
    bool clearSheetTarget = false,
  }) {
    return Batch(
      id: id,
      name: name ?? this.name,
      createdAt: createdAt,
      isArchived: isArchived ?? this.isArchived,
      documents: documents ?? this.documents,
      sheetTarget: clearSheetTarget ? null : (sheetTarget ?? this.sheetTarget),
    );
  }

  Map<String, Object?> toJson() => {
    'id': id,
    'name': name,
    'createdAt': createdAt.toIso8601String(),
    'isArchived': isArchived,
    'documents': documents.map((d) => d.toJson()).toList(),
    if (sheetTarget != null) 'sheetTarget': sheetTarget!.toJson(),
  };

  factory Batch.fromJson(Map<String, Object?> json) {
    final rawDocs = (json['documents'] as List<Object?>?) ?? const [];
    final rawSheet = json['sheetTarget'];
    return Batch(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      createdAt:
          DateTime.tryParse((json['createdAt'] as String?) ?? '') ??
          DateTime.fromMillisecondsSinceEpoch(0),
      isArchived: (json['isArchived'] as bool?) ?? false,
      documents: rawDocs
          .whereType<Map<Object?, Object?>>()
          .map((m) => InvoiceDocument.fromJson(m.cast<String, Object?>()))
          .toList(),
      sheetTarget: rawSheet is Map<Object?, Object?>
          ? SpreadsheetTarget.fromJson(rawSheet.cast<String, Object?>())
          : null,
    );
  }
}
