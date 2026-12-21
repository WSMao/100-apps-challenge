import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../../domain/models.dart';
import '../../services/google_oauth_client.dart';
import '../../services/google_sheets_client.dart';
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
  static const String _defaultTabName = '發票紀錄';

  final TextEditingController _titleController = TextEditingController();
  final TextEditingController _tabNameController = TextEditingController(
    text: _defaultTabName,
  );
  final TextEditingController _newExistingTabController =
      TextEditingController();

  List<SpreadsheetTarget> _availableSheets = const [];
  List<String> _tabsForPickedSheet = const [];
  SpreadsheetTarget? _pickedSheet;
  bool _loadingSheets = false;
  bool _showCreateForm = false;
  bool _showExistingPicker = false;
  bool _busy = false;
  String? _error;

  bool get _isHistoryBatchMode => widget.historyBatchId != null;

  String get _defaultSpreadsheetTitle => _isHistoryBatchMode
      ? (widget.historyBatchName ?? widget.controller.defaultBatchName)
      : (widget.controller.activeBatch?.name ??
            widget.controller.defaultBatchName);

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
    _titleController.text = _defaultSpreadsheetTitle;
    _showExistingPicker = _currentTarget == null;
    if (_showExistingPicker) {
      _loadExistingSpreadsheets();
    }
  }

  @override
  void dispose() {
    _titleController.dispose();
    _tabNameController.dispose();
    _newExistingTabController.dispose();
    super.dispose();
  }

  String _formatSyncError(Object error, String fallback) {
    if (error is GoogleOAuthException) {
      return error.message;
    }
    if (error is GoogleSheetsException) {
      if (error.kind == SheetsErrorKind.unauthorized) {
        return 'Google 授權已過期或權限不足，請重新登入（${error.message}）';
      }
      return '$fallback（${error.message}）';
    }
    return fallback;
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
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = _formatSyncError(error, '無法讀取試算表清單'));
    } finally {
      if (mounted) setState(() => _loadingSheets = false);
    }
  }

  void _openCreateForm() {
    setState(() {
      _titleController.text = _defaultSpreadsheetTitle;
      _titleController.selection = TextSelection(
        baseOffset: 0,
        extentOffset: _titleController.text.length,
      );
      _tabNameController.text = _defaultTabName;
      _showCreateForm = true;
      _error = null;
    });
  }

  Future<void> _confirmCreateSpreadsheet() async {
    final trimmed = _titleController.text.trim();
    final title = trimmed.isEmpty ? _defaultSpreadsheetTitle : trimmed;
    final trimmedTab = _tabNameController.text.trim();
    final tabName = trimmedTab.isEmpty ? _defaultTabName : trimmedTab;

    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (_isHistoryBatchMode) {
        await widget.controller.createSpreadsheetForHistoryBatch(
          batchId: widget.historyBatchId!,
          title: title,
          tabName: tabName,
        );
      } else {
        await widget.controller.createSpreadsheet(
          title: title,
          tabName: tabName,
        );
      }
      if (!mounted) return;
      Navigator.of(context).pop();
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = _formatSyncError(error, '新建試算表失敗'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggleExistingPicker() async {
    final next = !_showExistingPicker;
    setState(() {
      _showExistingPicker = next;
      _pickedSheet = null;
      _tabsForPickedSheet = const [];
      _error = null;
    });
    if (next) {
      await _loadExistingSpreadsheets();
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
      _newExistingTabController.clear();
      setState(() => _tabsForPickedSheet = tabs);
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = _formatSyncError(error, '無法讀取工作表分頁'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _createAndSelectTabOnPickedSheet() async {
    final sheet = _pickedSheet;
    if (sheet == null) return;
    final rawTab = _newExistingTabController.text.trim();
    final tabName = rawTab.isEmpty ? _defaultTabName : rawTab;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final createdTab = await widget.controller.addSheetTab(
        spreadsheetId: sheet.spreadsheetId,
        tabName: tabName,
      );
      if (!mounted) return;
      await _selectTab(sheet, createdTab);
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = _formatSyncError(error, '新增工作表失敗，請檢查工作表名稱是否重複'));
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
    Navigator.of(context).pop();
  }

  Future<void> _retryPending() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await widget.controller.retryPendingSync();
      if (!mounted) return;
      if (result.remainingCount == 0) {
        widget.onStatusMessage('已補寫完成 ${result.succeededCount} 筆單據');
      } else {
        final firstError = widget.controller.lastPendingSyncError;
        if (firstError != null && firstError.isNotEmpty) {
          setState(() => _error = '補寫失敗：$firstError');
        }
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
            constraints: const BoxConstraints(maxWidth: 400, maxHeight: 540),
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
                      key: const Key('linked-sheet-card'),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: InvoxTheme.emeraldSurface,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: InvoxTheme.emeraldBorder),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Row(
                            children: [
                              Icon(
                                Icons.check_circle,
                                size: 13,
                                color: InvoxTheme.emerald,
                              ),
                              SizedBox(width: 4),
                              Text(
                                '目前連結的試算表',
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w700,
                                  color: InvoxTheme.emerald,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            target.spreadsheetTitle,
                            style: const TextStyle(
                              fontSize: 13,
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
                      '尚未連結試算表，請新建或挑選既有試算表。',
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
                  if (_showCreateForm)
                    Container(
                      key: const Key('create-sheet-name-form'),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: InvoxTheme.background,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: InvoxTheme.border),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Text(
                            '新試算表檔名',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: InvoxTheme.inkSecondary,
                            ),
                          ),
                          const SizedBox(height: 6),
                          TextField(
                            key: const Key('create-sheet-name-input'),
                            controller: _titleController,
                            autofocus: true,
                            textInputAction: TextInputAction.done,
                            onSubmitted: (_) =>
                                _busy ? null : _confirmCreateSpreadsheet(),
                            style: const TextStyle(
                              fontSize: 13,
                              color: InvoxTheme.inkPrimary,
                            ),
                            decoration: InputDecoration(
                              isDense: true,
                              filled: true,
                              fillColor: InvoxTheme.surface,
                              hintText: _defaultSpreadsheetTitle,
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 8,
                              ),
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(8),
                                borderSide: const BorderSide(
                                  color: InvoxTheme.border,
                                ),
                              ),
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(8),
                                borderSide: const BorderSide(
                                  color: InvoxTheme.border,
                                ),
                              ),
                                focusedBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(8),
                                  borderSide: const BorderSide(
                                    color: InvoxTheme.inkPrimary,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(height: 8),
                            const Text(
                              '工作表名稱',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w600,
                                color: InvoxTheme.inkSecondary,
                              ),
                            ),
                            const SizedBox(height: 6),
                            TextField(
                              key: const Key('create-sheet-tab-input'),
                              controller: _tabNameController,
                              textInputAction: TextInputAction.done,
                              onSubmitted: (_) =>
                                  _busy ? null : _confirmCreateSpreadsheet(),
                              style: const TextStyle(
                                fontSize: 13,
                                color: InvoxTheme.inkPrimary,
                              ),
                              decoration: InputDecoration(
                                isDense: true,
                                filled: true,
                                fillColor: InvoxTheme.surface,
                                hintText: _defaultTabName,
                                contentPadding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 8,
                                ),
                                border: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(8),
                                  borderSide: const BorderSide(
                                    color: InvoxTheme.border,
                                  ),
                                ),
                                enabledBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(8),
                                  borderSide: const BorderSide(
                                    color: InvoxTheme.border,
                                  ),
                                ),
                                focusedBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(8),
                                  borderSide: const BorderSide(
                                    color: InvoxTheme.inkPrimary,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(height: 8),
                          Row(
                            children: [
                              Expanded(
                                child: OutlinedButton(
                                  key: const Key('cancel-create-sheet-btn'),
                                  onPressed: _busy
                                      ? null
                                      : () => setState(
                                          () => _showCreateForm = false,
                                        ),
                                  style: OutlinedButton.styleFrom(
                                    foregroundColor: InvoxTheme.inkSecondary,
                                    side: const BorderSide(
                                      color: InvoxTheme.border,
                                    ),
                                    padding: const EdgeInsets.symmetric(
                                      vertical: 8,
                                    ),
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(8),
                                    ),
                                  ),
                                  child: const Text(
                                    '取消',
                                    style: TextStyle(fontSize: 12),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: FilledButton(
                                  key: const Key('confirm-create-sheet-btn'),
                                  onPressed: _busy
                                      ? null
                                      : _confirmCreateSpreadsheet,
                                  style: FilledButton.styleFrom(
                                    backgroundColor: InvoxTheme.inkPrimary,
                                    foregroundColor: InvoxTheme.surface,
                                    padding: const EdgeInsets.symmetric(
                                      vertical: 8,
                                    ),
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(8),
                                    ),
                                  ),
                                  child: Text(
                                    _busy ? '建立中…' : '建立並連結',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    )
                  else
                    FilledButton.icon(
                      key: const Key('create-invox-sheet-btn'),
                      onPressed: _busy ? null : _openCreateForm,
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
                        '新建試算表',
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
                  const SizedBox(height: 10),
                  InkWell(
                    key: const Key('toggle-existing-sheets-btn'),
                    onTap: _toggleExistingPicker,
                    borderRadius: BorderRadius.circular(8),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            target != null ? '切換其他既有試算表' : '挑選既有試算表',
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: InvoxTheme.inkSecondary,
                            ),
                          ),
                          Icon(
                            _showExistingPicker
                                ? Icons.expand_less
                                : Icons.expand_more,
                            size: 16,
                            color: InvoxTheme.inkSecondary,
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (_showExistingPicker) ...[
                    const SizedBox(height: 6),
                    Flexible(
                      child: _loadingSheets
                          ? const Center(
                              child: Padding(
                                padding: EdgeInsets.all(16),
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                ),
                              ),
                            )
                          : _pickedSheet != null
                          ? Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Row(
                                  children: [
                                    InkWell(
                                      key: const Key('back-to-sheets-list-btn'),
                                      onTap: _busy
                                          ? null
                                          : () => setState(() {
                                              _pickedSheet = null;
                                              _tabsForPickedSheet = const [];
                                            }),
                                      borderRadius: BorderRadius.circular(6),
                                      child: const Padding(
                                        padding: EdgeInsets.symmetric(
                                          horizontal: 4,
                                          vertical: 2,
                                        ),
                                        child: Icon(
                                          Icons.arrow_back_ios_new_rounded,
                                          size: 13,
                                          color: InvoxTheme.inkSecondary,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 4),
                                    Expanded(
                                      child: Text(
                                        '選擇「${_pickedSheet!.spreadsheetTitle}」的工作表：',
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w600,
                                          color: InvoxTheme.inkPrimary,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 8),
                                Wrap(
                                  spacing: 6,
                                  runSpacing: 6,
                                  children: [
                                    for (final tab in _tabsForPickedSheet)
                                      OutlinedButton(
                                        onPressed: _busy
                                            ? null
                                            : () => _selectTab(
                                                _pickedSheet!,
                                                tab,
                                              ),
                                        style: OutlinedButton.styleFrom(
                                          backgroundColor:
                                              target?.spreadsheetId ==
                                                      _pickedSheet!
                                                          .spreadsheetId &&
                                                  target?.sheetTabName == tab
                                              ? InvoxTheme.emeraldSurface
                                              : null,
                                          side: BorderSide(
                                            color:
                                                target?.spreadsheetId ==
                                                        _pickedSheet!
                                                            .spreadsheetId &&
                                                    target?.sheetTabName == tab
                                                ? InvoxTheme.emeraldBorder
                                                : InvoxTheme.border,
                                          ),
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 10,
                                            vertical: 6,
                                          ),
                                          minimumSize: Size.zero,
                                          tapTargetSize:
                                              MaterialTapTargetSize.shrinkWrap,
                                        ),
                                        child: Text(
                                          tab,
                                          style: const TextStyle(
                                            fontSize: 11,
                                            color: InvoxTheme.inkPrimary,
                                          ),
                                        ),
                                      ),
                                  ],
                                ),
                                const SizedBox(height: 10),
                                Row(
                                  children: [
                                    Expanded(
                                      child: TextField(
                                        key: const Key(
                                          'add-existing-sheet-tab-input',
                                        ),
                                        controller: _newExistingTabController,
                                        enabled: !_busy,
                                        onSubmitted: (_) => _busy
                                            ? null
                                            : _createAndSelectTabOnPickedSheet(),
                                        style: const TextStyle(fontSize: 12),
                                        decoration: InputDecoration(
                                          isDense: true,
                                          filled: true,
                                          fillColor: InvoxTheme.background,
                                          hintText: '或輸入新工作表名稱…',
                                          contentPadding:
                                              const EdgeInsets.symmetric(
                                                horizontal: 8,
                                                vertical: 7,
                                              ),
                                          border: OutlineInputBorder(
                                            borderRadius: BorderRadius.circular(
                                              8,
                                            ),
                                            borderSide: const BorderSide(
                                              color: InvoxTheme.border,
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    OutlinedButton(
                                      key: const Key(
                                        'add-existing-sheet-tab-btn',
                                      ),
                                      onPressed: _busy
                                          ? null
                                          : _createAndSelectTabOnPickedSheet,
                                      style: OutlinedButton.styleFrom(
                                        foregroundColor: InvoxTheme.inkPrimary,
                                        side: const BorderSide(
                                          color: InvoxTheme.border,
                                        ),
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 7,
                                        ),
                                        minimumSize: Size.zero,
                                        tapTargetSize:
                                            MaterialTapTargetSize.shrinkWrap,
                                      ),
                                      child: const Text(
                                        '＋ 新增工作表',
                                        style: TextStyle(fontSize: 11),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            )
                          : _availableSheets.isEmpty
                          ? const Padding(
                              padding: EdgeInsets.symmetric(vertical: 12),
                              child: Text(
                                '尚無可挑選的既有試算表',
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  fontSize: 11,
                                  color: InvoxTheme.inkMuted,
                                ),
                              ),
                            )
                          : ListView.separated(
                              shrinkWrap: true,
                              itemCount: _availableSheets.length,
                              separatorBuilder: (_, _) =>
                                  const SizedBox(height: 6),
                              itemBuilder: (context, index) {
                                final sheet = _availableSheets[index];
                                final isCurrent =
                                    target?.spreadsheetId ==
                                    sheet.spreadsheetId;
                                return InkWell(
                                  onTap: () => _inspectTabs(sheet),
                                  borderRadius: BorderRadius.circular(8),
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 10,
                                      vertical: 8,
                                    ),
                                    decoration: BoxDecoration(
                                      color: isCurrent
                                          ? InvoxTheme.emeraldSurface
                                          : InvoxTheme.background,
                                      borderRadius: BorderRadius.circular(8),
                                      border: Border.all(
                                        color: isCurrent
                                            ? InvoxTheme.emeraldBorder
                                            : InvoxTheme.border,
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
                                        if (isCurrent) ...[
                                          const SizedBox(width: 6),
                                          const Text(
                                            '目前連結',
                                            style: TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.w700,
                                              color: InvoxTheme.emerald,
                                            ),
                                          ),
                                        ],
                                        const SizedBox(width: 4),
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
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
