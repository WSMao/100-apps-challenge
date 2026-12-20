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
    required this.taxReverseEnabled,
    required this.onConfirm,
    required this.onNavigate,
  });

  final InvoiceDocument? document;
  final FieldSchema schema;
  final List<InvoiceDocument> batchDocuments;
  final bool taxReverseEnabled;
  final ValueChanged<InvoiceDocument> onConfirm;
  final ValueChanged<int> onNavigate;

  @override
  State<DesktopReviewForm> createState() => DesktopReviewFormState();
}

class DesktopReviewFormState extends State<DesktopReviewForm> {
  static const DuplicateInvoiceDetector _duplicateDetector =
      DuplicateInvoiceDetector();

  final Map<String, TextEditingController> _controllers = {};
  bool _isAutoUpdatingTax = false;
  bool _isSyncingControllers = false;
  String _lastTotalForTaxCalc = '';

  @override
  void initState() {
    super.initState();
    _syncControllersFromDocument();
  }

  @override
  void didUpdateWidget(covariant DesktopReviewForm oldWidget) {
    super.didUpdateWidget(oldWidget);
    final docChanged = oldWidget.document?.id != widget.document?.id;
    final schemaChanged =
        oldWidget.schema.enabledFields.map((f) => f.key).join(',') !=
        widget.schema.enabledFields.map((f) => f.key).join(',');
    if (docChanged || schemaChanged) {
      _syncControllersFromDocument();
    } else if (!oldWidget.taxReverseEnabled && widget.taxReverseEnabled) {
      _maybeAutoFillTaxReverse();
    }
  }

  @override
  void dispose() {
    for (final c in _controllers.values) {
      c.removeListener(_onFieldChanged);
      c.dispose();
    }
    _controllers.clear();
    super.dispose();
  }

  void _syncControllersFromDocument() {
    final doc = widget.document;
    if (doc == null) return;

    _isSyncingControllers = true;
    try {
      final values = doc.toFieldValueMap();
      for (final field in widget.schema.enabledFields) {
        final raw = values[field.key];
        final initial = (raw != null && raw.isNotEmpty)
            ? raw
            : (field.defaultValue ?? '');
        final existing = _controllers[field.key];
        if (existing != null) {
          existing.text = initial;
        } else {
          final controller = TextEditingController(text: initial);
          controller.addListener(_onFieldChanged);
          _controllers[field.key] = controller;
        }
      }

      _lastTotalForTaxCalc =
          _controllers[StandardFieldKeys.total]?.text.trim() ?? '';
      _maybeAutoFillTaxReverse();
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
    if (currentNo.trim().isEmpty) return false;
    final tempBatch = Batch(
      id: 'active',
      name: 'active',
      createdAt: DateTime.fromMillisecondsSinceEpoch(0),
      documents: widget.batchDocuments,
    );
    return _duplicateDetector
        .checkInBatch(tempBatch, currentNo, excludeDocumentId: doc.id)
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
                                  ? '將同步更新 Google Sheets 第 ${doc.sheetRowIndex} 列'
                                  : '目前為待同步狀態，儲存後將嘗試寫入')
                            : '空值欄位以淺橘色高亮提示，點擊即可編輯',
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
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                    itemCount: enabledFields.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 10),
                    itemBuilder: (context, index) {
                      final field = enabledFields[index];
                      final controller = _controllers[field.key];
                      if (controller == null) return const SizedBox.shrink();
                      final isEmpty = controller.text.trim().isEmpty;

                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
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
                              if (isEmpty)
                                const Text(
                                  '未辨識 / 待填',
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
                            textInputAction: TextInputAction.done,
                            onSubmitted: (_) => submitCurrentDocument(),
                            style: const TextStyle(
                              fontSize: 13,
                              color: InvoxTheme.inkPrimary,
                            ),
                            decoration: InputDecoration(
                              isDense: true,
                              filled: true,
                              fillColor: isEmpty
                                  ? kEmptyFieldBackground
                                  : InvoxTheme.surface,
                              hintText: '請輸入${field.label}...',
                              hintStyle: const TextStyle(
                                fontSize: 12,
                                color: InvoxTheme.inkMuted,
                              ),
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 9,
                              ),
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(8),
                                borderSide: BorderSide(
                                  color: isEmpty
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
                      );
                    },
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
                    doc != null && doc.verified
                        ? '儲存並更新 (Enter)'
                        : '確認並下一張 (Enter)',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                const Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    _ShortcutHint(keys: ['Enter'], label: '確認並切下一張'),
                    _ShortcutHint(keys: ['←', '→'], label: '切換上下筆'),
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

class _ShortcutHint extends StatelessWidget {
  const _ShortcutHint({required this.keys, required this.label});

  final List<String> keys;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final k in keys) ...[
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
            decoration: BoxDecoration(
              color: const Color(0xFFF1F5F9),
              borderRadius: BorderRadius.circular(4),
              border: Border.all(color: const Color(0xFFCBD5E1)),
            ),
            child: Text(
              k,
              style: const TextStyle(
                fontSize: 10,
                fontFamily: 'monospace',
                color: Color(0xFF334155),
              ),
            ),
          ),
          const SizedBox(width: 4),
        ],
        Text(
          label,
          style: const TextStyle(fontSize: 11, color: InvoxTheme.inkSecondary),
        ),
      ],
    );
  }
}
