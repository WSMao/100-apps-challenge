import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart'
    show Factory, TargetPlatform, defaultTargetPlatform;
import 'package:flutter/gestures.dart'
    show EagerGestureRecognizer, OneSequenceGestureRecognizer;
import 'package:flutter/services.dart'
    show MethodCall, MethodChannel, StandardMessageCodec;
import 'package:material_ui/material_ui.dart';

import '../../domain/field_schema.dart';
import '../../domain/invoice_field_formatters.dart';
import '../../domain/models.dart';
import '../../domain/recognition/duplicate_detector.dart';
import '../theme/invox_theme.dart';

/// Soft orange empty-field highlight colors from `invox-wireframe-prototype.html`.
const Color kEmptyFieldBackground = Color(0xFFFFF7ED);
const Color kEmptyFieldBorder = Color(0xFFFDBA74);

/// Yellow duplicate warning colors from `invox-wireframe-prototype.html`.
const Color kDuplicateBannerBackground = Color(0xFFFFFBEB);
const Color kDuplicateBannerBorder = Color(0xFFFCD34D);
const Color kDuplicateBannerInk = Color(0xFF78350F);
const Color kDuplicateBannerSubInk = Color(0xFF92400E);

/// Presents a yellow duplicate-invoice confirmation dialog preventing accidental
/// double-write while allowing explicit user override via 【仍要寫入】.
Future<bool> showDuplicateInvoiceDialog(
  BuildContext context, {
  required String invoiceNo,
  InvoiceDocument? matchingDocument,
}) async {
  final detail = matchingDocument != null && matchingDocument.sellerName.isNotEmpty
      ? '發票號碼「$invoiceNo」已存在於目前批次中（${matchingDocument.sellerName} · \$${matchingDocument.total}），請確認是否仍要寫入。'
      : '發票號碼「$invoiceNo」已存在於目前批次中，請確認是否仍要寫入。';

  final confirmed = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      backgroundColor: InvoxTheme.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      title: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(6),
            decoration: BoxDecoration(
              color: kDuplicateBannerBackground,
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: kDuplicateBannerBorder),
            ),
            child: const Icon(
              Icons.warning_amber_rounded,
              size: 18,
              color: Color(0xFFD97706),
            ),
          ),
          const SizedBox(width: 8),
          const Expanded(
            child: Text(
              '偵測到重複發票號碼',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: InvoxTheme.inkPrimary,
              ),
            ),
          ),
        ],
      ),
      content: Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: kDuplicateBannerBackground,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: kDuplicateBannerBorder),
        ),
        child: Text(
          detail,
          style: const TextStyle(
            fontSize: 12,
            color: kDuplicateBannerInk,
            height: 1.5,
          ),
        ),
      ),
      actions: [
        Row(
          children: [
            Expanded(
              child: OutlinedButton(
                key: const Key('duplicate-override-cancel-btn'),
                onPressed: () => Navigator.of(ctx).pop(false),
                style: OutlinedButton.styleFrom(
                  foregroundColor: InvoxTheme.inkPrimary,
                  side: const BorderSide(color: InvoxTheme.border),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                ),
                child: const Text('取消', style: TextStyle(fontSize: 12)),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: FilledButton(
                key: const Key('duplicate-override-confirm-btn'),
                onPressed: () => Navigator.of(ctx).pop(true),
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFFD97706),
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                ),
                child: const Text(
                  '仍要寫入',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
              ),
            ),
          ],
        ),
      ],
    ),
  );

  return confirmed == true;
}

/// Opens the compact 2-column invoice edit form as a modal bottom sheet.
Future<InvoiceDocument?> showInvoiceEditSheet(
  BuildContext context, {
  required String title,
  required InvoiceDocument document,
  required FieldSchema schema,
  List<InvoiceDocument> existingDocuments = const [],
  bool isExistingDocument = false,
  bool enableFivePercentTaxFallback = false,
  bool readOnly = false,
  DateTime? defaultPickerDate,
  InvoiceDateFormat dateFormat = InvoiceDateFormat.isoDash,
  bool showNavigationActions = false,
  bool hasPrevious = false,
  bool hasNext = false,
  Future<void> Function(InvoiceDocument updated)? onPrevious,
  Future<void> Function(InvoiceDocument updated)? onConfirmAndNext,
  Future<void> Function(InvoiceDocument updated)? onNext,
}) {
  return showModalBottomSheet<InvoiceDocument>(
    context: context,
    isScrollControlled: true,
    enableDrag: false,
    backgroundColor: Colors.transparent,
    builder: (ctx) {
      final bottomInset = MediaQuery.of(ctx).viewInsets.bottom;
      return Padding(
        padding: EdgeInsets.only(bottom: bottomInset),
        child: FractionallySizedBox(
          heightFactor: 0.86,
          child: InvoiceEditSheet(
            title: title,
            document: document,
            schema: schema,
            existingDocuments: existingDocuments,
            isExistingDocument: isExistingDocument,
            enableFivePercentTaxFallback: enableFivePercentTaxFallback,
            readOnly: readOnly,
            defaultPickerDate: defaultPickerDate,
            dateFormat: dateFormat,
            showNavigationActions: showNavigationActions,
            hasPrevious: hasPrevious,
            hasNext: hasNext,
            onPrevious: onPrevious == null
                ? null
                : (updated) async {
                    Navigator.of(ctx).pop();
                    await onPrevious(updated);
                  },
            onConfirmAndNext: onConfirmAndNext == null
                ? null
                : (updated) async {
                    Navigator.of(ctx).pop();
                    await onConfirmAndNext(updated);
                  },
            onNext: onNext == null
                ? null
                : (updated) async {
                    Navigator.of(ctx).pop();
                    await onNext(updated);
                  },
            onSaved: (updated) => Navigator.of(ctx).pop(updated),
            onCancel: () => Navigator.of(ctx).pop(),
          ),
        ),
      );
    },
  );
}

/// Compact 2-column invoice edit form strictly aligned to
/// `apps/007-Invox/docs/design/invox-wireframe-prototype.html` (Issue #351).
class InvoiceEditSheet extends StatefulWidget {
  const InvoiceEditSheet({
    super.key,
    required this.title,
    required this.document,
    required this.schema,
    this.existingDocuments = const [],
    this.isExistingDocument = false,
    this.enableFivePercentTaxFallback = false,
    this.readOnly = false,
    this.defaultPickerDate,
    this.dateFormat = InvoiceDateFormat.isoDash,
    this.showNavigationActions = false,
    this.hasPrevious = false,
    this.hasNext = false,
    this.onPrevious,
    this.onConfirmAndNext,
    this.onNext,
    this.onSaved,
    required this.onCancel,
  });

  final String title;
  final InvoiceDocument document;
  final FieldSchema schema;
  final List<InvoiceDocument> existingDocuments;
  final bool isExistingDocument;
  final bool enableFivePercentTaxFallback;
  final bool readOnly;
  final DateTime? defaultPickerDate;
  final InvoiceDateFormat dateFormat;
  final bool showNavigationActions;
  final bool hasPrevious;
  final bool hasNext;
  final Future<void> Function(InvoiceDocument updated)? onPrevious;
  final Future<void> Function(InvoiceDocument updated)? onConfirmAndNext;
  final Future<void> Function(InvoiceDocument updated)? onNext;
  final ValueChanged<InvoiceDocument>? onSaved;
  final VoidCallback onCancel;

  @override
  State<InvoiceEditSheet> createState() => _InvoiceEditSheetState();
}

class _InvoiceEditSheetState extends State<InvoiceEditSheet> {
  static const DuplicateInvoiceDetector _duplicateDetector =
      DuplicateInvoiceDetector();

  late final List<FieldDefinition> _orderedEnabledFields;
  late final Map<String, TextEditingController> _controllers;
  late final Map<String, FocusNode> _focusNodes;
  final TransformationController _previewTransformController =
      TransformationController();
  late String _dateValue;
  bool _hasInputFocus = false;
  bool _noteExpanded = false;
  bool _isAutoUpdatingTax = false;
  bool _isSaving = false;
  String _lastTotalForTaxCalc = '';
  MethodChannel? _previewLiveTextChannel;
  bool _previewAssignDialogOpen = false;

  bool _wheelPickerOpen = false;
  late int _wheelYear;
  late int _wheelMonth;
  late int _wheelDay;

  @override
  void initState() {
    super.initState();
    _orderedEnabledFields = _orderFieldsForCompactForm(widget.schema);
    final initialValues = widget.document.toFieldValueMap(
      dateFormat: widget.dateFormat,
    );

    _dateValue = initialValues[StandardFieldKeys.date] ?? '';
    _controllers = <String, TextEditingController>{};
    _focusNodes = <String, FocusNode>{};
    for (final field in _orderedEnabledFields) {
      if (field.key == StandardFieldKeys.date) continue;
      final raw = initialValues[field.key];
      final initial = (raw != null && raw.isNotEmpty)
          ? raw
          : (field.defaultValue ?? '');
      final controller = TextEditingController(text: initial);
      if (field.key == StandardFieldKeys.total) {
        controller.addListener(_onTotalFieldChanged);
      }
      _controllers[field.key] = controller;

      final focusNode = FocusNode();
      focusNode.addListener(_onInputFocusChanged);
      _focusNodes[field.key] = focusNode;
    }

    final parsed = _parseDateOrDefault(_dateValue);
    _wheelYear = parsed.year;
    _wheelMonth = parsed.month;
    _wheelDay = parsed.day;
    _noteExpanded =
        (_controllers[StandardFieldKeys.note]?.text.trim().isNotEmpty ?? false);

    _lastTotalForTaxCalc =
        _controllers[StandardFieldKeys.total]?.text.trim() ?? '';
    if (!widget.readOnly && widget.enableFivePercentTaxFallback) {
      final subEmpty =
          (_controllers[StandardFieldKeys.subtotal]?.text.trim().isEmpty ??
              true);
      final taxEmpty =
          (_controllers[StandardFieldKeys.tax]?.text.trim().isEmpty ?? true);
      if (subEmpty && taxEmpty && _lastTotalForTaxCalc.isNotEmpty) {
        _applyFivePercentTaxReverse(_lastTotalForTaxCalc);
      }
    }
  }

  @override
  void dispose() {
    _previewLiveTextChannel?.setMethodCallHandler(null);
    _previewTransformController.dispose();
    for (final node in _focusNodes.values) {
      node.removeListener(_onInputFocusChanged);
      node.dispose();
    }
    for (final entry in _controllers.entries) {
      if (entry.key == StandardFieldKeys.total) {
        entry.value.removeListener(_onTotalFieldChanged);
      }
      entry.value.dispose();
    }
    super.dispose();
  }

  void _onInputFocusChanged() {
    if (!mounted) return;
    final hasAny = _focusNodes.values.any((n) => n.hasFocus);
    if (hasAny != _hasInputFocus) {
      setState(() => _hasInputFocus = hasAny);
    }
  }

  void _dismissKeyboard() {
    FocusScope.of(context).unfocus();
  }

  void _applyFivePercentTaxReverse(String rawTotal) {
    final digits = rawTotal.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.isEmpty) {
      _isAutoUpdatingTax = true;
      try {
        _controllers[StandardFieldKeys.subtotal]?.text = '';
        _controllers[StandardFieldKeys.tax]?.text = '';
      } finally {
        _isAutoUpdatingTax = false;
      }
      return;
    }
    final totalAmount = int.tryParse(digits);
    if (totalAmount == null || totalAmount <= 0) return;

    final preTax = (totalAmount / 1.05).round();
    final tax = totalAmount - preTax;

    _isAutoUpdatingTax = true;
    try {
      _controllers[StandardFieldKeys.subtotal]?.text = '$preTax';
      _controllers[StandardFieldKeys.tax]?.text = '$tax';
    } finally {
      _isAutoUpdatingTax = false;
    }
  }

  void _onTotalFieldChanged() {
    if (!mounted || _isAutoUpdatingTax || !widget.enableFivePercentTaxFallback) {
      return;
    }
    final currentTotal =
        _controllers[StandardFieldKeys.total]?.text.trim() ?? '';
    if (currentTotal != _lastTotalForTaxCalc) {
      _lastTotalForTaxCalc = currentTotal;
      _applyFivePercentTaxReverse(currentTotal);
    }
  }

  DateTime _parseDateOrDefault(String raw) {
    return InvoiceDateFormat.tryParse(raw) ??
        widget.defaultPickerDate ??
        DateTime.now();
  }

  static int _daysInMonth(int year, int month) {
    return DateTime(year, month + 1, 0).day;
  }

  String _formatDate(int year, int month, int day) {
    return widget.dateFormat.format(DateTime(year, month, day));
  }

  /// Orders enabled fields per the compact form layout:
  /// 賣方名稱 (full) -> 日期 | 類別 -> 發票號碼 | 賣方統編 ->
  /// 未稅金額 | 稅額 | 總計金額 (3-column row) -> 備註 (collapsible) -> remaining enabled fields.
  static List<FieldDefinition> _orderFieldsForCompactForm(FieldSchema schema) {
    final enabled = schema.enabledFields;
    const priorityByKey = <String, int>{
      StandardFieldKeys.sellerName: 0,
      StandardFieldKeys.date: 1,
      'category': 2,
      StandardFieldKeys.invoiceNo: 3,
      StandardFieldKeys.sellerTaxId: 4,
      StandardFieldKeys.subtotal: 5,
      StandardFieldKeys.tax: 6,
      StandardFieldKeys.total: 7,
      StandardFieldKeys.note: 8,
    };

    int priorityOf(FieldDefinition field, int originalIndex) {
      if (priorityByKey.containsKey(field.key)) {
        return priorityByKey[field.key]!;
      }
      if (field.isCustom && field.label.trim() == '類別') {
        return 2;
      }
      return 100 + originalIndex;
    }

    final indexed = <(FieldDefinition, int, int)>[
      for (var i = 0; i < enabled.length; i++)
        (enabled[i], priorityOf(enabled[i], i), i),
    ];
    indexed.sort((a, b) {
      final cmp = a.$2.compareTo(b.$2);
      return cmp != 0 ? cmp : a.$3.compareTo(b.$3);
    });
    return [for (final item in indexed) item.$1];
  }

  static bool _isAmountField(FieldDefinition field) {
    return field.key == StandardFieldKeys.subtotal ||
        field.key == StandardFieldKeys.tax ||
        field.key == StandardFieldKeys.total;
  }

  static bool _isShortField(FieldDefinition field) {
    return switch (field.key) {
      StandardFieldKeys.sellerName ||
      StandardFieldKeys.note ||
      StandardFieldKeys.itemSummary => false,
      _ => true,
    };
  }

  DuplicateCheckResult get _duplicateResult {
    final currentInvoiceNo =
        _controllers[StandardFieldKeys.invoiceNo]?.text ??
        widget.document.invoiceNo;
    return _duplicateDetector.checkInDocuments(
      widget.existingDocuments,
      currentInvoiceNo,
      excludeDocumentId: widget.isExistingDocument ? widget.document.id : null,
    );
  }

  void _openWheelDatePicker() {
    FocusScope.of(context).unfocus();
    final parsed = _parseDateOrDefault(_dateValue);
    setState(() {
      _wheelYear = parsed.year;
      _wheelMonth = parsed.month;
      _wheelDay = parsed.day;
      _wheelPickerOpen = true;
    });
  }

  void _confirmWheelDate() {
    final maxDay = _daysInMonth(_wheelYear, _wheelMonth);
    final clampedDay = _wheelDay.clamp(1, maxDay);
    setState(() {
      _wheelDay = clampedDay;
      _dateValue = _formatDate(_wheelYear, _wheelMonth, clampedDay);
      _wheelPickerOpen = false;
    });
  }

  InvoiceDocument _buildUpdatedDocument() {
    String readStandard(String key, String fallback) {
      if (key == StandardFieldKeys.date) {
        return _dateValue.trim();
      }
      final ctrl = _controllers[key];
      return ctrl != null ? ctrl.text.trim() : fallback;
    }

    final updatedCustom = Map<String, String>.of(widget.document.customFields);
    for (final field in _orderedEnabledFields) {
      if (field.isCustom) {
        final ctrl = _controllers[field.key];
        if (ctrl != null) {
          updatedCustom[field.key] = ctrl.text.trim();
        }
      }
    }

    return widget.document.copyWith(
      invoiceNo: InvoiceFieldNormalizer.normalizeInvoiceNo(
        readStandard(
          StandardFieldKeys.invoiceNo,
          widget.document.invoiceNo,
        ),
      ),
      date: readStandard(StandardFieldKeys.date, widget.document.date),
      sellerName: readStandard(
        StandardFieldKeys.sellerName,
        widget.document.sellerName,
      ),
      sellerTaxId: InvoiceFieldNormalizer.normalizeTaxId(
        readStandard(
          StandardFieldKeys.sellerTaxId,
          widget.document.sellerTaxId,
        ),
      ),
      buyerTaxId: InvoiceFieldNormalizer.normalizeTaxId(
        readStandard(
          StandardFieldKeys.buyerTaxId,
          widget.document.buyerTaxId,
        ),
      ),
      subtotal: InvoiceFieldNormalizer.normalizeAmount(
        readStandard(
          StandardFieldKeys.subtotal,
          widget.document.subtotal,
        ),
      ),
      tax: InvoiceFieldNormalizer.normalizeAmount(
        readStandard(StandardFieldKeys.tax, widget.document.tax),
      ),
      total: InvoiceFieldNormalizer.normalizeAmount(
        readStandard(StandardFieldKeys.total, widget.document.total),
      ),
      invoiceType: readStandard(
        StandardFieldKeys.invoiceType,
        widget.document.invoiceType,
      ),
      itemSummary: readStandard(
        StandardFieldKeys.itemSummary,
        widget.document.itemSummary,
      ),
      note: readStandard(StandardFieldKeys.note, widget.document.note),
      customFields: updatedCustom,
    );
  }

  Future<void> _handleNavigationAction(
    Future<void> Function(InvoiceDocument updated)? callback, {
    bool confirmVerify = false,
  }) async {
    if (callback == null) return;
    var updated = _buildUpdatedDocument();
    if (confirmVerify) {
      final fieldValues = updated.toFieldValueMap();
      final missingLabels = <String>[
        for (final field in _orderedEnabledFields)
          if (field.required && (fieldValues[field.key] ?? '').trim().isEmpty)
            field.label,
      ];
      if (missingLabels.isNotEmpty) {
        final proceed = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            backgroundColor: InvoxTheme.surface,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
            ),
            title: const Text(
              '尚有必要欄位未填寫',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
            ),
            content: Text(
              '缺少：${missingLabels.join('、')}。\n確定仍要核可此發票嗎？',
              style: const TextStyle(fontSize: 13),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: const Text('取消'),
              ),
              FilledButton(
                key: const Key('edit-missing-req-confirm-btn'),
                onPressed: () => Navigator.of(ctx).pop(true),
                style: FilledButton.styleFrom(
                  backgroundColor: InvoxTheme.inkPrimary,
                  foregroundColor: InvoxTheme.surface,
                ),
                child: const Text('仍要確認'),
              ),
            ],
          ),
        );
        if (proceed != true || !mounted) return;
      }
      updated = updated.copyWith(verified: true);
    }
    await callback(updated);
  }

  Future<void> _handleSave() async {
    if (widget.readOnly || _isSaving) return;
    _isSaving = true;
    try {
      final dup = _duplicateResult;
      final updated = _buildUpdatedDocument();
      if (dup.isDuplicate) {
        final override = await showDuplicateInvoiceDialog(
          context,
          invoiceNo: updated.invoiceNo,
          matchingDocument: dup.matchingDocument,
        );
        if (!override || !mounted) return;
      }
      widget.onSaved?.call(updated);
    } finally {
      _isSaving = false;
    }
  }

  List<Widget> _buildFormRows() {
    final rows = <Widget>[];
    var i = 0;
    while (i < _orderedEnabledFields.length) {
      final current = _orderedEnabledFields[i];
      var rowContainsDate = false;

      if (_isAmountField(current)) {
        // Place 未稅金額 | 稅額 | 總計金額 side-by-side on the same row.
        final amountGroup = <FieldDefinition>[current];
        var j = i + 1;
        while (j < _orderedEnabledFields.length &&
            _isAmountField(_orderedEnabledFields[j])) {
          amountGroup.add(_orderedEnabledFields[j]);
          j++;
        }
        rows.add(
          Row(
            key: const Key('edit-amounts-row'),
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (var k = 0; k < amountGroup.length; k++) ...[
                if (k > 0) const SizedBox(width: 8),
                Expanded(child: _buildFieldCell(amountGroup[k])),
              ],
            ],
          ),
        );
        i = j;
      } else if (!_isShortField(current)) {
        rows.add(_buildFieldCell(current));
        i += 1;
      } else if (i + 1 < _orderedEnabledFields.length &&
          _isShortField(_orderedEnabledFields[i + 1]) &&
          !_isAmountField(_orderedEnabledFields[i + 1])) {
        final next = _orderedEnabledFields[i + 1];
        rowContainsDate =
            current.key == StandardFieldKeys.date ||
            next.key == StandardFieldKeys.date;
        rows.add(
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: _buildFieldCell(current)),
              const SizedBox(width: 10),
              Expanded(child: _buildFieldCell(next)),
            ],
          ),
        );
        i += 2;
      } else {
        rowContainsDate = current.key == StandardFieldKeys.date;
        rows.add(
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: _buildFieldCell(current)),
              const SizedBox(width: 10),
              const Expanded(child: SizedBox.shrink()),
            ],
          ),
        );
        i += 1;
      }

      // Attach wheel date picker directly underneath the 日期 row when open.
      if (rowContainsDate && _wheelPickerOpen) {
        rows.add(const SizedBox(height: 8));
        rows.add(
          _WheelDatePickerDrawer(
            year: _wheelYear,
            month: _wheelMonth,
            day: _wheelDay,
            dateFormat: widget.dateFormat,
            onChanged: (y, m, d) {
              setState(() {
                _wheelYear = y;
                _wheelMonth = m;
                _wheelDay = d;
              });
            },
            onDone: _confirmWheelDate,
          ),
        );
      }

      if (i < _orderedEnabledFields.length) {
        rows.add(const SizedBox(height: 10));
      }
    }
    return rows;
  }

  Widget _buildFieldCell(FieldDefinition field) {
    if (field.key == StandardFieldKeys.date) {
      return _buildDateField(field);
    }

    if (field.key == StandardFieldKeys.note && !_noteExpanded) {
      if (widget.readOnly) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              field.label,
              style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: InvoxTheme.inkSecondary,
              ),
            ),
            const SizedBox(height: 4),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: InvoxTheme.background,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: InvoxTheme.border),
              ),
              child: const Text(
                '—',
                style: TextStyle(fontSize: 12, color: InvoxTheme.inkMuted),
              ),
            ),
          ],
        );
      }
      return Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            field.label,
            style: const TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w600,
              color: InvoxTheme.inkSecondary,
            ),
          ),
          InkWell(
            key: const Key('edit-note-expand-btn'),
            onTap: () {
              setState(() => _noteExpanded = true);
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (mounted) {
                  _focusNodes[StandardFieldKeys.note]?.requestFocus();
                }
              });
            },
            borderRadius: BorderRadius.circular(8),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              decoration: BoxDecoration(
                color: InvoxTheme.background,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: InvoxTheme.border),
              ),
              child: const Icon(
                Icons.add,
                size: 16,
                color: InvoxTheme.inkPrimary,
              ),
            ),
          ),
        ],
      );
    }

    final controller = _controllers[field.key]!;
    final isNumeric =
        field.key == StandardFieldKeys.total ||
        field.key == StandardFieldKeys.subtotal ||
        field.key == StandardFieldKeys.tax ||
        field.key == StandardFieldKeys.sellerTaxId ||
        field.key == StandardFieldKeys.buyerTaxId;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        ValueListenableBuilder<TextEditingValue>(
          valueListenable: controller,
          builder: (context, value, _) {
            final isEmpty = value.text.trim().isEmpty;
            final showRequiredWarning =
                !widget.readOnly && field.required && isEmpty;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          field.label,
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            color: InvoxTheme.inkSecondary,
                          ),
                        ),
                        if (field.required)
                          const Text(
                            ' *',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFFDC2626),
                            ),
                          ),
                      ],
                    ),
                    if (showRequiredWarning)
                      const Text(
                        '待填',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w600,
                          color: Color(0xFFEA580C),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 4),
                TextField(
                  key: Key('edit-field-${field.key}'),
                  controller: controller,
                  focusNode: _focusNodes[field.key],
                  readOnly: widget.readOnly,
                  canRequestFocus: !widget.readOnly,
                  showCursor: !widget.readOnly,
                  inputFormatters: InvoiceFieldFormatters.forFieldKey(
                    field.key,
                  ),
                  keyboardType:
                      isNumeric ? TextInputType.number : TextInputType.text,
                  textInputAction: TextInputAction.done,
                  onSubmitted:
                      widget.readOnly ? null : (_) => _dismissKeyboard(),
                  onTapOutside:
                      widget.readOnly ? null : (_) => _dismissKeyboard(),
                  style: TextStyle(
                    fontSize: 12,
                    color: InvoxTheme.inkPrimary,
                    fontFamily:
                        field.key == StandardFieldKeys.invoiceNo || isNumeric
                        ? 'monospace'
                        : null,
                  ),
                  decoration: InputDecoration(
                    isDense: true,
                    filled: true,
                    fillColor: widget.readOnly
                        ? InvoxTheme.background
                        : (showRequiredWarning
                              ? kEmptyFieldBackground
                              : InvoxTheme.surface),
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(8),
                      borderSide: BorderSide(
                        color: showRequiredWarning
                            ? kEmptyFieldBorder
                            : InvoxTheme.border,
                      ),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(8),
                      borderSide: BorderSide(
                        color: showRequiredWarning
                            ? kEmptyFieldBorder
                            : InvoxTheme.border,
                      ),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(8),
                      borderSide: BorderSide(
                        color: widget.readOnly
                            ? InvoxTheme.border
                            : InvoxTheme.inkPrimary,
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ],
    );
  }

  Widget _buildDateField(FieldDefinition field) {
    final isEmpty = _dateValue.trim().isEmpty;
    final showRequiredWarning = !widget.readOnly && field.required && isEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  field.label,
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: InvoxTheme.inkSecondary,
                  ),
                ),
                if (field.required)
                  const Text(
                    ' *',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFFDC2626),
                    ),
                  ),
              ],
            ),
            if (showRequiredWarning)
              const Text(
                '待填',
                style: TextStyle(
                  fontSize: 10,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFFEA580C),
                ),
              ),
          ],
        ),
        const SizedBox(height: 4),
        InkWell(
          key: const Key('edit-field-date'),
          onTap: widget.readOnly ? null : _openWheelDatePicker,
          borderRadius: BorderRadius.circular(8),
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              color: widget.readOnly
                  ? InvoxTheme.background
                  : (showRequiredWarning
                        ? kEmptyFieldBackground
                        : InvoxTheme.surface),
              borderRadius: BorderRadius.circular(8),
              border: Border.all(
                color: showRequiredWarning
                    ? kEmptyFieldBorder
                    : InvoxTheme.border,
              ),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  isEmpty ? (widget.readOnly ? '—' : '選擇日期') : _dateValue,
                  style: TextStyle(
                    fontSize: 12,
                    fontFamily: 'monospace',
                    color: isEmpty ? InvoxTheme.inkMuted : InvoxTheme.inkPrimary,
                  ),
                ),
                if (!widget.readOnly)
                  const Text(
                    '▾',
                    style: TextStyle(fontSize: 10, color: InvoxTheme.inkMuted),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildDuplicateBanner(DuplicateCheckResult dup) {
    final matching = dup.matchingDocument;
    final subtext = matching != null && matching.sellerName.isNotEmpty
        ? '此發票號碼已存在於目前批次中（${matching.sellerName} · \$${matching.total}），請確認是否為重複掃描。'
        : '此發票號碼已存在於目前批次中，請確認是否為重複掃描。';

    return Container(
      key: const Key('edit-duplicate-warning-banner'),
      margin: const EdgeInsets.only(top: 10),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: kDuplicateBannerBackground,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: kDuplicateBannerBorder),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(
            padding: EdgeInsets.only(top: 1),
            child: Icon(
              Icons.warning_amber_rounded,
              size: 16,
              color: Color(0xFFD97706),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  '偵測到重複發票號碼',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: kDuplicateBannerInk,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  subtext,
                  style: const TextStyle(
                    fontSize: 11,
                    color: kDuplicateBannerSubInk,
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  void _onPreviewLiveTextCreated(int viewId) {
    _previewLiveTextChannel?.setMethodCallHandler(null);
    final channel = MethodChannel('com.invox.livetext/methods/$viewId');
    channel.setMethodCallHandler(_handlePreviewLiveTextCall);
    _previewLiveTextChannel = channel;
  }

  Future<void> _handlePreviewLiveTextCall(MethodCall call) async {
    if (!mounted || widget.readOnly) return;
    if (call.method == 'onSelectedTextTapped') {
      final args = call.arguments as Map<Object?, Object?>?;
      final text = (args?['selectedText'] as String?)?.trim() ?? '';
      if (text.isNotEmpty) {
        unawaited(_showPreviewFieldAssignDialog(text));
      }
    }
  }

  Future<bool> _showPreviewFieldAssignDialog(
    String selectedText, {
    bool clearInlineSelection = true,
  }) async {
    if (_previewAssignDialogOpen || !mounted) return false;
    final trimmed = selectedText.trim();
    if (trimmed.isEmpty) return false;

    _previewAssignDialogOpen = true;
    try {
      final result = await showDialog<(FieldDefinition, String)>(
        context: context,
        barrierDismissible: true,
        builder: (ctx) => _EditPreviewFieldAssignDialog(
          initialText: trimmed,
          fields: _orderedEnabledFields,
        ),
      );

      if (result != null && result.$2.trim().isNotEmpty && mounted) {
        final chosen = result.$1;
        final editedText = result.$2.trim();
        setState(() {
          if (chosen.key == StandardFieldKeys.date) {
            _dateValue = editedText;
          } else {
            if (chosen.key == StandardFieldKeys.note) {
              _noteExpanded = true;
            }
            _controllers[chosen.key]?.text = editedText;
          }
        });
        if (clearInlineSelection) {
          unawaited(
            _previewLiveTextChannel?.invokeMethod<void>('clearSelection'),
          );
        }
        return true;
      }
      return false;
    } finally {
      _previewAssignDialogOpen = false;
    }
  }

  Future<void> _openExpandedPhotoPreview() async {
    _dismissKeyboard();
    await showDialog<void>(
      context: context,
      useSafeArea: false,
      barrierColor: const Color(0xF00F172A),
      builder: (ctx) => _ExpandedPhotoPreviewDialog(
        document: widget.document,
        onSelectedTextTapped: widget.readOnly
            ? (_) async => false
            : (text) => _showPreviewFieldAssignDialog(
                text,
                clearInlineSelection: false,
              ),
      ),
    );
  }

  Widget _buildInvoicePhotoPreview() {
    final doc = widget.document;
    final useNativeLiveText = defaultTargetPlatform == TargetPlatform.iOS;

    Widget? previewChild;
    if (useNativeLiveText && doc.hasLocalImage) {
      final creationParams = <String, Object?>{
        if (doc.imageBytes != null && doc.imageBytes!.isNotEmpty)
          'bytes': doc.imageBytes,
        if (doc.imagePath != null && doc.imagePath!.isNotEmpty)
          'path': doc.imagePath,
      };
      previewChild = UiKitView(
        key: ValueKey('edit-native-livetext-${doc.id}'),
        viewType: 'com.invox.livetext/view',
        creationParams: creationParams,
        creationParamsCodec: const StandardMessageCodec(),
        onPlatformViewCreated: _onPreviewLiveTextCreated,
        gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
          Factory<EagerGestureRecognizer>(() => EagerGestureRecognizer()),
        },
      );
    } else {
      Widget? img;
      final bytes = doc.imageBytes;
      if (bytes != null && bytes.isNotEmpty) {
        img = Image.memory(
          bytes,
          fit: BoxFit.contain,
          gaplessPlayback: true,
          errorBuilder: (_, _, _) => const Center(
            child: Text(
              '無法載入發票預覽',
              style: TextStyle(fontSize: 11, color: Color(0xFF94A3B8)),
            ),
          ),
        );
      } else if (doc.imagePath != null && doc.imagePath!.isNotEmpty) {
        img = Image.file(
          File(doc.imagePath!),
          fit: BoxFit.contain,
          gaplessPlayback: true,
          errorBuilder: (_, _, _) => const Center(
            child: Text(
              '無法載入發票預覽',
              style: TextStyle(fontSize: 11, color: Color(0xFF94A3B8)),
            ),
          ),
        );
      }
      if (img != null) {
        previewChild = InteractiveViewer(
          key: const Key('edit-invoice-photo-viewer'),
          transformationController: _previewTransformController,
          minScale: 1.0,
          maxScale: 4.0,
          boundaryMargin: const EdgeInsets.all(48),
          child: Center(child: img),
        );
      }
    }
    if (previewChild == null) return const SizedBox.shrink();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 12),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              widget.readOnly
                  ? '發票預覽（可縮放、拖曳）'
                  : '發票預覽（可縮放、拖曳與長按選字）',
              style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: InvoxTheme.inkSecondary,
              ),
            ),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                InkWell(
                  key: const Key('edit-photo-reset-btn'),
                  onTap: () {
                    if (_previewLiveTextChannel != null) {
                      unawaited(
                        _previewLiveTextChannel!.invokeMethod<void>('resetFit'),
                      );
                    } else {
                      _previewTransformController.value = Matrix4.identity();
                    }
                  },
                  borderRadius: BorderRadius.circular(6),
                  child: const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.fit_screen_outlined,
                          size: 13,
                          color: InvoxTheme.inkSecondary,
                        ),
                        SizedBox(width: 3),
                        Text(
                          '歸位',
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            color: InvoxTheme.inkSecondary,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                InkWell(
                  key: const Key('edit-photo-expand-btn'),
                  onTap: _openExpandedPhotoPreview,
                  borderRadius: BorderRadius.circular(6),
                  child: const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                    child: Icon(
                      Icons.open_in_full_rounded,
                      size: 14,
                      color: InvoxTheme.inkSecondary,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
        const SizedBox(height: 6),
        Container(
          key: const Key('edit-invoice-photo-preview'),
          height: 240,
          decoration: BoxDecoration(
            color: const Color(0xFF1E293B),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: InvoxTheme.border),
          ),
          clipBehavior: Clip.antiAlias,
          child: previewChild,
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final invoiceNoController = _controllers[StandardFieldKeys.invoiceNo];
    final keyboardVisible =
        MediaQuery.viewInsetsOf(context).bottom > 0 || _hasInputFocus;

    return Container(
          decoration: const BoxDecoration(
            color: InvoxTheme.surface,
            borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
          ),
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
          child: SafeArea(
            top: false,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Header
                Container(
                  padding: const EdgeInsets.only(bottom: 10),
                  decoration: const BoxDecoration(
                    border: Border(bottom: BorderSide(color: InvoxTheme.border)),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        widget.title,
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: InvoxTheme.inkPrimary,
                        ),
                      ),
                      TextButton(
                        key: const Key('edit-form-cancel-btn'),
                        onPressed: widget.onCancel,
                        style: TextButton.styleFrom(
                          foregroundColor: InvoxTheme.inkSecondary,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 4,
                          ),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        child: Text(
                          widget.readOnly ? '關閉' : '取消',
                          style: const TextStyle(fontSize: 12),
                        ),
                      ),
                    ],
                  ),
                ),

                // Duplicate warning banner (scoped rebuild to invoiceNo changes)
                if (!widget.readOnly && invoiceNoController != null)
                  ValueListenableBuilder<TextEditingValue>(
                    valueListenable: invoiceNoController,
                    builder: (context, _, _) {
                      final dup = _duplicateResult;
                      if (!dup.isDuplicate) return const SizedBox.shrink();
                      return _buildDuplicateBanner(dup);
                    },
                  )
                else if (!widget.readOnly && _duplicateResult.isDuplicate)
                  _buildDuplicateBanner(_duplicateResult),

                // Compact form fields + zoomable invoice photo preview below 備註
                Expanded(
                  child: SingleChildScrollView(
                    keyboardDismissBehavior:
                        ScrollViewKeyboardDismissBehavior.onDrag,
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        ..._buildFormRows(),
                        if (widget.document.hasLocalImage)
                          _buildInvoicePhotoPreview(),
                      ],
                    ),
                  ),
                ),

                if (!widget.readOnly) ...[
                  // Bottom action: show ONLY 【完成】 while keyboard is open,
                  // and 【儲存】 at the very bottom once keyboard is dismissed.
                  const SizedBox(height: 10),
                  if (keyboardVisible)
                    OutlinedButton.icon(
                      key: const Key('edit-keyboard-done-bottom-btn'),
                      onPressed: _dismissKeyboard,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: InvoxTheme.inkPrimary,
                        side: const BorderSide(color: InvoxTheme.border),
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      icon: const Icon(
                        Icons.keyboard_hide_outlined,
                        size: 16,
                      ),
                      label: const Text(
                        '完成',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    )
                  else if (widget.showNavigationActions)
                    Row(
                      children: [
                        OutlinedButton(
                          key: const Key('edit-prev-doc-btn'),
                          onPressed: widget.hasPrevious
                              ? () => _handleNavigationAction(widget.onPrevious)
                              : null,
                          style: OutlinedButton.styleFrom(
                            foregroundColor: InvoxTheme.inkPrimary,
                            side: const BorderSide(color: InvoxTheme.border),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 12,
                            ),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                          ),
                          child: const Text(
                            '‹ 上一張',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: FilledButton(
                            key: const Key('edit-confirm-next-btn'),
                            onPressed: () => _handleNavigationAction(
                              widget.onConfirmAndNext,
                              confirmVerify: true,
                            ),
                            style: FilledButton.styleFrom(
                              backgroundColor: InvoxTheme.inkPrimary,
                              foregroundColor: InvoxTheme.surface,
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                            child: const Text(
                              '確認並下一張 ✓',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        OutlinedButton(
                          key: const Key('edit-next-doc-btn'),
                          onPressed: widget.hasNext
                              ? () => _handleNavigationAction(widget.onNext)
                              : null,
                          style: OutlinedButton.styleFrom(
                            foregroundColor: InvoxTheme.inkPrimary,
                            side: const BorderSide(color: InvoxTheme.border),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 12,
                            ),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                          ),
                          child: const Text(
                            '下一張 ›',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    )
                  else
                    FilledButton(
                      key: const Key('edit-form-save-btn'),
                      onPressed: _handleSave,
                      style: FilledButton.styleFrom(
                        backgroundColor: InvoxTheme.inkPrimary,
                        foregroundColor: InvoxTheme.surface,
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      child: const Text(
                        '儲存',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                ],
              ],
            ),
          ),
        );
  }
}

class _WheelDatePickerDrawer extends StatefulWidget {
  const _WheelDatePickerDrawer({
    required this.year,
    required this.month,
    required this.day,
    this.dateFormat = InvoiceDateFormat.isoDash,
    required this.onChanged,
    required this.onDone,
  });

  final int year;
  final int month;
  final int day;
  final InvoiceDateFormat dateFormat;
  final void Function(int year, int month, int day) onChanged;
  final VoidCallback onDone;

  @override
  State<_WheelDatePickerDrawer> createState() => _WheelDatePickerDrawerState();
}

class _WheelDatePickerDrawerState extends State<_WheelDatePickerDrawer> {
  static const double _itemExtent = 32.0;

  late final List<int> _years;
  late final FixedExtentScrollController _yearController;
  late final FixedExtentScrollController _monthController;
  late final FixedExtentScrollController _dayController;

  late int _selectedYear;
  late int _selectedMonth;
  late int _selectedDay;

  @override
  void initState() {
    super.initState();
    final minYear = widget.year < 2020 ? widget.year : 2020;
    final maxYear = widget.year > 2030 ? widget.year : 2030;
    _years = [for (var y = minYear; y <= maxYear; y++) y];

    _selectedYear = widget.year;
    _selectedMonth = widget.month.clamp(1, 12);
    final maxDay = DateTime(_selectedYear, _selectedMonth + 1, 0).day;
    _selectedDay = widget.day.clamp(1, maxDay);

    _yearController = FixedExtentScrollController(
      initialItem: _years.indexOf(_selectedYear).clamp(0, _years.length - 1),
    );
    _monthController = FixedExtentScrollController(
      initialItem: _selectedMonth - 1,
    );
    _dayController = FixedExtentScrollController(
      initialItem: _selectedDay - 1,
    );
  }

  @override
  void dispose() {
    _yearController.dispose();
    _monthController.dispose();
    _dayController.dispose();
    super.dispose();
  }

  int get _daysInSelectedMonth =>
      DateTime(_selectedYear, _selectedMonth + 1, 0).day;

  bool get _isRoc =>
      widget.dateFormat == InvoiceDateFormat.rocSlash ||
      widget.dateFormat == InvoiceDateFormat.rocDash;

  void _updateSelection({int? year, int? month, int? day}) {
    final nextYear = year ?? _selectedYear;
    final nextMonth = month ?? _selectedMonth;
    final maxDay = DateTime(nextYear, nextMonth + 1, 0).day;
    final rawDay = day ?? _selectedDay;
    final nextDay = rawDay.clamp(1, maxDay);
    final dayClamped = nextDay != rawDay;

    setState(() {
      _selectedYear = nextYear;
      _selectedMonth = nextMonth;
      _selectedDay = nextDay;
    });
    if (dayClamped) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _dayController.hasClients) {
          _dayController.jumpToItem(nextDay - 1);
        }
      });
    }
    widget.onChanged(nextYear, nextMonth, nextDay);
  }

  Widget _buildWheelColumn({
    required Key wheelKey,
    required FixedExtentScrollController controller,
    required int itemCount,
    required String Function(int index) labelBuilder,
    required int selectedIndex,
    required ValueChanged<int> onSelectedItemChanged,
  }) {
    return ListWheelScrollView.useDelegate(
      key: wheelKey,
      controller: controller,
      itemExtent: _itemExtent,
      physics: const FixedExtentScrollPhysics(),
      diameterRatio: 1.6,
      onSelectedItemChanged: onSelectedItemChanged,
      childDelegate: ListWheelChildBuilderDelegate(
        childCount: itemCount,
        builder: (context, index) {
          final selected = index == selectedIndex;
          return Center(
            child: Text(
              labelBuilder(index),
              style: TextStyle(
                fontSize: 12,
                fontFamily: 'monospace',
                fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                color: selected ? InvoxTheme.inkPrimary : InvoxTheme.inkMuted,
              ),
            ),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final dayCount = _daysInSelectedMonth;

    return Container(
      key: const Key('wheel-date-picker-drawer'),
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
      decoration: BoxDecoration(
        color: InvoxTheme.background,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: InvoxTheme.border),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                _isRoc ? '滾動選取日期（民國年 / 月 / 日）' : '滾動選取日期（西元年 / 月 / 日）',
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: InvoxTheme.inkSecondary,
                ),
              ),
              InkWell(
                key: const Key('wheel-date-picker-done-btn'),
                onTap: widget.onDone,
                borderRadius: BorderRadius.circular(6),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: InvoxTheme.surface,
                    borderRadius: BorderRadius.circular(6),
                    border: Border.all(color: InvoxTheme.border),
                  ),
                  child: const Text(
                    '完成',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: InvoxTheme.inkPrimary,
                    ),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Container(
            height: _itemExtent * 3,
            decoration: BoxDecoration(
              color: InvoxTheme.surface,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: InvoxTheme.border),
            ),
            child: Stack(
              children: [
                // Center selection band
                Positioned(
                  left: 4,
                  right: 4,
                  top: _itemExtent,
                  height: _itemExtent,
                  child: IgnorePointer(
                    child: Container(
                      decoration: BoxDecoration(
                        color: const Color(0x0D0F172A),
                        borderRadius: BorderRadius.circular(8),
                        border: const Border.symmetric(
                          horizontal: BorderSide(color: Color(0xB3CBD5E1)),
                        ),
                      ),
                    ),
                  ),
                ),
                Row(
                  children: [
                    Expanded(
                      child: _buildWheelColumn(
                        wheelKey: const Key('wheel-picker-year'),
                        controller: _yearController,
                        itemCount: _years.length,
                        selectedIndex: _years.indexOf(_selectedYear),
                        labelBuilder: (i) => _isRoc
                            ? '民國 ${_years[i] - 1911}年'
                            : '${_years[i]}年',
                        onSelectedItemChanged: (i) =>
                            _updateSelection(year: _years[i]),
                      ),
                    ),
                    Expanded(
                      child: _buildWheelColumn(
                        wheelKey: const Key('wheel-picker-month'),
                        controller: _monthController,
                        itemCount: 12,
                        selectedIndex: _selectedMonth - 1,
                        labelBuilder: (i) =>
                            '${(i + 1).toString().padLeft(2, '0')}月',
                        onSelectedItemChanged: (i) =>
                            _updateSelection(month: i + 1),
                      ),
                    ),
                    Expanded(
                      child: _buildWheelColumn(
                        wheelKey: const Key('wheel-picker-day'),
                        controller: _dayController,
                        itemCount: dayCount,
                        selectedIndex: _selectedDay - 1,
                        labelBuilder: (i) =>
                            '${(i + 1).toString().padLeft(2, '0')}日',
                        onSelectedItemChanged: (i) =>
                            _updateSelection(day: i + 1),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}


class _EditPreviewFieldAssignDialog extends StatefulWidget {
  const _EditPreviewFieldAssignDialog({
    required this.initialText,
    required this.fields,
  });

  final String initialText;
  final List<FieldDefinition> fields;

  @override
  State<_EditPreviewFieldAssignDialog> createState() =>
      _EditPreviewFieldAssignDialogState();
}

class _EditPreviewFieldAssignDialogState
    extends State<_EditPreviewFieldAssignDialog> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.initialText);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      key: const Key('edit-preview-assign-dialog'),
      backgroundColor: const Color(0xFF0F172A),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: const BorderSide(color: Color(0xFF38BDF8), width: 1.2),
      ),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 320, maxHeight: 460),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 14),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                '指派選取文字至欄位',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  color: Colors.white,
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _controller,
                maxLines: 2,
                minLines: 1,
                textInputAction: TextInputAction.done,
                onTapOutside: (_) => FocusScope.of(context).unfocus(),
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFF38BDF8),
                ),
                decoration: InputDecoration(
                  isDense: true,
                  filled: true,
                  fillColor: const Color(0xFF1E293B),
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 10,
                  ),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(10),
                    borderSide: const BorderSide(color: Color(0xFF475569)),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Flexible(
                child: SingleChildScrollView(
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    alignment: WrapAlignment.center,
                    children: [
                      for (final field in widget.fields)
                        FilledButton(
                          onPressed: () => Navigator.of(
                            context,
                          ).pop((field, _controller.text)),
                          style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFF1E293B),
                            foregroundColor: Colors.white,
                            side: const BorderSide(color: Color(0xFF475569)),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 10,
                            ),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10),
                            ),
                          ),
                          child: Text(
                            field.label,
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}


class _ExpandedPhotoPreviewDialog extends StatefulWidget {
  const _ExpandedPhotoPreviewDialog({
    required this.document,
    required this.onSelectedTextTapped,
  });

  final InvoiceDocument document;
  final Future<bool> Function(String text) onSelectedTextTapped;

  @override
  State<_ExpandedPhotoPreviewDialog> createState() =>
      _ExpandedPhotoPreviewDialogState();
}

class _ExpandedPhotoPreviewDialogState
    extends State<_ExpandedPhotoPreviewDialog> {
  final TransformationController _transformController =
      TransformationController();
  MethodChannel? _liveTextChannel;

  @override
  void dispose() {
    _liveTextChannel?.setMethodCallHandler(null);
    _transformController.dispose();
    super.dispose();
  }

  void _onPlatformViewCreated(int viewId) {
    _liveTextChannel?.setMethodCallHandler(null);
    final channel = MethodChannel('com.invox.livetext/methods/$viewId');
    channel.setMethodCallHandler((call) async {
      if (!mounted) return;
      if (call.method == 'onSelectedTextTapped') {
        final args = call.arguments as Map<Object?, Object?>?;
        final text = (args?['selectedText'] as String?)?.trim() ?? '';
        if (text.isNotEmpty) {
          final assigned = await widget.onSelectedTextTapped(text);
          if (assigned && mounted) {
            unawaited(_liveTextChannel?.invokeMethod<void>('clearSelection'));
          }
        }
      }
    });
    _liveTextChannel = channel;
  }

  Widget _buildPhotoContent() {
    final doc = widget.document;
    if (defaultTargetPlatform == TargetPlatform.iOS && doc.hasLocalImage) {
      final creationParams = <String, Object?>{
        if (doc.imageBytes != null && doc.imageBytes!.isNotEmpty)
          'bytes': doc.imageBytes,
        if (doc.imagePath != null && doc.imagePath!.isNotEmpty)
          'path': doc.imagePath,
      };
      return UiKitView(
        key: ValueKey('edit-expanded-livetext-${doc.id}'),
        viewType: 'com.invox.livetext/view',
        creationParams: creationParams,
        creationParamsCodec: const StandardMessageCodec(),
        onPlatformViewCreated: _onPlatformViewCreated,
      );
    }

    Widget? img;
    final bytes = doc.imageBytes;
    if (bytes != null && bytes.isNotEmpty) {
      img = Image.memory(
        bytes,
        fit: BoxFit.contain,
        gaplessPlayback: true,
        errorBuilder: (_, _, _) => const Center(
          child: Text(
            '無法載入發票預覽',
            style: TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
          ),
        ),
      );
    } else if (doc.imagePath != null && doc.imagePath!.isNotEmpty) {
      img = Image.file(
        File(doc.imagePath!),
        fit: BoxFit.contain,
        gaplessPlayback: true,
        errorBuilder: (_, _, _) => const Center(
          child: Text(
            '無法載入發票預覽',
            style: TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
          ),
        ),
      );
    }

    return InteractiveViewer(
      transformationController: _transformController,
      minScale: 1.0,
      maxScale: 5.0,
      boundaryMargin: const EdgeInsets.all(80),
      child: Center(child: img ?? const SizedBox.shrink()),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Dialog.fullscreen(
      key: const Key('edit-photo-fullscreen-dialog'),
      backgroundColor: const Color(0xFF0F172A),
      child: Column(
        children: [
          SafeArea(
            bottom: false,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: const BoxDecoration(
                color: Color(0xFF0F172A),
                border: Border(bottom: BorderSide(color: Color(0xFF1E293B))),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  TextButton.icon(
                    key: const Key('edit-photo-fullscreen-close-btn'),
                    onPressed: () => Navigator.of(context).pop(),
                    style: TextButton.styleFrom(
                      backgroundColor: const Color(0xFF1E293B),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 6,
                      ),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                    icon: const Icon(Icons.close, size: 15),
                    label: const Text(
                      '關閉',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const Text(
                    '發票預覽',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: Colors.white,
                    ),
                  ),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        tooltip: '歸位',
                        onPressed: () {
                          if (_liveTextChannel != null) {
                            unawaited(
                              _liveTextChannel!.invokeMethod<void>('resetFit'),
                            );
                          } else {
                            _transformController.value = Matrix4.identity();
                          }
                        },
                        style: IconButton.styleFrom(
                          backgroundColor: const Color(0xFF1E293B),
                          foregroundColor: Colors.white,
                        ),
                        icon: const Icon(Icons.fit_screen_outlined, size: 18),
                      ),
                      if (defaultTargetPlatform == TargetPlatform.iOS) ...[
                        const SizedBox(width: 6),
                        IconButton(
                          tooltip: '旋轉 90°',
                          onPressed: () {
                            unawaited(
                              _liveTextChannel?.invokeMethod<void>('rotate90'),
                            );
                          },
                          style: IconButton.styleFrom(
                            backgroundColor: const Color(0xFF1E293B),
                            foregroundColor: Colors.white,
                          ),
                          icon: const Icon(Icons.rotate_right_rounded, size: 18),
                        ),
                      ],
                    ],
                  ),
                ],
              ),
            ),
          ),
          Expanded(
            child: Container(
              color: const Color(0xFF1E293B),
              child: _buildPhotoContent(),
            ),
          ),
        ],
      ),
    );
  }
}
