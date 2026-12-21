import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../domain/field_schema.dart';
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

  @override
  State<DesktopReviewForm> createState() => DesktopReviewFormState();
}

class DesktopReviewFormState extends State<DesktopReviewForm> {
  static const DuplicateInvoiceDetector _duplicateDetector =
      DuplicateInvoiceDetector();

  final Map<String, TextEditingController> _controllers = {};
  final Map<String, FocusNode> _focusNodes = {};
  final FocusNode _datePickerBtnFocusNode = FocusNode(
    skipTraversal: true,
    canRequestFocus: false,
  );
  final Map<String, String> _lastSyncedValues = {};
  bool _isAutoUpdatingTax = false;
  bool _isSyncingControllers = false;
  String _lastTotalForTaxCalc = '';

  @override
  void initState() {
    super.initState();
    _syncControllersFromDocument(force: true);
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
    _datePickerBtnFocusNode.dispose();
    _lastSyncedValues.clear();
    super.dispose();
  }

  void _finishFieldEditing(String fieldKey) {
    _focusNodes[fieldKey]?.unfocus();
    widget.onFinishEditing?.call();
  }

  KeyEventResult _handleFieldKeyEvent(String fieldKey, KeyEvent event) {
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
      _finishFieldEditing(fieldKey);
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

      final values = doc.toFieldValueMap(dateFormat: widget.dateFormat);
      for (final field in enabledFields) {
        _focusNodes.putIfAbsent(
          field.key,
          () => FocusNode(
            debugLabel: 'desktop-field-${field.key}',
            onKeyEvent: (_, event) => _handleFieldKeyEvent(field.key, event),
          ),
        );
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
      invoiceNo: readField(StandardFieldKeys.invoiceNo, doc.invoiceNo),
      sellerTaxId: readField(StandardFieldKeys.sellerTaxId, doc.sellerTaxId),
      buyerTaxId: readField(StandardFieldKeys.buyerTaxId, doc.buyerTaxId),
      sellerName: readField(StandardFieldKeys.sellerName, doc.sellerName),
      subtotal: readField(StandardFieldKeys.subtotal, doc.subtotal),
      tax: readField(StandardFieldKeys.tax, doc.tax),
      total: readField(StandardFieldKeys.total, doc.total),
      invoiceType: readField(StandardFieldKeys.invoiceType, doc.invoiceType),
      itemSummary: readField(StandardFieldKeys.itemSummary, doc.itemSummary),
      note: readField(StandardFieldKeys.note, doc.note),
      customFields: nextCustom,
    );
  }

  DateTime _parseDateOrToday(String raw) {
    return InvoiceDateFormat.tryParse(raw) ?? DateTime.now();
  }

  Future<void> _openDatePicker(TextEditingController controller) async {
    final initial = _parseDateOrToday(controller.text);
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(2000),
      lastDate: DateTime(2100),
      helpText: '選擇發票日期',
      cancelText: '取消',
      confirmText: '確定',
    );
    if (picked == null || !mounted) return;
    controller.text = widget.dateFormat.format(picked);
  }

  void submitCurrentDocument() {
    final updated = buildCurrentDocument();
    if (updated != null) {
      widget.onConfirm(updated);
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
                                          onPressed: () =>
                                              _openDatePicker(controller),
                                          icon: const Icon(
                                            Icons.calendar_today_outlined,
                                            size: 15,
                                            color: InvoxTheme.inkSecondary,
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
