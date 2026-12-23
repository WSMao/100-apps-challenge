/// Canonical keys for the 11 built-in Taiwan invoice standard fields.
class StandardFieldKeys {
  const StandardFieldKeys._();

  static const String date = 'date';
  static const String invoiceNo = 'invoiceNo';
  static const String sellerTaxId = 'sellerTaxId';
  static const String buyerTaxId = 'buyerTaxId';
  static const String sellerName = 'sellerName';
  static const String subtotal = 'subtotal';
  static const String tax = 'tax';
  static const String total = 'total';
  static const String invoiceType = 'invoiceType';
  static const String itemSummary = 'itemSummary';
  static const String note = 'note';
}

/// A single field definition inside a [FieldSchema].
class FieldDefinition {
  const FieldDefinition({
    required this.key,
    required this.label,
    required this.enabled,
    this.required = false,
    this.isCustom = false,
    this.defaultValue,
  });

  final String key;
  final String label;
  final bool enabled;
  final bool required;
  final bool isCustom;
  final String? defaultValue;

  Map<String, Object?> toJson() => {
    'key': key,
    'label': label,
    'enabled': enabled,
    'required': required,
    'isCustom': isCustom,
    if (defaultValue != null) 'defaultValue': defaultValue,
  };

  factory FieldDefinition.fromJson(Map<String, Object?> json) {
    return FieldDefinition(
      key: (json['key'] as String?) ?? '',
      label: (json['label'] as String?) ?? '',
      enabled: (json['enabled'] as bool?) ?? true,
      required: (json['required'] as bool?) ?? false,
      isCustom: (json['isCustom'] as bool?) ?? false,
      defaultValue: json['defaultValue'] as String?,
    );
  }

  FieldDefinition copyWith({
    String? label,
    bool? enabled,
    bool? required,
    String? defaultValue,
    bool clearDefaultValue = false,
  }) {
    return FieldDefinition(
      key: key,
      label: label ?? this.label,
      enabled: enabled ?? this.enabled,
      required: required ?? this.required,
      isCustom: isCustom,
      defaultValue: clearDefaultValue
          ? null
          : (defaultValue ?? this.defaultValue),
    );
  }
}

/// Ordered user-configured invoice field schema controlling extraction,
/// review form display, and Google Sheets column alignment.
class FieldSchema {
  FieldSchema(List<FieldDefinition> fields)
    : fields = List<FieldDefinition>.unmodifiable(fields);

  /// Built-in 11 Taiwan invoice standard fields with the 7 common fields
  /// enabled by default (PRD §Phase 1 Field Schema & Preferences).
  factory FieldSchema.defaults() {
    return FieldSchema(const [
      FieldDefinition(
        key: StandardFieldKeys.date,
        label: '日期',
        enabled: true,
      ),
      FieldDefinition(
        key: StandardFieldKeys.invoiceNo,
        label: '發票號碼',
        enabled: true,
        required: true,
      ),
      FieldDefinition(
        key: StandardFieldKeys.sellerTaxId,
        label: '賣方統編',
        enabled: true,
      ),
      FieldDefinition(
        key: StandardFieldKeys.buyerTaxId,
        label: '買方統編',
        enabled: false,
      ),
      FieldDefinition(
        key: StandardFieldKeys.sellerName,
        label: '賣方名稱',
        enabled: false,
      ),
      FieldDefinition(
        key: StandardFieldKeys.subtotal,
        label: '未稅金額',
        enabled: true,
      ),
      FieldDefinition(
        key: StandardFieldKeys.tax,
        label: '稅額',
        enabled: true,
      ),
      FieldDefinition(
        key: StandardFieldKeys.total,
        label: '總計金額',
        enabled: true,
        required: true,
      ),
      FieldDefinition(
        key: StandardFieldKeys.invoiceType,
        label: '發票類型',
        enabled: false,
      ),
      FieldDefinition(
        key: StandardFieldKeys.itemSummary,
        label: '品項摘要',
        enabled: false,
      ),
      FieldDefinition(
        key: StandardFieldKeys.note,
        label: '備註',
        enabled: true,
      ),
    ]);
  }

  final List<FieldDefinition> fields;

  List<FieldDefinition> get enabledFields =>
      fields.where((f) => f.enabled).toList(growable: false);

  List<String> get enabledHeaders =>
      enabledFields.map((f) => f.label).toList(growable: false);

  List<FieldDefinition> get requiredEnabledFields =>
      fields.where((f) => f.enabled && f.required).toList(growable: false);

  /// Returns all enabled required fields whose value in [valuesByKey] is blank.
  List<FieldDefinition> missingRequiredFields(Map<String, String> valuesByKey) {
    return [
      for (final field in requiredEnabledFields)
        if ((valuesByKey[field.key] ?? '').trim().isEmpty) field,
    ];
  }

  FieldSchema toggleFieldRequired(String key, bool required) {
    return FieldSchema([
      for (final f in fields)
        if (f.key == key) f.copyWith(required: required) else f,
    ]);
  }

  FieldSchema toggleField(String key, bool enabled) {
    final updated = [
      for (final f in fields)
        if (f.key == key) f.copyWith(enabled: enabled) else f,
    ];
    return FieldSchema(updated);
  }

  /// Reorders a field using Flutter [ReorderableListView] index semantics.
  FieldSchema reorder(int oldIndex, int newIndex) {
    if (oldIndex < 0 ||
        oldIndex >= fields.length ||
        newIndex < 0 ||
        newIndex > fields.length) {
      return this;
    }
    var targetIndex = newIndex;
    if (targetIndex > oldIndex) {
      targetIndex -= 1;
    }
    if (oldIndex == targetIndex) return this;
    final list = List<FieldDefinition>.of(fields);
    final moved = list.removeAt(oldIndex);
    list.insert(targetIndex, moved);
    return FieldSchema(list);
  }

  /// Adds a custom manual or fixed-default field. Ignores blank or duplicate labels.
  FieldSchema addCustomField({required String label, String? defaultValue}) {
    final trimmedLabel = label.trim();
    if (trimmedLabel.isEmpty) return this;
    if (fields.any((f) => f.label.trim() == trimmedLabel)) return this;

    final trimmedDefault = defaultValue?.trim();
    final normalizedDefault =
        (trimmedDefault == null || trimmedDefault.isEmpty)
        ? null
        : trimmedDefault;

    var seq = fields.where((f) => f.isCustom).length + 1;
    var candidateKey = 'custom_$seq';
    while (fields.any((f) => f.key == candidateKey)) {
      seq++;
      candidateKey = 'custom_$seq';
    }

    return FieldSchema([
      ...fields,
      FieldDefinition(
        key: candidateKey,
        label: trimmedLabel,
        enabled: true,
        isCustom: true,
        defaultValue: normalizedDefault,
      ),
    ]);
  }

  /// Removes a custom field by [key]. Standard fields are protected and ignored.
  FieldSchema removeCustomField(String key) {
    final idx = fields.indexWhere((f) => f.key == key && f.isCustom);
    if (idx < 0) return this;
    final list = List<FieldDefinition>.of(fields)..removeAt(idx);
    return FieldSchema(list);
  }

  List<Map<String, Object?>> toJsonList() =>
      fields.map((f) => f.toJson()).toList();

  factory FieldSchema.fromJsonList(List<Object?> raw) {
    final parsed = raw
        .whereType<Map<Object?, Object?>>()
        .map((m) => FieldDefinition.fromJson(m.cast<String, Object?>()))
        .where((f) => f.key.isNotEmpty)
        .toList();
    if (parsed.isEmpty) return FieldSchema.defaults();
    return FieldSchema(parsed);
  }
}

/// Result of aligning a document's field values to a sheet's Row 1 headers.
class SheetRowAlignment {
  const SheetRowAlignment({
    required this.updatedHeaders,
    required this.rowValues,
    required this.headersChanged,
  });

  final List<String> updatedHeaders;
  final List<String> rowValues;
  final bool headersChanged;
}

/// Aligns [valuesByKey] to [existingHeaders] by exact header name match.
///
/// - When [existingHeaders] is empty, writes [FieldSchema.enabledHeaders] as Row 1.
/// - When [existingHeaders] is non-empty, preserves existing column order and
///   appends any newly enabled fields on the rightmost end.
SheetRowAlignment alignRowToHeaders({
  required List<String> existingHeaders,
  required FieldSchema schema,
  required Map<String, String> valuesByKey,
}) {
  final enabled = schema.enabledFields;
  final normalizedExisting = existingHeaders
      .map((h) => h.trim())
      .toList(growable: true);

  var headersChanged = false;
  if (normalizedExisting.isEmpty) {
    normalizedExisting.addAll(enabled.map((f) => f.label));
    headersChanged = enabled.isNotEmpty;
  } else {
    for (final field in enabled) {
      if (!normalizedExisting.contains(field.label)) {
        normalizedExisting.add(field.label);
        headersChanged = true;
      }
    }
  }

  final enabledByLabel = <String, FieldDefinition>{
    for (final f in enabled) f.label: f,
  };

  final rowValues = <String>[];
  for (final header in normalizedExisting) {
    final field = enabledByLabel[header];
    if (field == null) {
      rowValues.add('');
      continue;
    }
    final raw = valuesByKey[field.key];
    if (raw != null && raw.isNotEmpty) {
      rowValues.add(raw);
    } else if (field.defaultValue != null && field.defaultValue!.isNotEmpty) {
      rowValues.add(field.defaultValue!);
    } else {
      rowValues.add('');
    }
  }

  return SheetRowAlignment(
    updatedHeaders: List<String>.unmodifiable(normalizedExisting),
    rowValues: List<String>.unmodifiable(rowValues),
    headersChanged: headersChanged,
  );
}
