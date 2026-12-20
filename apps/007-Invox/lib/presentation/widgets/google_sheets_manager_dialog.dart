import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../../domain/models.dart';
import '../theme/invox_theme.dart';

/// Opens the Google Sheets linking & management dialog.
///
/// When [historyBatchId] is provided, reads/updates that specific history
/// batch's linked [SpreadsheetTarget] (allowing the user to open the existing
/// link or link to a new/different spreadsheet). Otherwise operates on the
/// global active session target.
Future<void> showGoogleSheetsManagerDialog(
  BuildContext context, {
  required InvoxAppController controller,
  required ValueChanged<String> onStatusMessage,
  String? historyBatchId,
  String? historyBatchName,
}) {
  return showDialog<void>(
    context: context,
    builder: (_) => GoogleSheetsManagerDialog(
      controller: controller,
      onStatusMessage: onStatusMessage,
      historyBatchId: historyBatchId,
      historyBatchName: historyBatchName,
    ),
  );
}

class GoogleSheetsManagerDialog extends StatefulWidget {
  const GoogleSheetsManagerDialog({
    super.key,
    required this.controller,
    required this.onStatusMessage,
    this.historyBatchId,
    this.historyBatchName,
  });

  final InvoxAppController controller;
  final ValueChanged<String> onStatusMessage;
  final String? historyBatchId;
  final String? historyBatchName;

  @override
  State<GoogleSheetsManagerDialog> createState() =>
      _GoogleSheetsManagerDialogState();
}

class _GoogleSheetsManagerDialogState extends State<GoogleSheetsManagerDialog> {
  List<SpreadsheetTarget> _availableSheets = const [];
  List<String> _tabsForPickedSheet = const [];
  SpreadsheetTarget? _pickedSheet;
  bool _loadingSheets = false;
  bool _busy = false;
  String? _error;

  bool get _isHistoryBatchMode => widget.historyBatchId != null;

  SpreadsheetTarget? get _currentTarget {
    if (_isHistoryBatchMode) {
      final idx = widget.controller.historyBatches.indexWhere(
        (b) => b.id == widget.historyBatchId,
      );
      if (idx >= 0) {
        return widget.controller.historyBatches[idx].sheetTarget;
      }
      return null;
    }
    return widget.controller.sheetTarget;
  }

  @override
  void initState() {
    super.initState();
    _loadExistingSpreadsheets();
  }

  Future<void> _loadExistingSpreadsheets() async {
    setState(() {
      _loadingSheets = true;
      _error = null;
    });
    try {
      final list = await widget.controller.listAccessibleSpreadsheets();
      if (!mounted) return;
      setState(() => _availableSheets = list);
    } catch (_) {
      if (!mounted) return;
      setState(() => _error = '無法讀取試算表清單');
    } finally {
      if (mounted) setState(() => _loadingSheets = false);
    }
  }

  Future<void> _createNewSpreadsheet() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final batchName = _isHistoryBatchMode
          ? (widget.historyBatchName ?? widget.controller.defaultBatchName)
          : (widget.controller.activeBatch?.name ??
                widget.controller.defaultBatchName);
      final created = _isHistoryBatchMode
          ? await widget.controller.createSpreadsheetForHistoryBatch(
              batchId: widget.historyBatchId!,
              title: 'Invox_$batchName',
              tabName: '發票紀錄',
            )
          : await widget.controller.createSpreadsheet(
              title: 'Invox_$batchName',
              tabName: '發票紀錄',
            );
      if (!mounted) return;
      widget.onStatusMessage('已新建並連結試算表：${created.spreadsheetTitle}');
      await _loadExistingSpreadsheets();
    } catch (_) {
      if (!mounted) return;
      setState(() => _error = '新建試算表失敗，請檢查網路連線');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _inspectTabs(SpreadsheetTarget sheet) async {
    setState(() {
      _pickedSheet = sheet;
      _tabsForPickedSheet = const [];
      _busy = true;
      _error = null;
    });
    try {
      final tabs = await widget.controller.listSheetTabs(sheet.spreadsheetId);
      if (!mounted) return;
      setState(() => _tabsForPickedSheet = tabs);
    } catch (_) {
      if (!mounted) return;
      setState(() => _error = '無法讀取工作表分頁');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _selectTab(SpreadsheetTarget sheet, String tabName) async {
    final target = sheet.copyWith(sheetTabName: tabName);
    if (_isHistoryBatchMode) {
      await widget.controller.linkHistoryBatchSpreadsheet(
        widget.historyBatchId!,
        target,
      );
    } else {
      await widget.controller.selectSpreadsheetTarget(target);
    }
    if (!mounted) return;
    setState(() {
      _pickedSheet = null;
      _tabsForPickedSheet = const [];
    });
    widget.onStatusMessage('已連結：${sheet.spreadsheetTitle}（$tabName）');
  }

  Future<void> _retryPending() async {
    setState(() => _busy = true);
    try {
      final result = await widget.controller.retryPendingSync();
      if (!mounted) return;
      if (result.remainingCount == 0) {
        widget.onStatusMessage('已補寫完成 ${result.succeededCount} 筆單據');
      } else {
        widget.onStatusMessage(
          '成功 ${result.succeededCount} 筆，尚有 ${result.remainingCount} 筆待同步',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.controller,
      builder: (context, _) {
        final target = _currentTarget;
        final pendingCount = _isHistoryBatchMode
            ? 0
            : widget.controller.pendingSyncCount;

        return Dialog(
          key: const Key('google-sheets-manager-dialog'),
          backgroundColor: InvoxTheme.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          insetPadding: const EdgeInsets.symmetric(
            horizontal: 16,
            vertical: 24,
          ),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 400, maxHeight: 520),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        'Google Sheets 試算表',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: InvoxTheme.inkPrimary,
                        ),
                      ),
                      IconButton(
                        onPressed: () => Navigator.of(context).pop(),
                        icon: const Icon(
                          Icons.close,
                          size: 18,
                          color: InvoxTheme.inkSecondary,
                        ),
                        padding: EdgeInsets.zero,
                        constraints: const BoxConstraints(),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  if (target != null)
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: InvoxTheme.emeraldSurface,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: InvoxTheme.emeraldBorder),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            target.spreadsheetTitle,
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: InvoxTheme.inkPrimary,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            '工作表：${target.sheetTabName}',
                            style: const TextStyle(
                              fontSize: 11,
                              color: InvoxTheme.emerald,
                            ),
                          ),
                          const SizedBox(height: 8),
                          OutlinedButton.icon(
                            key: const Key('open-target-sheet-btn'),
                            onPressed: () => _isHistoryBatchMode
                                ? widget.controller.openSpreadsheetTarget(
                                    target,
                                  )
                                : widget.controller.openTargetSpreadsheet(),
                            style: OutlinedButton.styleFrom(
                              foregroundColor: InvoxTheme.sheetsGreen,
                              side: const BorderSide(
                                color: InvoxTheme.emeraldBorder,
                              ),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 6,
                              ),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                            icon: const Icon(Icons.open_in_new, size: 14),
                            label: const Text(
                              '開啟 Google Sheets',
                              style: TextStyle(fontSize: 11),
                            ),
                          ),
                        ],
                      ),
                    )
                  else
                    const Text(
                      '尚未連結試算表，請新建或挑選既有試算表（僅使用 drive.file 權限）。',
                      style: TextStyle(
                        fontSize: 11,
                        color: InvoxTheme.inkSecondary,
                      ),
                    ),
                  if (pendingCount > 0) ...[
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFEF3C7),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFFCD34D)),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            '待同步佇列：$pendingCount 筆',
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: Color(0xFFB45309),
                            ),
                          ),
                          FilledButton(
                            key: const Key('retry-pending-sync-btn'),
                            onPressed: _busy ? null : _retryPending,
                            style: FilledButton.styleFrom(
                              backgroundColor: const Color(0xFFD97706),
                              foregroundColor: InvoxTheme.surface,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 6,
                              ),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                            child: const Text(
                              '立即補寫',
                              style: TextStyle(fontSize: 11),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: 10),
                  FilledButton.icon(
                    key: const Key('create-invox-sheet-btn'),
                    onPressed: _busy ? null : _createNewSpreadsheet,
                    style: FilledButton.styleFrom(
                      backgroundColor: InvoxTheme.inkPrimary,
                      foregroundColor: InvoxTheme.surface,
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                    icon: const Icon(Icons.add_box_outlined, size: 16),
                    label: const Text(
                      '一鍵新建 Invox 試算表',
                      style: TextStyle(fontSize: 12),
                    ),
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      _error!,
                      style: const TextStyle(
                        fontSize: 11,
                        color: Color(0xFFDC2626),
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                  const Text(
                    '挑選既有試算表',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: InvoxTheme.inkSecondary,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Flexible(
                    child: _loadingSheets
                        ? const Center(
                            child: Padding(
                              padding: EdgeInsets.all(16),
                              child: CircularProgressIndicator(strokeWidth: 2),
                            ),
                          )
                        : _pickedSheet != null
                        ? Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                '選擇「${_pickedSheet!.spreadsheetTitle}」的工作表：',
                                style: const TextStyle(
                                  fontSize: 11,
                                  color: InvoxTheme.inkPrimary,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                children: [
                                  for (final tab in _tabsForPickedSheet)
                                    OutlinedButton(
                                      onPressed: () =>
                                          _selectTab(_pickedSheet!, tab),
                                      child: Text(
                                        tab,
                                        style: const TextStyle(fontSize: 11),
                                      ),
                                    ),
                                ],
                              ),
                            ],
                          )
                        : ListView.separated(
                            shrinkWrap: true,
                            itemCount: _availableSheets.length,
                            separatorBuilder: (_, _) =>
                                const SizedBox(height: 6),
                            itemBuilder: (context, index) {
                              final sheet = _availableSheets[index];
                              return InkWell(
                                onTap: () => _inspectTabs(sheet),
                                borderRadius: BorderRadius.circular(8),
                                child: Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 10,
                                    vertical: 8,
                                  ),
                                  decoration: BoxDecoration(
                                    color: InvoxTheme.background,
                                    borderRadius: BorderRadius.circular(8),
                                    border: Border.all(
                                      color: InvoxTheme.border,
                                    ),
                                  ),
                                  child: Row(
                                    mainAxisAlignment:
                                        MainAxisAlignment.spaceBetween,
                                    children: [
                                      Expanded(
                                        child: Text(
                                          sheet.spreadsheetTitle,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(
                                            fontSize: 12,
                                            color: InvoxTheme.inkPrimary,
                                          ),
                                        ),
                                      ),
                                      const Icon(
                                        Icons.chevron_right,
                                        size: 16,
                                        color: InvoxTheme.inkMuted,
                                      ),
                                    ],
                                  ),
                                ),
                              );
                            },
                          ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
