import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../../domain/models.dart';
import '../theme/invox_theme.dart';
import '../widgets/google_sheets_manager_dialog.dart';
import '../widgets/invoice_edit_sheet.dart';
import '../widgets/pdf_share_sheet.dart';

enum _ReopenChoice { cancel, saveAndOpen, discardAndOpen }

class HistoryTabScreen extends StatefulWidget {
  const HistoryTabScreen({super.key, required this.controller});

  final InvoxAppController controller;

  @override
  State<HistoryTabScreen> createState() => _HistoryTabScreenState();
}

class _HistoryTabScreenState extends State<HistoryTabScreen> {
  String? _previewBatchId;

  String _formatAmount(int amount) {
    final digits = amount.abs().toString();
    final buffer = StringBuffer();
    for (int i = 0; i < digits.length; i++) {
      final remaining = digits.length - i;
      buffer.write(digits[i]);
      if (remaining > 1 && remaining % 3 == 1) {
        buffer.write(',');
      }
    }
    return amount < 0 ? '-$buffer' : buffer.toString();
  }

  void _showFeedback(String message) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message, style: const TextStyle(fontSize: 12)),
          behavior: SnackBarBehavior.floating,
          backgroundColor: InvoxTheme.inkPrimary,
          duration: const Duration(seconds: 2),
        ),
      );
  }

  Future<void> _reopenBatch(Batch batch) async {
    final active = widget.controller.activeBatch;
    var saveCurrent = true;

    if (active != null && active.id != batch.id) {
      final choice = await showDialog<_ReopenChoice>(
        context: context,
        builder: (ctx) => AlertDialog(
          key: const Key('reopen-unsaved-confirm-dialog'),
          backgroundColor: InvoxTheme.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          title: const Text(
            '當前作業尚未儲存，是否要開啟？',
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w700,
              color: InvoxTheme.inkPrimary,
            ),
          ),
          content: Text(
            '目前「${active.name}」（共 ${active.documents.length} 張發票）尚未結束作業，請問要如何處理？',
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 12,
              color: InvoxTheme.inkSecondary,
              height: 1.5,
            ),
          ),
          actions: [
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                FilledButton(
                  key: const Key('reopen-choice-save-open'),
                  onPressed: () =>
                      Navigator.of(ctx).pop(_ReopenChoice.saveAndOpen),
                  style: FilledButton.styleFrom(
                    backgroundColor: InvoxTheme.inkPrimary,
                    foregroundColor: InvoxTheme.surface,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                  child: const Text(
                    '儲存後打開',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                ),
                const SizedBox(height: 8),
                OutlinedButton(
                  key: const Key('reopen-choice-discard-open'),
                  onPressed: () =>
                      Navigator.of(ctx).pop(_ReopenChoice.discardAndOpen),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFFDC2626),
                    side: const BorderSide(color: Color(0xFFFECACA)),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                  child: const Text(
                    '不儲存',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                ),
                const SizedBox(height: 8),
                OutlinedButton(
                  key: const Key('reopen-choice-cancel'),
                  onPressed: () => Navigator.of(ctx).pop(_ReopenChoice.cancel),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: InvoxTheme.inkSecondary,
                    side: const BorderSide(color: InvoxTheme.border),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                  child: const Text('取消', style: TextStyle(fontSize: 12)),
                ),
              ],
            ),
          ],
        ),
      );

      if (choice == null || choice == _ReopenChoice.cancel || !mounted) {
        return;
      }
      saveCurrent = choice == _ReopenChoice.saveAndOpen;
    }

    setState(() => _previewBatchId = null);
    await widget.controller.reopenHistoryBatch(
      batch.id,
      saveCurrent: saveCurrent,
    );
    if (mounted) {
      _showFeedback('已在「作業」分頁開啟：${batch.name}');
    }
  }

  Future<void> _confirmDeleteBatch(Batch batch) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        key: const Key('history-delete-confirm-dialog'),
        backgroundColor: InvoxTheme.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Text(
          '刪除歷史批次？',
          textAlign: TextAlign.center,
          style: TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w700,
            color: InvoxTheme.inkPrimary,
          ),
        ),
        content: Text(
          '確定要刪除「${batch.name}」（共 ${batch.documents.length} 張發票）與本機圖檔嗎？此動作無法復原。',
          textAlign: TextAlign.center,
          style: const TextStyle(
            fontSize: 12,
            color: InvoxTheme.inkSecondary,
            height: 1.5,
          ),
        ),
        actions: [
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  key: const Key('history-delete-cancel-btn'),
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
                  key: const Key('history-delete-confirm-btn'),
                  onPressed: () => Navigator.of(ctx).pop(true),
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xFFDC2626),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                  child: const Text(
                    '刪除',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );

    if (confirmed == true && mounted) {
      if (_previewBatchId == batch.id) {
        setState(() => _previewBatchId = null);
      }
      await widget.controller.deleteHistoryBatch(batch.id);
      if (mounted) {
        _showFeedback('已刪除歷史批次：${batch.name}');
      }
    }
  }

  Future<void> _openBatchSheetsDialog(Batch batch) async {
    await showGoogleSheetsManagerDialog(
      context,
      controller: widget.controller,
      onStatusMessage: _showFeedback,
      historyBatchId: batch.id,
      historyBatchName: batch.name,
    );
  }

  Future<void> _openReadOnlyInvoiceDetail(InvoiceDocument doc) async {
    await showInvoiceEditSheet(
      context,
      title: '發票資料',
      document: doc,
      schema: widget.controller.fieldSchema,
      readOnly: true,
    );
  }

  @override
  Widget build(BuildContext context) {
    final batches = widget.controller.historyBatches;
    if (_previewBatchId != null) {
      final previewIdx = batches.indexWhere((b) => b.id == _previewBatchId);
      if (previewIdx >= 0) {
        return _buildBatchPreview(context, batches[previewIdx]);
      }
    }

    return Column(
      children: [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          decoration: const BoxDecoration(
            color: InvoxTheme.surface,
            border: Border(bottom: BorderSide(color: InvoxTheme.border)),
          ),
          child: const Text(
            '歷史作業批次',
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w700,
              color: InvoxTheme.inkPrimary,
            ),
          ),
        ),
        Expanded(
          child: batches.isEmpty
              ? const Center(
                  child: Text(
                    '尚無歷史作業批次',
                    style: TextStyle(
                      fontSize: 13,
                      color: InvoxTheme.inkMuted,
                    ),
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(12),
                  itemCount: batches.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 10),
                  itemBuilder: (context, index) {
                    final batch = batches[index];
                    return _buildHistoryCard(context, batch);
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildHistoryCard(BuildContext context, Batch batch) {
    return Material(
      color: InvoxTheme.surface,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        key: Key('history-batch-card-${batch.id}'),
        onTap: () => setState(() => _previewBatchId = batch.id),
        borderRadius: BorderRadius.circular(12),
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: InvoxTheme.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                batch.name,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: InvoxTheme.inkPrimary,
                ),
              ),
              const SizedBox(height: 8),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    '共 ${batch.documents.length} 張發票 · NT\$ ${_formatAmount(batch.totalAmount)}',
                    style: const TextStyle(
                      fontSize: 11,
                      color: InvoxTheme.inkSecondary,
                    ),
                  ),
                  const Text(
                    '預覽 ›',
                    style: TextStyle(
                      fontSize: 11,
                      color: InvoxTheme.inkMuted,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      key: Key('history-link-sheet-${batch.id}'),
                      onPressed: () => _openBatchSheetsDialog(batch),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: batch.sheetTarget != null
                            ? InvoxTheme.sheetsGreen
                            : InvoxTheme.inkPrimary,
                        side: BorderSide(
                          color: batch.sheetTarget != null
                              ? InvoxTheme.emeraldBorder
                              : InvoxTheme.border,
                        ),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 8,
                        ),
                        minimumSize: Size.zero,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(8),
                        ),
                      ),
                      child: const Text(
                        '連結試算表',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      key: Key('history-export-pdf-${batch.id}'),
                      onPressed: () => showPdfShareSheet(
                        context,
                        controller: widget.controller,
                        batch: batch,
                      ),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: InvoxTheme.inkPrimary,
                        side: const BorderSide(color: InvoxTheme.border),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 8,
                        ),
                        minimumSize: Size.zero,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(8),
                        ),
                      ),
                      child: const Text(
                        '匯出 PDF',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  OutlinedButton(
                    key: Key('history-delete-btn-${batch.id}'),
                    onPressed: () => _confirmDeleteBatch(batch),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: const Color(0xFFDC2626),
                      side: const BorderSide(color: Color(0xFFFECACA)),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 7,
                      ),
                      minimumSize: Size.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(8),
                      ),
                    ),
                    child: const Icon(Icons.delete_outline, size: 18),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildBatchPreview(BuildContext context, Batch batch) {
    return Column(
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: const BoxDecoration(
            color: InvoxTheme.surface,
            border: Border(bottom: BorderSide(color: InvoxTheme.border)),
          ),
          child: Row(
            children: [
              InkWell(
                key: const Key('history-preview-back-btn'),
                onTap: () => setState(() => _previewBatchId = null),
                borderRadius: BorderRadius.circular(8),
                child: Container(
                  padding: const EdgeInsets.all(6),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: InvoxTheme.border),
                  ),
                  child: const Icon(
                    Icons.chevron_left,
                    size: 18,
                    color: InvoxTheme.inkSecondary,
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      batch.name,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: InvoxTheme.inkPrimary,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '共 ${batch.documents.length} 張 · NT\$ ${_formatAmount(batch.totalAmount)}',
                      style: const TextStyle(
                        fontSize: 11,
                        color: InvoxTheme.inkSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                key: const Key('history-preview-reopen-btn'),
                onPressed: () => _reopenBatch(batch),
                style: FilledButton.styleFrom(
                  backgroundColor: InvoxTheme.inkPrimary,
                  foregroundColor: InvoxTheme.surface,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(8),
                  ),
                ),
                child: const Text(
                  '開啟',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: batch.documents.isEmpty
              ? const Center(
                  child: Text(
                    '此批次尚無發票',
                    style: TextStyle(
                      fontSize: 12,
                      color: InvoxTheme.inkMuted,
                    ),
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(12),
                  itemCount: batch.documents.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (context, index) {
                    final doc = batch.documents[index];
                    return Material(
                      color: doc.verified
                          ? const Color(0xFFF0FDF4)
                          : InvoxTheme.surface,
                      borderRadius: BorderRadius.circular(12),
                      child: InkWell(
                        key: Key('history-preview-doc-card-${doc.id}'),
                        onTap: () => _openReadOnlyInvoiceDetail(doc),
                        borderRadius: BorderRadius.circular(12),
                        child: Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: doc.verified
                                  ? InvoxTheme.emeraldBorder
                                  : InvoxTheme.border,
                            ),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Wrap(
                                      spacing: 6,
                                      runSpacing: 4,
                                      crossAxisAlignment:
                                          WrapCrossAlignment.center,
                                      children: [
                                        Text(
                                          doc.invoiceNo.isEmpty
                                              ? '未填發票號碼'
                                              : doc.invoiceNo,
                                          style: const TextStyle(
                                            fontSize: 13,
                                            fontWeight: FontWeight.w600,
                                            color: InvoxTheme.inkPrimary,
                                          ),
                                        ),
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 6,
                                            vertical: 2,
                                          ),
                                          decoration: BoxDecoration(
                                            color: doc.synced
                                                ? InvoxTheme.emeraldSurface
                                                : const Color(0xFFFEF3C7),
                                            borderRadius: BorderRadius.circular(
                                              999,
                                            ),
                                          ),
                                          child: Text(
                                            doc.synced ? '已同步' : '待同步',
                                            style: TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.w600,
                                              color: doc.synced
                                                  ? InvoxTheme.emerald
                                                  : const Color(0xFFB45309),
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 3),
                                    Text(
                                      '${doc.sellerName.isEmpty ? '待補賣方' : doc.sellerName} · ${doc.date.isEmpty ? '待補日期' : doc.date}',
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        fontSize: 11,
                                        color: InvoxTheme.inkSecondary,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: 8),
                              Text(
                                '\$${doc.total.isEmpty ? '—' : doc.total}',
                                style: const TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: InvoxTheme.inkPrimary,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}
