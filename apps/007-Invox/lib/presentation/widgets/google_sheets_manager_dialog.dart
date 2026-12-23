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
  final TextEditingController _renameSheetController = TextEditingController();
  final TextEditingController _renameTabController = TextEditingController();

  List<SpreadsheetTarget> _availableSheets = const [];
  final Map<String, List<String>> _tabsBySheetId = <String, List<String>>{};
  String? _expandedSheetId;
  bool _loadingTabs = false;
  bool _loadingSheets = false;
  bool _manageExistingMode = false;
  final Set<String> _selectedManageSheetIds = <String>{};
  final Map<String, GlobalKey> _sheetItemKeys = <String, GlobalKey>{};
  bool? _dragSelectTarget;
  int? _dragStartIndex;
  Set<String> _dragInitialSelection = <String>{};
  String? _renamingSheetId;
  String? _renamingTabSheetId;
  String? _renamingTabName;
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
    _renameSheetController.dispose();
    _renameTabController.dispose();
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
      _expandedSheetId = null;
      _error = null;
    });
    if (next) {
      await _loadExistingSpreadsheets();
    }
  }

  Future<void> _toggleExpandSheet(SpreadsheetTarget sheet) async {
    if (_expandedSheetId == sheet.spreadsheetId) {
      setState(() {
        _expandedSheetId = null;
        _renamingTabSheetId = null;
        _renamingTabName = null;
      });
      return;
    }
    setState(() {
      _expandedSheetId = sheet.spreadsheetId;
      _loadingTabs = true;
      _renamingTabSheetId = null;
      _renamingTabName = null;
      _error = null;
    });
    try {
      final tabs = await widget.controller.listSheetTabs(sheet.spreadsheetId);
      if (!mounted) return;
      setState(() {
        _tabsBySheetId[sheet.spreadsheetId] = tabs;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = _formatSyncError(error, '無法讀取工作表分頁'));
    } finally {
      if (mounted) setState(() => _loadingTabs = false);
    }
  }

  Future<void> _showAddTabDialog(SpreadsheetTarget sheet) async {
    final createdName = await showDialog<String>(
      context: context,
      barrierDismissible: true,
      builder: (_) => const _AddWorksheetTabDialog(),
    );
    if (createdName == null || createdName.isEmpty || !mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final createdTab = await widget.controller.addSheetTab(
        spreadsheetId: sheet.spreadsheetId,
        tabName: createdName,
      );
      if (!mounted) return;
      setState(() {
        final existing = List<String>.of(
          _tabsBySheetId[sheet.spreadsheetId] ?? const [],
        );
        if (!existing.contains(createdTab)) {
          existing.add(createdTab);
        }
        _tabsBySheetId[sheet.spreadsheetId] = existing;
      });
      widget.onStatusMessage('已新增工作表：$createdTab');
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
    widget.onStatusMessage('已切換至：${target.spreadsheetTitle} / ${target.sheetTabName}');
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

  Future<void> _confirmDisconnectSpreadsheet() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text(
          '確定要斷開試算表連結？',
          style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
        ),
        content: const Text(
          '斷開後此批次將不再自動同步至該 Google Sheets，既有試算表內的資料不會被刪除。',
          style: TextStyle(fontSize: 13),
        ),
        actions: [
          TextButton(
            key: const Key('cancel-disconnect-sheet-btn'),
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            key: const Key('confirm-disconnect-sheet-btn'),
            onPressed: () => Navigator.of(dialogContext).pop(true),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
              foregroundColor: InvoxTheme.surface,
            ),
            child: const Text('斷開連結'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (_isHistoryBatchMode) {
        await widget.controller.unlinkHistoryBatchSpreadsheet(
          widget.historyBatchId!,
        );
      } else {
        await widget.controller.disconnectSpreadsheetTarget();
      }
    } catch (e) {
      if (mounted) setState(() => _error = '斷開連結失敗：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _exitManageMode() {
    _manageExistingMode = false;
    _selectedManageSheetIds.clear();
    _dragSelectTarget = null;
    _dragStartIndex = null;
    _dragInitialSelection = <String>{};
    _renamingSheetId = null;
    _renamingTabSheetId = null;
    _renamingTabName = null;
  }

  void _beginCheckboxDragSelect(int index) {
    if (index < 0 || index >= _availableSheets.length) return;
    final id = _availableSheets[index].spreadsheetId;
    final targetChecked = !_selectedManageSheetIds.contains(id);
    setState(() {
      _dragStartIndex = index;
      _dragSelectTarget = targetChecked;
      _dragInitialSelection = Set<String>.of(_selectedManageSheetIds);
      if (targetChecked) {
        _selectedManageSheetIds.add(id);
      } else {
        _selectedManageSheetIds.remove(id);
      }
    });
  }

  void _updateCheckboxDragSelect(double globalDy) {
    final startIdx = _dragStartIndex;
    final targetChecked = _dragSelectTarget;
    if (startIdx == null || targetChecked == null) return;
    int? hoveredIndex;
    for (var i = 0; i < _availableSheets.length; i++) {
      final key = _sheetItemKeys[_availableSheets[i].spreadsheetId];
      final ctx = key?.currentContext;
      final renderObj = ctx?.findRenderObject();
      if (renderObj is RenderBox && renderObj.hasSize) {
        final top = renderObj.localToGlobal(Offset.zero).dy;
        final bottom = top + renderObj.size.height;
        if (globalDy >= top && globalDy <= bottom) {
          hoveredIndex = i;
          break;
        }
      }
    }
    if (hoveredIndex == null) return;
    final low = startIdx < hoveredIndex ? startIdx : hoveredIndex;
    final high = startIdx > hoveredIndex ? startIdx : hoveredIndex;
    final next = Set<String>.of(_dragInitialSelection);
    for (var i = low; i <= high; i++) {
      final id = _availableSheets[i].spreadsheetId;
      if (targetChecked) {
        next.add(id);
      } else {
        next.remove(id);
      }
    }
    if (next.length != _selectedManageSheetIds.length ||
        !next.containsAll(_selectedManageSheetIds)) {
      setState(() {
        _selectedManageSheetIds
          ..clear()
          ..addAll(next);
      });
    }
  }

  void _endCheckboxDragSelect() {
    _dragStartIndex = null;
    _dragSelectTarget = null;
    _dragInitialSelection = <String>{};
  }

  Future<void> _confirmRemoveSelectedSheets() async {
    final ids = _selectedManageSheetIds.toList();
    if (ids.isEmpty) return;
    final choice = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(
          '移除已選取的試算表（${ids.length} 份）',
          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
        ),
        content: const Text(
          '請選擇要僅在程式中移除（保留 Google 雲端檔案），或連同 Google Sheets 檔案一起移至垃圾桶。',
          style: TextStyle(fontSize: 13),
        ),
        actions: [
          TextButton(
            key: const Key('cancel-remove-sheets-btn'),
            onPressed: () => Navigator.of(dialogContext).pop('cancel'),
            child: const Text('取消'),
          ),
          OutlinedButton(
            key: const Key('remove-sheets-app-only-btn'),
            onPressed: () => Navigator.of(dialogContext).pop('app_only'),
            child: const Text('僅在程式中移除'),
          ),
          FilledButton(
            key: const Key('remove-sheets-with-drive-btn'),
            onPressed: () => Navigator.of(dialogContext).pop('with_drive'),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
              foregroundColor: InvoxTheme.surface,
            ),
            child: const Text('連同 Google Sheets 一起移除'),
          ),
        ],
      ),
    );
    if (choice == null || choice == 'cancel' || !mounted) return;
    final alsoTrash = choice == 'with_drive';
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.controller.removeSpreadsheetsFromApp(
        ids,
        alsoTrashInGoogleDrive: alsoTrash,
      );
      if (!mounted) return;
      setState(() {
        _availableSheets = _availableSheets
            .where((s) => !ids.contains(s.spreadsheetId))
            .toList();
        _selectedManageSheetIds.removeAll(ids);
        if (_expandedSheetId != null && ids.contains(_expandedSheetId)) {
          _expandedSheetId = null;
        }
        for (final id in ids) {
          _tabsBySheetId.remove(id);
        }
      });
      widget.onStatusMessage(
        alsoTrash
            ? '已移除 ${ids.length} 份試算表並移至 Google 雲端硬碟垃圾桶'
            : '已從程式中移除 ${ids.length} 份試算表',
      );
    } catch (e) {
      if (mounted) {
        setState(() => _error = _formatSyncError(e, '移除試算表失敗'));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _startRenameSpreadsheet(SpreadsheetTarget sheet) {
    setState(() {
      _renamingSheetId = sheet.spreadsheetId;
      _renameSheetController.text = sheet.spreadsheetTitle;
      _renameSheetController.selection = TextSelection(
        baseOffset: 0,
        extentOffset: sheet.spreadsheetTitle.length,
      );
    });
  }

  Future<void> _commitRenameSpreadsheet(SpreadsheetTarget sheet) async {
    final trimmed = _renameSheetController.text.trim();
    if (trimmed.isEmpty || trimmed == sheet.spreadsheetTitle) {
      setState(() => _renamingSheetId = null);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final renamed = await widget.controller.renameSpreadsheet(
        spreadsheetId: sheet.spreadsheetId,
        newTitle: trimmed,
      );
      if (!mounted) return;
      setState(() {
        _availableSheets = [
          for (final s in _availableSheets)
            if (s.spreadsheetId == sheet.spreadsheetId)
              s.copyWith(spreadsheetTitle: renamed)
            else
              s,
        ];
        _renamingSheetId = null;
      });
      widget.onStatusMessage('已更新試算表檔名：$renamed');
    } catch (e) {
      if (mounted) {
        setState(() => _error = _formatSyncError(e, '修改試算表檔名失敗'));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _startRenameTab(String spreadsheetId, String tab) {
    setState(() {
      _renamingTabSheetId = spreadsheetId;
      _renamingTabName = tab;
      _renameTabController.text = tab;
      _renameTabController.selection = TextSelection(
        baseOffset: 0,
        extentOffset: tab.length,
      );
    });
  }

  Future<void> _commitRenameTab(
    SpreadsheetTarget sheet,
    String oldTabName,
  ) async {
    final trimmed = _renameTabController.text.trim();
    if (trimmed.isEmpty || trimmed == oldTabName) {
      setState(() {
        _renamingTabSheetId = null;
        _renamingTabName = null;
      });
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final renamed = await widget.controller.renameSheetTab(
        spreadsheetId: sheet.spreadsheetId,
        oldTabName: oldTabName,
        newTabName: trimmed,
      );
      if (!mounted) return;
      setState(() {
        final existing = _tabsBySheetId[sheet.spreadsheetId] ?? const [];
        _tabsBySheetId[sheet.spreadsheetId] = [
          for (final t in existing) t == oldTabName ? renamed : t,
        ];
        _renamingTabSheetId = null;
        _renamingTabName = null;
      });
      widget.onStatusMessage('已更新工作表名稱：$renamed');
    } catch (e) {
      if (mounted) {
        setState(() => _error = _formatSyncError(e, '修改工作表名稱失敗'));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _buildExpandedTabsSection(
    SpreadsheetTarget sheet,
    SpreadsheetTarget? target,
  ) {
    final tabs = _tabsBySheetId[sheet.spreadsheetId] ?? const <String>[];
    return Container(
      margin: const EdgeInsets.only(top: 4, left: 14),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
      decoration: BoxDecoration(
        color: InvoxTheme.surface,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: InvoxTheme.border),
      ),
      child: _loadingTabs && !_tabsBySheetId.containsKey(sheet.spreadsheetId)
          ? const Center(
              child: Padding(
                padding: EdgeInsets.all(8),
                child: SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              ),
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                InkWell(
                  key: Key('add-tab-btn-${sheet.spreadsheetId}'),
                  onTap: _busy ? null : () => _showAddTabDialog(sheet),
                  borderRadius: BorderRadius.circular(6),
                  child: const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                    child: Row(
                      children: [
                        Icon(
                          Icons.add,
                          size: 14,
                          color: InvoxTheme.inkSecondary,
                        ),
                        SizedBox(width: 4),
                        Text(
                          '新增工作表',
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
                if (tabs.isNotEmpty)
                  const Divider(height: 6, color: InvoxTheme.border),
                for (final tab in tabs)
                  if (_manageExistingMode &&
                      _renamingTabSheetId == sheet.spreadsheetId &&
                      _renamingTabName == tab)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 2),
                      child: Row(
                        children: [
                          Expanded(
                            child: TextField(
                              key: Key('rename-tab-input-$tab'),
                              controller: _renameTabController,
                              autofocus: true,
                              style: const TextStyle(
                                fontSize: 11,
                                color: InvoxTheme.inkPrimary,
                              ),
                              decoration: const InputDecoration(
                                isDense: true,
                                filled: true,
                                fillColor: InvoxTheme.background,
                                contentPadding: EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 5,
                                ),
                                border: OutlineInputBorder(),
                              ),
                              onSubmitted: (_) => _commitRenameTab(sheet, tab),
                            ),
                          ),
                          const SizedBox(width: 4),
                          InkWell(
                            key: const Key('confirm-rename-tab-btn'),
                            onTap: _busy
                                ? null
                                : () => _commitRenameTab(sheet, tab),
                            child: const Padding(
                              padding: EdgeInsets.all(2),
                              child: Icon(
                                Icons.check,
                                size: 15,
                                color: InvoxTheme.emerald,
                              ),
                            ),
                          ),
                          InkWell(
                            key: const Key('cancel-rename-tab-btn'),
                            onTap: () => setState(() {
                              _renamingTabSheetId = null;
                              _renamingTabName = null;
                            }),
                            child: const Padding(
                              padding: EdgeInsets.all(2),
                              child: Icon(
                                Icons.close,
                                size: 15,
                                color: InvoxTheme.inkSecondary,
                              ),
                            ),
                          ),
                        ],
                      ),
                    )
                  else
                    InkWell(
                      key: Key('tab-chip-$tab'),
                      onTap: _busy
                          ? null
                          : () {
                              if (_manageExistingMode) {
                                _startRenameTab(sheet.spreadsheetId, tab);
                              } else {
                                _selectTab(sheet, tab);
                              }
                            },
                      borderRadius: BorderRadius.circular(6),
                      child: Container(
                        margin: const EdgeInsets.symmetric(vertical: 2),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color:
                              target?.spreadsheetId == sheet.spreadsheetId &&
                                  target?.sheetTabName == tab
                              ? InvoxTheme.emeraldSurface
                              : Colors.transparent,
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(
                                tab,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 11,
                                  color: InvoxTheme.inkPrimary,
                                ),
                              ),
                            ),
                            if (_manageExistingMode)
                              const Icon(
                                Icons.edit_outlined,
                                size: 12,
                                color: InvoxTheme.inkSecondary,
                              )
                            else if (target?.spreadsheetId ==
                                    sheet.spreadsheetId &&
                                target?.sheetTabName == tab)
                              const Icon(
                                Icons.check,
                                size: 13,
                                color: InvoxTheme.emerald,
                              ),
                          ],
                        ),
                      ),
                    ),
              ],
            ),
    );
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
                      child: IntrinsicHeight(
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Row(
                                    children: [
                                      Icon(
                                        Icons.check_circle,
                                        size: 14,
                                        color: InvoxTheme.emerald,
                                      ),
                                      SizedBox(width: 4),
                                      Text(
                                        '已連結',
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w700,
                                          color: InvoxTheme.emerald,
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 6),
                                  Text(
                                    '檔名：${target.spreadsheetTitle}',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w400,
                                      color: InvoxTheme.inkPrimary,
                                    ),
                                  ),
                                  const SizedBox(height: 3),
                                  Text(
                                    '工作表：${target.sheetTabName}',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w400,
                                      color: InvoxTheme.inkPrimary,
                                    ),
                                  ),
                                  const SizedBox(height: 10),
                                  OutlinedButton.icon(
                                    key: const Key(
                                      'disconnect-target-sheet-btn',
                                    ),
                                    onPressed: _busy
                                        ? null
                                        : _confirmDisconnectSpreadsheet,
                                    style: OutlinedButton.styleFrom(
                                      foregroundColor: const Color(0xFFDC2626),
                                      side: const BorderSide(
                                        color: Color(0xFFFCA5A5),
                                      ),
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 10,
                                        vertical: 6,
                                      ),
                                      minimumSize: Size.zero,
                                      tapTargetSize:
                                          MaterialTapTargetSize.shrinkWrap,
                                    ),
                                    icon: const Icon(Icons.link_off, size: 14),
                                    label: const Text(
                                      '斷開連結',
                                      style: TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 12),
                            SizedBox(
                              width: 92,
                              child: OutlinedButton(
                                key: const Key('open-target-sheet-btn'),
                                onPressed: () => _isHistoryBatchMode
                                    ? widget.controller.openSpreadsheetTarget(
                                        target,
                                      )
                                    : widget.controller.openTargetSpreadsheet(),
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: InvoxTheme.sheetsGreen,
                                  backgroundColor: InvoxTheme.surface,
                                  side: const BorderSide(
                                    color: InvoxTheme.emeraldBorder,
                                    width: 1.2,
                                  ),
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 10,
                                  ),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  minimumSize: Size.zero,
                                  tapTargetSize:
                                      MaterialTapTargetSize.shrinkWrap,
                                ),
                                child: const Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    Icon(Icons.open_in_new, size: 22),
                                    SizedBox(height: 6),
                                    Text(
                                      '開啟',
                                      style: TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    )
                  else
                    Container(
                      key: const Key('unlinked-sheet-card'),
                      width: double.infinity,
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: InvoxTheme.background,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: InvoxTheme.border),
                      ),
                      child: const Text(
                        '尚未連結試算表',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: InvoxTheme.inkSecondary,
                        ),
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
                  Row(
                    children: [
                      Expanded(
                        child: InkWell(
                          key: const Key('toggle-existing-sheets-btn'),
                          onTap: () {
                            if (_showExistingPicker) {
                              setState(_exitManageMode);
                            }
                            _toggleExistingPicker();
                          },
                          borderRadius: BorderRadius.circular(8),
                          child: const Padding(
                            padding: EdgeInsets.symmetric(vertical: 4),
                            child: Text(
                              '既有試算表',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w600,
                                color: InvoxTheme.inkSecondary,
                              ),
                            ),
                          ),
                        ),
                      ),
                      if (_showExistingPicker) ...[
                        if (_manageExistingMode &&
                            _selectedManageSheetIds.isNotEmpty) ...[
                          Tooltip(
                            message: '移除已選取的試算表',
                            child: InkWell(
                              key: const Key('delete-selected-sheets-btn'),
                              onTap: _busy
                                  ? null
                                  : _confirmRemoveSelectedSheets,
                              borderRadius: BorderRadius.circular(6),
                              child: const Padding(
                                padding: EdgeInsets.all(4),
                                child: Icon(
                                  Icons.delete_outline,
                                  size: 16,
                                  color: Color(0xFFDC2626),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 4),
                        ],
                        InkWell(
                          key: const Key('manage-existing-sheets-btn'),
                          onTap: _busy
                              ? null
                              : () => setState(() {
                                    if (_manageExistingMode) {
                                      _exitManageMode();
                                    } else {
                                      _manageExistingMode = true;
                                    }
                                  }),
                          borderRadius: BorderRadius.circular(6),
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: _manageExistingMode
                                  ? InvoxTheme.inkPrimary
                                  : Colors.transparent,
                              borderRadius: BorderRadius.circular(6),
                              border: Border.all(
                                color: _manageExistingMode
                                    ? InvoxTheme.inkPrimary
                                    : InvoxTheme.border,
                              ),
                            ),
                            child: Text(
                              '管理',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w600,
                                color: _manageExistingMode
                                    ? InvoxTheme.surface
                                    : InvoxTheme.inkSecondary,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                      ],
                      InkWell(
                        onTap: () {
                          if (_showExistingPicker) {
                            setState(_exitManageMode);
                          }
                          _toggleExistingPicker();
                        },
                        borderRadius: BorderRadius.circular(6),
                        child: Padding(
                          padding: const EdgeInsets.all(2),
                          child: Icon(
                            _showExistingPicker
                                ? Icons.expand_less
                                : Icons.expand_more,
                            size: 16,
                            color: InvoxTheme.inkSecondary,
                          ),
                        ),
                      ),
                    ],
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
                                final isExpanded =
                                    _expandedSheetId == sheet.spreadsheetId;
                                final isChecked = _selectedManageSheetIds
                                    .contains(sheet.spreadsheetId);
                                final isRenaming =
                                    _manageExistingMode &&
                                    _renamingSheetId == sheet.spreadsheetId;
                                final itemKey = _sheetItemKeys.putIfAbsent(
                                  sheet.spreadsheetId,
                                  () => GlobalKey(
                                    debugLabel:
                                        'sheet-item-${sheet.spreadsheetId}',
                                  ),
                                );
                                final rowContent = Container(
                                  key: itemKey,
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 10,
                                    vertical: 8,
                                  ),
                                  decoration: BoxDecoration(
                                    color: isChecked
                                        ? const Color(0xFFFEF2F2)
                                        : isCurrent
                                        ? InvoxTheme.emeraldSurface
                                        : InvoxTheme.background,
                                    borderRadius: BorderRadius.circular(8),
                                    border: Border.all(
                                      color: isChecked
                                          ? const Color(0xFFFCA5A5)
                                          : isCurrent
                                          ? InvoxTheme.emeraldBorder
                                          : InvoxTheme.border,
                                    ),
                                  ),
                                  child: Row(
                                    children: [
                                      if (_manageExistingMode) ...[
                                        Listener(
                                          key: Key(
                                            'manage-sheet-checkbox-${sheet.spreadsheetId}',
                                          ),
                                          behavior: HitTestBehavior.opaque,
                                          onPointerDown: (_) =>
                                              _beginCheckboxDragSelect(index),
                                          onPointerMove: (event) =>
                                              _updateCheckboxDragSelect(
                                                event.position.dy,
                                              ),
                                          onPointerUp: (_) =>
                                              _endCheckboxDragSelect(),
                                          onPointerCancel: (_) =>
                                              _endCheckboxDragSelect(),
                                          child: GestureDetector(
                                            behavior: HitTestBehavior.opaque,
                                            onVerticalDragStart: (_) {},
                                            onVerticalDragUpdate: (_) {},
                                            child: Padding(
                                              padding: const EdgeInsets.only(
                                                right: 8,
                                              ),
                                              child: Icon(
                                                isChecked
                                                    ? Icons.check_box
                                                    : Icons
                                                          .check_box_outline_blank,
                                                size: 18,
                                                color: isChecked
                                                    ? const Color(0xFFDC2626)
                                                    : InvoxTheme.inkSecondary,
                                              ),
                                            ),
                                          ),
                                        ),
                                      ],
                                      Expanded(
                                        child: isRenaming
                                            ? Row(
                                                children: [
                                                  Expanded(
                                                    child: TextField(
                                                      key: Key(
                                                        'rename-sheet-input-${sheet.spreadsheetId}',
                                                      ),
                                                      controller:
                                                          _renameSheetController,
                                                      autofocus: true,
                                                      style: const TextStyle(
                                                        fontSize: 12,
                                                        color: InvoxTheme
                                                            .inkPrimary,
                                                      ),
                                                      decoration:
                                                          const InputDecoration(
                                                            isDense: true,
                                                            filled: true,
                                                            fillColor:
                                                                InvoxTheme
                                                                    .surface,
                                                            contentPadding:
                                                                EdgeInsets.symmetric(
                                                                  horizontal: 6,
                                                                  vertical: 4,
                                                                ),
                                                            border:
                                                                OutlineInputBorder(),
                                                          ),
                                                      onSubmitted: (_) =>
                                                          _commitRenameSpreadsheet(
                                                            sheet,
                                                          ),
                                                    ),
                                                  ),
                                                  const SizedBox(width: 4),
                                                  InkWell(
                                                    key: const Key(
                                                      'confirm-rename-sheet-btn',
                                                    ),
                                                    onTap: _busy
                                                        ? null
                                                        : () =>
                                                              _commitRenameSpreadsheet(
                                                                sheet,
                                                              ),
                                                    child: const Padding(
                                                      padding: EdgeInsets.all(
                                                        2,
                                                      ),
                                                      child: Icon(
                                                        Icons.check,
                                                        size: 16,
                                                        color:
                                                            InvoxTheme.emerald,
                                                      ),
                                                    ),
                                                  ),
                                                  InkWell(
                                                    key: const Key(
                                                      'cancel-rename-sheet-btn',
                                                    ),
                                                    onTap: () => setState(
                                                      () => _renamingSheetId =
                                                          null,
                                                    ),
                                                    child: const Padding(
                                                      padding: EdgeInsets.all(
                                                        2,
                                                      ),
                                                      child: Icon(
                                                        Icons.close,
                                                        size: 16,
                                                        color: InvoxTheme
                                                            .inkSecondary,
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              )
                                            : _manageExistingMode
                                            ? InkWell(
                                                key: Key(
                                                  'rename-sheet-title-${sheet.spreadsheetId}',
                                                ),
                                                onTap: _busy
                                                    ? null
                                                    : () =>
                                                          _startRenameSpreadsheet(
                                                            sheet,
                                                          ),
                                                borderRadius:
                                                    BorderRadius.circular(4),
                                                child: Row(
                                                  children: [
                                                    Flexible(
                                                      child: Text(
                                                        sheet.spreadsheetTitle,
                                                        overflow: TextOverflow
                                                            .ellipsis,
                                                        style: const TextStyle(
                                                          fontSize: 12,
                                                          color: InvoxTheme
                                                              .inkPrimary,
                                                        ),
                                                      ),
                                                    ),
                                                    const SizedBox(width: 4),
                                                    const Icon(
                                                      Icons.edit_outlined,
                                                      size: 12,
                                                      color: InvoxTheme
                                                          .inkSecondary,
                                                    ),
                                                  ],
                                                ),
                                              )
                                            : Text(
                                                sheet.spreadsheetTitle,
                                                overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(
                                                  fontSize: 12,
                                                  color: InvoxTheme.inkPrimary,
                                                ),
                                              ),
                                      ),
                                      if (isCurrent && !isRenaming) ...[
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
                                      if (_manageExistingMode)
                                        InkWell(
                                          key: Key(
                                            'enter-sheet-tabs-${sheet.spreadsheetId}',
                                          ),
                                          onTap: _busy
                                              ? null
                                              : () => _toggleExpandSheet(sheet),
                                          borderRadius: BorderRadius.circular(
                                            6,
                                          ),
                                          child: Padding(
                                            padding: const EdgeInsets.all(2),
                                            child: Icon(
                                              isExpanded
                                                  ? Icons.expand_less
                                                  : Icons.expand_more,
                                              size: 16,
                                              color: InvoxTheme.inkSecondary,
                                            ),
                                          ),
                                        )
                                      else
                                        Icon(
                                          isExpanded
                                              ? Icons.expand_less
                                              : Icons.expand_more,
                                          size: 16,
                                          color: InvoxTheme.inkMuted,
                                        ),
                                    ],
                                  ),
                                );
                                return Column(
                                  crossAxisAlignment:
                                      CrossAxisAlignment.stretch,
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    if (_manageExistingMode)
                                      rowContent
                                    else
                                      InkWell(
                                        onTap: () => _toggleExpandSheet(sheet),
                                        borderRadius: BorderRadius.circular(8),
                                        child: rowContent,
                                      ),
                                    if (isExpanded)
                                      _buildExpandedTabsSection(sheet, target),
                                  ],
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

class _AddWorksheetTabDialog extends StatefulWidget {
  const _AddWorksheetTabDialog();

  @override
  State<_AddWorksheetTabDialog> createState() => _AddWorksheetTabDialogState();
}

class _AddWorksheetTabDialogState extends State<_AddWorksheetTabDialog> {
  final TextEditingController _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() {
    final trimmed = _controller.text.trim();
    if (trimmed.isEmpty) return;
    Navigator.of(context).pop(trimmed);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text(
        '新增工作表',
        style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
      ),
      content: TextField(
        key: const Key('add-tab-dialog-input'),
        controller: _controller,
        autofocus: true,
        textInputAction: TextInputAction.done,
        onSubmitted: (_) => _submit(),
        style: const TextStyle(fontSize: 13, color: InvoxTheme.inkPrimary),
        decoration: InputDecoration(
          isDense: true,
          hintText: '請輸入工作表名稱',
          contentPadding: const EdgeInsets.symmetric(
            horizontal: 10,
            vertical: 8,
          ),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      actions: [
        FilledButton(
          key: const Key('add-tab-dialog-confirm-btn'),
          onPressed: _submit,
          style: FilledButton.styleFrom(
            backgroundColor: InvoxTheme.inkPrimary,
            foregroundColor: InvoxTheme.surface,
          ),
          child: const Text('確定'),
        ),
      ],
    );
  }
}
