import 'dart:ui' show PointerDeviceKind;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../domain/field_schema.dart';
import '../../domain/invoice_field_formatters.dart';
import '../../domain/models.dart';
import '../../domain/recognition/duplicate_detector.dart';
import '../theme/invox_theme.dart';
import '../widgets/invoice_edit_sheet.dart'
    show
        kDuplicateBannerBackground,
        kDuplicateBannerBorder,
        kDuplicateBannerInk,
        kDuplicateBannerSubInk,
        kEmptyFieldBackground,
        kEmptyFieldBorder;

/// Right pane of the Desktop Workbench: review & edit form ordered by
/// [FieldSchema.enabledFields] with soft-orange empty highlights, live
/// duplicate warning banner, 5% tax reverse calculation, and Enter confirm.
class DesktopReviewForm extends StatefulWidget {
  const DesktopReviewForm({
    super.key,
    required this.document,
    required this.schema,
    required this.batchDocuments,
    this.invoiceNoCounts,
    required this.taxReverseEnabled,
    this.dateFormat = InvoiceDateFormat.isoDash,
    required this.onConfirm,
    required this.onNavigate,
    this.onFinishEditing,
    this.onAutoSave,
  });

  final InvoiceDocument? document;
  final FieldSchema schema;
  final List<InvoiceDocument> batchDocuments;
  final Map<String, int>? invoiceNoCounts;
  final bool taxReverseEnabled;
  final InvoiceDateFormat dateFormat;
  final ValueChanged<InvoiceDocument> onConfirm;
  final ValueChanged<int> onNavigate;
  final VoidCallback? onFinishEditing;
  final ValueChanged<InvoiceDocument>? onAutoSave;

  @override
  State<DesktopReviewForm> createState() => DesktopReviewFormState();
}

class DesktopReviewFormState extends State<DesktopReviewForm> {
  static const DuplicateInvoiceDetector _duplicateDetector =
      DuplicateInvoiceDetector();

  final Map<String, TextEditingController> _controllers = {};
  final Map<String, FocusNode> _focusNodes = {};
  final Map<String, String> _editStartValues = {};
  final FocusNode _datePickerBtnFocusNode = FocusNode(
    skipTraversal: true,
    canRequestFocus: false,
  );
  final FocusNode _dateWheelFocusNode = FocusNode(
    debugLabel: 'desktop-wheel-date-picker',
    skipTraversal: true,
  );
  final Map<String, String> _lastSyncedValues = {};
  bool _isAutoUpdatingTax = false;
  bool _isSyncingControllers = false;
  bool _suppressNextBlurSave = false;
  bool _dateWheelOpen = false;
  DateTime? _lastValidWheelDate;
  String _lastTotalForTaxCalc = '';

  @override
  void initState() {
    super.initState();
    _dateWheelFocusNode.addListener(_onDateWheelFocusChanged);
    _syncControllersFromDocument(force: true);
  }

  void _onDateWheelFocusChanged() {
    if (!mounted || _dateWheelFocusNode.hasFocus) return;
    if (_suppressNextBlurSave || _isSyncingControllers) return;
    final dateNodeFocused =
        _focusNodes[StandardFieldKeys.date]?.hasFocus ?? false;
    if (!dateNodeFocused) {
      _commitDraftIfChanged();
    }
  }

  @override
  void didUpdateWidget(covariant DesktopReviewForm oldWidget) {
    super.didUpdateWidget(oldWidget);
    final docChanged = oldWidget.document?.id != widget.document?.id;
    final schemaChanged =
        oldWidget.schema.enabledFields.map((f) => f.key).join(',') !=
        widget.schema.enabledFields.map((f) => f.key).join(',');
    final dateFormatChanged = oldWidget.dateFormat != widget.dateFormat;
    if (docChanged || schemaChanged) {
      if (docChanged &&
          oldWidget.document != null &&
          !_isSyncingControllers &&
          widget.onAutoSave != null) {
        final pendingDraft = _buildDocumentFromBase(oldWidget.document!);
        if (_hasDocumentFieldChanges(oldWidget.document!, pendingDraft)) {
          Future.microtask(() => widget.onAutoSave?.call(pendingDraft));
        }
      }
      _dateWheelOpen = false;
      _lastValidWheelDate = null;
      _syncControllersFromDocument(force: true);
    } else if (widget.document != null) {
      if (dateFormatChanged) {
        final dateController = _controllers[StandardFieldKeys.date];
        if (dateController != null && dateController.text.trim().isNotEmpty) {
          final reformatted = widget.dateFormat.formatString(
            dateController.text,
          );
          _isSyncingControllers = true;
          try {
            dateController.text = reformatted;
            _lastSyncedValues[StandardFieldKeys.date] = reformatted;
          } finally {
            _isSyncingControllers = false;
          }
        }
      }
      _syncControllersFromDocument(force: false);
      if (!oldWidget.taxReverseEnabled && widget.taxReverseEnabled) {
        _maybeAutoFillTaxReverse();
      }
    }
  }

  @override
  void dispose() {
    for (final c in _controllers.values) {
      c.removeListener(_onFieldChanged);
      c.dispose();
    }
    _controllers.clear();
    for (final node in _focusNodes.values) {
      node.dispose();
    }
    _focusNodes.clear();
    _editStartValues.clear();
    _datePickerBtnFocusNode.dispose();
    _dateWheelFocusNode.removeListener(_onDateWheelFocusChanged);
    _dateWheelFocusNode.dispose();
    _lastSyncedValues.clear();
    super.dispose();
  }

  bool _hasDocumentFieldChanges(
    InvoiceDocument original,
    InvoiceDocument updated,
  ) {
    final origDate = original.date.trim().isEmpty
        ? ''
        : widget.dateFormat.formatString(original.date);
    if (updated.date != origDate && updated.date != original.date.trim()) {
      return true;
    }
    if (updated.invoiceNo != original.invoiceNo.trim() ||
        updated.sellerTaxId != original.sellerTaxId.trim() ||
        updated.buyerTaxId != original.buyerTaxId.trim() ||
        updated.sellerName != original.sellerName.trim() ||
        updated.subtotal != original.subtotal.trim() ||
        updated.tax != original.tax.trim() ||
        updated.total != original.total.trim() ||
        updated.invoiceType != original.invoiceType.trim() ||
        updated.itemSummary != original.itemSummary.trim() ||
        updated.note != original.note.trim()) {
      return true;
    }
    for (final field in widget.schema.enabledFields) {
      if (!field.isCustom) continue;
      final a = (original.customFields[field.key] ?? '').trim();
      final b = (updated.customFields[field.key] ?? '').trim();
      if (a != b) return true;
    }
    return false;
  }

  void _commitDraftIfChanged({InvoiceDocument? overrideOriginal}) {
    if (_isSyncingControllers || widget.onAutoSave == null) return;
    final original = overrideOriginal ?? widget.document;
    if (original == null) return;
    final updated = _buildDocumentFromBase(original);
    if (!_hasDocumentFieldChanges(original, updated)) return;
    final values = updated.toFieldValueMap(dateFormat: widget.dateFormat);
    for (final entry in values.entries) {
      _lastSyncedValues[entry.key] = entry.value;
    }
    widget.onAutoSave!(updated);
  }

  void _finishFieldEditing(String fieldKey, {bool commit = true}) {
    if (commit) {
      _commitDraftIfChanged();
    } else {
      _suppressNextBlurSave = true;
    }
    try {
      if (fieldKey == StandardFieldKeys.date && _dateWheelOpen) {
        setState(() => _dateWheelOpen = false);
        _dateWheelFocusNode.unfocus();
      }
      _focusNodes[fieldKey]?.unfocus();
      widget.onFinishEditing?.call();
    } finally {
      _suppressNextBlurSave = false;
    }
  }

  void _openDateWheelAndFocus() {
    final dateNode = _focusNodes[StandardFieldKeys.date];
    if (!(dateNode?.hasFocus ?? false) && !_dateWheelFocusNode.hasFocus) {
      _editStartValues[StandardFieldKeys.date] =
          _controllers[StandardFieldKeys.date]?.text ?? '';
    }
    if (!_dateWheelOpen) {
      setState(() => _dateWheelOpen = true);
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _dateWheelOpen) {
        _dateWheelFocusNode.requestFocus();
      }
    });
  }

  void _cancelDateWheelEditing() {
    final controller = _controllers[StandardFieldKeys.date];
    final previous =
        _editStartValues[StandardFieldKeys.date] ??
        _lastSyncedValues[StandardFieldKeys.date] ??
        '';
    if (controller != null) {
      controller.value = TextEditingValue(
        text: previous,
        selection: TextSelection.collapsed(offset: previous.length),
      );
    }
    _finishFieldEditing(StandardFieldKeys.date, commit: false);
  }

  KeyEventResult _handleFieldKeyEvent(String fieldKey, KeyEvent event) {
    if (event is KeyDownEvent &&
        fieldKey == StandardFieldKeys.date &&
        event.logicalKey == LogicalKeyboardKey.arrowDown) {
      _openDateWheelAndFocus();
      return KeyEventResult.handled;
    }

    if (event is KeyDownEvent &&
        event.logicalKey == LogicalKeyboardKey.escape) {
      final controller = _controllers[fieldKey];
      final previous =
          _editStartValues[fieldKey] ?? _lastSyncedValues[fieldKey] ?? '';
      if (controller != null) {
        controller.value = TextEditingValue(
          text: previous,
          selection: TextSelection.collapsed(offset: previous.length),
        );
      }
      _finishFieldEditing(fieldKey, commit: false);
      return KeyEventResult.handled;
    }

    final isEnter =
        event.logicalKey == LogicalKeyboardKey.enter ||
        event.logicalKey == LogicalKeyboardKey.numpadEnter;
    if (event is KeyDownEvent && isEnter) {
      final isMetaOrCtrl =
          HardwareKeyboard.instance.isMetaPressed ||
          HardwareKeyboard.instance.isControlPressed;
      if (isMetaOrCtrl) {
        return KeyEventResult.ignored;
      }
      final controller = _controllers[fieldKey];
      final composing = controller?.value.composing;
      final isComposing =
          composing != null && composing.isValid && !composing.isCollapsed;
      if (isComposing) {
        return KeyEventResult.ignored;
      }
      _finishFieldEditing(fieldKey, commit: false);
      return KeyEventResult.handled;
    }

    if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
      return KeyEventResult.ignored;
    }
    if (event.logicalKey != LogicalKeyboardKey.tab) {
      return KeyEventResult.ignored;
    }
    final enabledFields = widget.schema.enabledFields;
    final currentIndex = enabledFields.indexWhere((f) => f.key == fieldKey);
    if (currentIndex < 0) return KeyEventResult.ignored;

    final isShift = HardwareKeyboard.instance.isShiftPressed;
    final nextIndex = isShift ? currentIndex - 1 : currentIndex + 1;
    if (nextIndex < 0 || nextIndex >= enabledFields.length) {
      return KeyEventResult.ignored;
    }

    final targetNode = _focusNodes[enabledFields[nextIndex].key];
    if (targetNode == null) return KeyEventResult.ignored;
    targetNode.requestFocus();
    final targetContext = targetNode.context;
    if (targetContext != null && targetContext.mounted) {
      Scrollable.ensureVisible(
        targetContext,
        alignment: 0.5,
        duration: const Duration(milliseconds: 120),
      );
    }
    return KeyEventResult.handled;
  }

  void _syncControllersFromDocument({required bool force}) {
    final doc = widget.document;
    if (doc == null) {
      if (force) _lastSyncedValues.clear();
      return;
    }

    _isSyncingControllers = true;
    try {
      final enabledFields = widget.schema.enabledFields;
      final activeKeys = enabledFields.map((f) => f.key).toSet();
      final staleKeys = _controllers.keys
          .where((k) => !activeKeys.contains(k))
          .toList();
      for (final key in staleKeys) {
        final removed = _controllers.remove(key);
        removed?.removeListener(_onFieldChanged);
        removed?.dispose();
        _focusNodes.remove(key)?.dispose();
        _lastSyncedValues.remove(key);
      }

      if (force) {
        _editStartValues.clear();
      }
      final values = doc.toFieldValueMap(dateFormat: widget.dateFormat);
      for (final field in enabledFields) {
        _focusNodes.putIfAbsent(field.key, () {
          final node = FocusNode(
            debugLabel: 'desktop-field-${field.key}',
            onKeyEvent: (_, event) => _handleFieldKeyEvent(field.key, event),
          );
          node.addListener(() {
            if (node.hasFocus) {
              _editStartValues[field.key] = _controllers[field.key]?.text ?? '';
            } else if (!_isSyncingControllers && !_suppressNextBlurSave) {
              if (field.key == StandardFieldKeys.date && _dateWheelOpen) {
                return;
              }
              _commitDraftIfChanged();
            }
          });
          return node;
        });
        final raw = values[field.key];
        final nextValue = (raw != null && raw.isNotEmpty)
            ? raw
            : (field.defaultValue ?? '');
        final existing = _controllers[field.key];
        final prevSynced = _lastSyncedValues[field.key];
        if (existing != null) {
          final isUnedited = prevSynced == null || existing.text == prevSynced;
          if (force || (nextValue != prevSynced && isUnedited)) {
            if (existing.text != nextValue) {
              existing.text = nextValue;
            }
          }
        } else {
          final controller = TextEditingController(text: nextValue);
          controller.addListener(_onFieldChanged);
          _controllers[field.key] = controller;
        }
        _lastSyncedValues[field.key] = nextValue;
      }

      if (force) {
        _lastTotalForTaxCalc =
            _controllers[StandardFieldKeys.total]?.text.trim() ?? '';
        _maybeAutoFillTaxReverse();
      }
    } finally {
      _isSyncingControllers = false;
    }
  }

  void _maybeAutoFillTaxReverse() {
    if (!widget.taxReverseEnabled) return;
    final subEmpty =
        _controllers[StandardFieldKeys.subtotal]?.text.trim().isEmpty ?? true;
    final taxEmpty =
        _controllers[StandardFieldKeys.tax]?.text.trim().isEmpty ?? true;
    if (subEmpty && taxEmpty && _lastTotalForTaxCalc.isNotEmpty) {
      _applyFivePercentTaxReverse(_lastTotalForTaxCalc);
    }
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

  void _onFieldChanged() {
    if (!mounted || _isSyncingControllers) return;
    if (!_isAutoUpdatingTax && widget.taxReverseEnabled) {
      final currentTotal =
          _controllers[StandardFieldKeys.total]?.text.trim() ?? '';
      if (currentTotal != _lastTotalForTaxCalc) {
        _lastTotalForTaxCalc = currentTotal;
        _applyFivePercentTaxReverse(currentTotal);
      }
    }
    setState(() {});
  }

  /// Builds an updated [InvoiceDocument] from the current form text values.
  InvoiceDocument? buildCurrentDocument() {
    final doc = widget.document;
    if (doc == null) return null;
    return _buildDocumentFromBase(doc);
  }

  InvoiceDocument _buildDocumentFromBase(InvoiceDocument doc) {
    String readField(String key, String fallback) {
      final c = _controllers[key];
      return c != null ? c.text.trim() : fallback;
    }

    final nextCustom = Map<String, String>.of(doc.customFields);
    for (final field in widget.schema.enabledFields) {
      if (field.isCustom) {
        nextCustom[field.key] = _controllers[field.key]?.text.trim() ?? '';
      }
    }

    return doc.copyWith(
      date: readField(StandardFieldKeys.date, doc.date),
      invoiceNo: InvoiceFieldNormalizer.normalizeInvoiceNo(
        readField(StandardFieldKeys.invoiceNo, doc.invoiceNo),
      ),
      sellerTaxId: InvoiceFieldNormalizer.normalizeTaxId(
        readField(StandardFieldKeys.sellerTaxId, doc.sellerTaxId),
      ),
      buyerTaxId: InvoiceFieldNormalizer.normalizeTaxId(
        readField(StandardFieldKeys.buyerTaxId, doc.buyerTaxId),
      ),
      sellerName: readField(StandardFieldKeys.sellerName, doc.sellerName),
      subtotal: InvoiceFieldNormalizer.normalizeAmount(
        readField(StandardFieldKeys.subtotal, doc.subtotal),
      ),
      tax: InvoiceFieldNormalizer.normalizeAmount(
        readField(StandardFieldKeys.tax, doc.tax),
      ),
      total: InvoiceFieldNormalizer.normalizeAmount(
        readField(StandardFieldKeys.total, doc.total),
      ),
      invoiceType: readField(StandardFieldKeys.invoiceType, doc.invoiceType),
      itemSummary: readField(StandardFieldKeys.itemSummary, doc.itemSummary),
      note: readField(StandardFieldKeys.note, doc.note),
      customFields: nextCustom,
    );
  }

  DateTime _resolveWheelDate(String raw) {
    final parsed = InvoiceDateFormat.tryParse(raw);
    if (parsed != null) {
      _lastValidWheelDate = parsed;
      return parsed;
    }
    return _lastValidWheelDate ?? DateTime.now();
  }

  void _toggleDateWheelPicker() {
    if (_dateWheelOpen) {
      setState(() => _dateWheelOpen = false);
      _dateWheelFocusNode.unfocus();
    } else {
      _openDateWheelAndFocus();
    }
  }

  void _applyPickedDate(
    TextEditingController controller,
    int year,
    int month,
    int day,
  ) {
    final formatted = widget.dateFormat.format(DateTime(year, month, day));
    if (controller.text != formatted) {
      controller.text = formatted;
    }
  }

  void submitCurrentDocument() {
    final updated = buildCurrentDocument();
    if (updated != null) {
      widget.onConfirm(updated);
    }
  }

  /// Moves keyboard focus directly into the first enabled input field.
  bool focusFirstField() {
    final enabledFields = widget.schema.enabledFields;
    if (widget.document == null || enabledFields.isEmpty) return false;
    final firstNode = _focusNodes[enabledFields.first.key];
    if (firstNode == null) return false;
    firstNode.requestFocus();
    final targetContext = firstNode.context;
    if (targetContext != null && targetContext.mounted) {
      Scrollable.ensureVisible(
        targetContext,
        alignment: 0.5,
        duration: const Duration(milliseconds: 120),
      );
    }
    return true;
  }

  /// Assigns [value] (e.g. from Desktop OCR selection) directly into [fieldKey].
  void setFieldValue(String fieldKey, String value) {
    final controller = _controllers[fieldKey];
    if (controller == null) return;
    final trimmed = value.trim();
    final nextValue = fieldKey == StandardFieldKeys.date
        ? widget.dateFormat.formatString(trimmed)
        : trimmed;
    controller.value = TextEditingValue(
      text: nextValue,
      selection: TextSelection.collapsed(offset: nextValue.length),
    );
    _commitDraftIfChanged();
    final node = _focusNodes[fieldKey];
    final ctx = node?.context;
    if (ctx != null && ctx.mounted) {
      Scrollable.ensureVisible(
        ctx,
        alignment: 0.5,
        duration: const Duration(milliseconds: 120),
      );
    }
  }

  bool _isCurrentInvoiceDuplicate() {
    final doc = widget.document;
    if (doc == null) return false;
    final currentNo =
        _controllers[StandardFieldKeys.invoiceNo]?.text ?? doc.invoiceNo;
    final normalized = DuplicateInvoiceDetector.normalizeInvoiceNo(currentNo);
    if (normalized.isEmpty) return false;

    final counts = widget.invoiceNoCounts;
    if (counts != null) {
      final count = counts[normalized] ?? 0;
      final originalNorm = DuplicateInvoiceDetector.normalizeInvoiceNo(
        doc.invoiceNo,
      );
      return normalized == originalNorm ? count > 1 : count > 0;
    }

    return _duplicateDetector
        .checkInDocuments(
          widget.batchDocuments,
          currentNo,
          excludeDocumentId: doc.id,
        )
        .isDuplicate;
  }

  @override
  Widget build(BuildContext context) {
    final doc = widget.document;
    final isDuplicate = _isCurrentInvoiceDuplicate();
    final enabledFields = widget.schema.enabledFields;

    return Container(
      color: InvoxTheme.surface,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Header
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            decoration: const BoxDecoration(
              color: InvoxTheme.surface,
              border: Border(bottom: BorderSide(color: InvoxTheme.border)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        doc != null && doc.verified ? '修改已確認發票' : '確認與編輯表單',
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                          color: InvoxTheme.inkPrimary,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        doc != null && doc.verified
                            ? (doc.synced && doc.sheetRowIndex != null
                                  ? '同步更新試算表第 ${doc.sheetRowIndex} 列'
                                  : '待同步，儲存後將寫入試算表')
                            : '點擊欄位即可編輯',
                        style: const TextStyle(
                          fontSize: 11,
                          color: InvoxTheme.inkSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
                OutlinedButton(
                  key: const Key('desktop-prev-btn'),
                  onPressed: doc == null ? null : () => widget.onNavigate(-1),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: InvoxTheme.inkSecondary,
                    side: const BorderSide(color: InvoxTheme.border),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 5,
                    ),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(6),
                    ),
                  ),
                  child: const Text('←', style: TextStyle(fontSize: 12)),
                ),
                const SizedBox(width: 4),
                OutlinedButton(
                  key: const Key('desktop-next-btn'),
                  onPressed: doc == null ? null : () => widget.onNavigate(1),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: InvoxTheme.inkSecondary,
                    side: const BorderSide(color: InvoxTheme.border),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 5,
                    ),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(6),
                    ),
                  ),
                  child: const Text('→', style: TextStyle(fontSize: 12)),
                ),
              ],
            ),
          ),

          // Duplicate Warning Banner
          if (isDuplicate)
            Container(
              key: const Key('desktop-duplicate-banner'),
              margin: const EdgeInsets.fromLTRB(16, 12, 16, 0),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
              decoration: BoxDecoration(
                color: kDuplicateBannerBackground,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: kDuplicateBannerBorder),
              ),
              child: const Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    Icons.warning_amber_rounded,
                    size: 16,
                    color: Color(0xFFD97706),
                  ),
                  SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '偵測到重複發票號碼',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: kDuplicateBannerInk,
                          ),
                        ),
                        SizedBox(height: 2),
                        Text(
                          '此發票號碼已存在於目前批次中，請確認是否為重複掃描。',
                          style: TextStyle(
                            fontSize: 11,
                            color: kDuplicateBannerSubInk,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),

          // Form Fields
          Expanded(
            child: doc == null
                ? const Center(
                    child: Text(
                      '目前沒有可檢視的發票',
                      style: TextStyle(
                        fontSize: 12,
                        color: InvoxTheme.inkMuted,
                      ),
                    ),
                  )
                : FocusTraversalGroup(
                    policy: OrderedTraversalPolicy(),
                    child: ListView.separated(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                      itemCount: enabledFields.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 10),
                      itemBuilder: (context, index) {
                        final field = enabledFields[index];
                        final controller = _controllers[field.key];
                        if (controller == null) return const SizedBox.shrink();
                        final focusNode = _focusNodes[field.key];
                        final isEmpty = controller.text.trim().isEmpty;
                        final showRequiredWarning = field.required && isEmpty;

                        return FocusTraversalOrder(
                          order: NumericFocusOrder(index.toDouble()),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment:
                                    MainAxisAlignment.spaceBetween,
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
                                key: Key('desktop-field-${field.key}'),
                                controller: controller,
                                focusNode: focusNode,
                                inputFormatters:
                                    InvoiceFieldFormatters.forFieldKey(
                                      field.key,
                                    ),
                                textInputAction: TextInputAction.done,
                                onSubmitted: (_) =>
                                    _finishFieldEditing(field.key),
                                style: const TextStyle(
                                  fontSize: 13,
                                  color: InvoxTheme.inkPrimary,
                                ),
                                decoration: InputDecoration(
                                  isDense: true,
                                  filled: true,
                                  fillColor: showRequiredWarning
                                      ? kEmptyFieldBackground
                                      : InvoxTheme.surface,
                                  contentPadding: const EdgeInsets.symmetric(
                                    horizontal: 10,
                                    vertical: 9,
                                  ),
                                  suffixIcon:
                                      field.key == StandardFieldKeys.date
                                      ? IconButton(
                                          key: const Key(
                                            'desktop-date-picker-btn',
                                          ),
                                          focusNode: _datePickerBtnFocusNode,
                                          tooltip: '選擇日期',
                                          onPressed: _toggleDateWheelPicker,
                                          icon: Icon(
                                            Icons.calendar_today_outlined,
                                            size: 15,
                                            color: _dateWheelOpen
                                                ? InvoxTheme.inkPrimary
                                                : InvoxTheme.inkSecondary,
                                          ),
                                          padding: EdgeInsets.zero,
                                          constraints: const BoxConstraints(
                                            minWidth: 32,
                                            minHeight: 32,
                                          ),
                                        )
                                      : null,
                                  suffixIconConstraints:
                                      field.key == StandardFieldKeys.date
                                      ? const BoxConstraints(
                                          minWidth: 32,
                                          minHeight: 32,
                                        )
                                      : null,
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
                                    borderSide: const BorderSide(
                                      color: InvoxTheme.inkPrimary,
                                      width: 1.4,
                                    ),
                                  ),
                                ),
                              ),
                              if (field.key == StandardFieldKeys.date &&
                                  _dateWheelOpen) ...[
                                const SizedBox(height: 8),
                                _DesktopWheelDatePicker(
                                  initialDate: _resolveWheelDate(
                                    controller.text,
                                  ),
                                  dateFormat: widget.dateFormat,
                                  focusNode: _dateWheelFocusNode,
                                  onChanged: (y, m, d) {
                                    _lastValidWheelDate = DateTime(y, m, d);
                                    _applyPickedDate(controller, y, m, d);
                                  },
                                  onDone: () {
                                    final d = _resolveWheelDate(
                                      controller.text,
                                    );
                                    _applyPickedDate(
                                      controller,
                                      d.year,
                                      d.month,
                                      d.day,
                                    );
                                    _finishFieldEditing(StandardFieldKeys.date);
                                  },
                                  onCancel: _cancelDateWheelEditing,
                                  onTab: (event) {
                                    setState(() => _dateWheelOpen = false);
                                    _dateWheelFocusNode.unfocus();
                                    _handleFieldKeyEvent(
                                      StandardFieldKeys.date,
                                      event,
                                    );
                                  },
                                ),
                              ],
                            ],
                          ),
                        );
                      },
                    ),
                  ),
          ),

          // Footer: Confirm CTA + Keyboard Legend
          Container(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
            decoration: const BoxDecoration(
              color: InvoxTheme.background,
              border: Border(top: BorderSide(color: InvoxTheme.border)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                FilledButton(
                  key: const Key('desktop-confirm-btn'),
                  onPressed: doc == null ? null : submitCurrentDocument,
                  style: FilledButton.styleFrom(
                    backgroundColor: InvoxTheme.inkPrimary,
                    foregroundColor: InvoxTheme.surface,
                    padding: const EdgeInsets.symmetric(vertical: 11),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                  child: Text(
                    doc != null && doc.verified ? '儲存並更新' : '確認並下一張',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _DesktopWheelDatePicker extends StatefulWidget {
  const _DesktopWheelDatePicker({
    required this.initialDate,
    required this.dateFormat,
    required this.focusNode,
    required this.onChanged,
    required this.onDone,
    required this.onCancel,
    this.onTab,
  });

  final DateTime initialDate;
  final InvoiceDateFormat dateFormat;
  final FocusNode focusNode;
  final void Function(int year, int month, int day) onChanged;
  final VoidCallback onDone;
  final VoidCallback onCancel;
  final ValueChanged<KeyEvent>? onTab;

  @override
  State<_DesktopWheelDatePicker> createState() =>
      _DesktopWheelDatePickerState();
}

class _DesktopWheelDatePickerState extends State<_DesktopWheelDatePicker> {
  static const double _itemExtent = 32.0;

  late final List<int> _years;
  late final FixedExtentScrollController _yearController;
  late final FixedExtentScrollController _monthController;
  late final FixedExtentScrollController _dayController;

  late int _selectedYear;
  late int _selectedMonth;
  late int _selectedDay;
  int _focusedColumn = 0; // 0 = year, 1 = month, 2 = day
  bool _hasFocus = false;
  bool _isSyncingFromExternal = false;

  bool get _isRoc =>
      widget.dateFormat == InvoiceDateFormat.rocSlash ||
      widget.dateFormat == InvoiceDateFormat.rocDash;

  @override
  void initState() {
    super.initState();
    _hasFocus = widget.focusNode.hasFocus;
    widget.focusNode.addListener(_onFocusChanged);
    final minYear = widget.initialDate.year < 2000
        ? widget.initialDate.year
        : 2000;
    final maxYear = widget.initialDate.year > 2100
        ? widget.initialDate.year
        : 2100;
    _years = [for (var y = minYear; y <= maxYear; y++) y];

    _selectedYear = widget.initialDate.year;
    _selectedMonth = widget.initialDate.month.clamp(1, 12);
    final maxDay = DateTime(_selectedYear, _selectedMonth + 1, 0).day;
    _selectedDay = widget.initialDate.day.clamp(1, maxDay);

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

  void _onFocusChanged() {
    if (!mounted) return;
    final next = widget.focusNode.hasFocus;
    if (next != _hasFocus) {
      setState(() => _hasFocus = next);
    }
  }

  @override
  void didUpdateWidget(covariant _DesktopWheelDatePicker oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.focusNode != widget.focusNode) {
      oldWidget.focusNode.removeListener(_onFocusChanged);
      widget.focusNode.addListener(_onFocusChanged);
      _hasFocus = widget.focusNode.hasFocus;
    }
    final next = widget.initialDate;
    final yearIndex = _years.indexOf(next.year);
    if (yearIndex < 0) return;
    final maxDay = DateTime(next.year, next.month + 1, 0).day;
    final nextMonth = next.month.clamp(1, 12);
    final nextDay = next.day.clamp(1, maxDay);
    if (next.year == _selectedYear &&
        nextMonth == _selectedMonth &&
        nextDay == _selectedDay) {
      return;
    }

    _isSyncingFromExternal = true;
    try {
      _selectedYear = next.year;
      _selectedMonth = nextMonth;
      _selectedDay = nextDay;
      if (_yearController.hasClients &&
          _yearController.selectedItem != yearIndex) {
        _yearController.jumpToItem(yearIndex);
      }
      if (_monthController.hasClients &&
          _monthController.selectedItem != nextMonth - 1) {
        _monthController.jumpToItem(nextMonth - 1);
      }
      if (_dayController.hasClients &&
          _dayController.selectedItem != nextDay - 1) {
        _dayController.jumpToItem(nextDay - 1);
      }
    } finally {
      _isSyncingFromExternal = false;
    }
  }

  @override
  void dispose() {
    widget.focusNode.removeListener(_onFocusChanged);
    _yearController.dispose();
    _monthController.dispose();
    _dayController.dispose();
    super.dispose();
  }

  void _stepFocusedColumn(int delta) {
    if (_focusedColumn == 0) {
      final currentIndex = _years
          .indexOf(_selectedYear)
          .clamp(0, _years.length - 1);
      final nextIndex = (currentIndex + delta).clamp(0, _years.length - 1);
      if (nextIndex == currentIndex) return;
      _isSyncingFromExternal = true;
      try {
        if (_yearController.hasClients) {
          _yearController.jumpToItem(nextIndex);
        }
      } finally {
        _isSyncingFromExternal = false;
      }
      _updateSelection(year: _years[nextIndex]);
    } else if (_focusedColumn == 1) {
      final nextMonth = (_selectedMonth + delta).clamp(1, 12);
      if (nextMonth == _selectedMonth) return;
      _isSyncingFromExternal = true;
      try {
        if (_monthController.hasClients) {
          _monthController.jumpToItem(nextMonth - 1);
        }
      } finally {
        _isSyncingFromExternal = false;
      }
      _updateSelection(month: nextMonth);
    } else {
      final maxDay = _daysInSelectedMonth;
      final nextDay = (_selectedDay + delta).clamp(1, maxDay);
      if (nextDay == _selectedDay) return;
      _isSyncingFromExternal = true;
      try {
        if (_dayController.hasClients) {
          _dayController.jumpToItem(nextDay - 1);
        }
      } finally {
        _isSyncingFromExternal = false;
      }
      _updateSelection(day: nextDay);
    }
  }

  KeyEventResult _handleKeyEvent(FocusNode node, KeyEvent event) {
    final key = event.logicalKey;
    if (event is KeyDownEvent) {
      if (key == LogicalKeyboardKey.enter ||
          key == LogicalKeyboardKey.numpadEnter) {
        widget.onDone();
        return KeyEventResult.handled;
      }
      if (key == LogicalKeyboardKey.escape) {
        widget.onCancel();
        return KeyEventResult.handled;
      }
    }

    if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
      return KeyEventResult.ignored;
    }
    if (key == LogicalKeyboardKey.arrowRight) {
      setState(() => _focusedColumn = (_focusedColumn + 1).clamp(0, 2));
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowLeft) {
      setState(() => _focusedColumn = (_focusedColumn - 1).clamp(0, 2));
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowUp) {
      _stepFocusedColumn(-1);
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowDown) {
      _stepFocusedColumn(1);
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.tab) {
      widget.onTab?.call(event);
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  int get _daysInSelectedMonth =>
      DateTime(_selectedYear, _selectedMonth + 1, 0).day;

  void _updateSelection({int? year, int? month, int? day}) {
    if (_isSyncingFromExternal) return;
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
    required int columnIndex,
    required Key wheelKey,
    required FixedExtentScrollController controller,
    required int itemCount,
    required String Function(int index) labelBuilder,
    required int selectedIndex,
    required ValueChanged<int> onSelectedItemChanged,
  }) {
    final isFocused = _hasFocus && _focusedColumn == columnIndex;
    return Listener(
      onPointerDown: (_) {
        if (_focusedColumn != columnIndex) {
          setState(() => _focusedColumn = columnIndex);
        }
      },
      child: Container(
        key: Key('desktop-wheel-col-$columnIndex'),
        margin: const EdgeInsets.symmetric(horizontal: 2, vertical: 2),
        decoration: BoxDecoration(
          color: isFocused ? const Color(0x0D0F172A) : Colors.transparent,
          borderRadius: BorderRadius.circular(6),
          border: Border.all(
            color: isFocused ? InvoxTheme.inkPrimary : Colors.transparent,
            width: 1.2,
          ),
        ),
        child: ListWheelScrollView.useDelegate(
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
              return GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () {
                  if (_focusedColumn != columnIndex) {
                    setState(() => _focusedColumn = columnIndex);
                  }
                  if (controller.hasClients && index != selectedIndex) {
                    controller.animateToItem(
                      index,
                      duration: const Duration(milliseconds: 160),
                      curve: Curves.easeOut,
                    );
                  }
                },
                child: Center(
                  child: Text(
                    labelBuilder(index),
                    style: TextStyle(
                      fontSize: 12,
                      fontFamily: 'monospace',
                      fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                      color: selected
                          ? InvoxTheme.inkPrimary
                          : InvoxTheme.inkMuted,
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final dayCount = _daysInSelectedMonth;

    return Focus(
      focusNode: widget.focusNode,
      onKeyEvent: _handleKeyEvent,
      child: Container(
        key: const Key('desktop-wheel-date-picker'),
        padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
        decoration: BoxDecoration(
          color: InvoxTheme.background,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(
            color: _hasFocus ? InvoxTheme.inkPrimary : InvoxTheme.border,
          ),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  _isRoc ? '民國年 / 月 / 日' : '西元年 / 月 / 日',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: InvoxTheme.inkSecondary,
                  ),
                ),
                InkWell(
                  key: const Key('desktop-wheel-date-done-btn'),
                  onTap: widget.onDone,
                  borderRadius: BorderRadius.circular(6),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: InvoxTheme.surface,
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: InvoxTheme.border),
                    ),
                    child: const Text(
                      '完成',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: InvoxTheme.inkPrimary,
                      ),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            ScrollConfiguration(
              behavior: ScrollConfiguration.of(context).copyWith(
                dragDevices: const {
                  PointerDeviceKind.touch,
                  PointerDeviceKind.mouse,
                  PointerDeviceKind.trackpad,
                },
              ),
              child: Container(
                height: _itemExtent * 3,
                decoration: BoxDecoration(
                  color: InvoxTheme.surface,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: InvoxTheme.border),
                ),
                child: Stack(
                  children: [
                    Positioned(
                      left: 4,
                      right: 4,
                      top: _itemExtent,
                      height: _itemExtent,
                      child: IgnorePointer(
                        child: Container(
                          decoration: BoxDecoration(
                            color: const Color(0x0D0F172A),
                            borderRadius: BorderRadius.circular(6),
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
                            columnIndex: 0,
                            wheelKey: const Key('desktop-wheel-year'),
                            controller: _yearController,
                            itemCount: _years.length,
                            selectedIndex: _years.indexOf(_selectedYear),
                            labelBuilder: (i) {
                              final y = _years[i];
                              return _isRoc ? '民國 ${y - 1911}年' : '$y年';
                            },
                            onSelectedItemChanged: (i) =>
                                _updateSelection(year: _years[i]),
                          ),
                        ),
                        Expanded(
                          child: _buildWheelColumn(
                            columnIndex: 1,
                            wheelKey: const Key('desktop-wheel-month'),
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
                            columnIndex: 2,
                            wheelKey: const Key('desktop-wheel-day'),
                            controller: _dayController,
                            itemCount: dayCount,
                            selectedIndex: (_selectedDay - 1).clamp(
                              0,
                              dayCount - 1,
                            ),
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
            ),
          ],
        ),
      ),
    );
  }
}
