import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../../domain/models.dart';
import '../../services/share_service.dart';
import '../theme/invox_theme.dart';

/// Opens the mobile Batch Manager bottom sheet supporting:
/// - Creating a new batch (button placed to the left of the close `×`)
/// - Ending the currently active batch (`結束批次` -> switches to `尚未建立批次`)
/// - Switching to any history batch (`開啟`)
/// - Inline renaming of any batch by tapping its name
/// - Checkbox-only click & press-and-drag continuous multi-select
/// - Multi-select merged PDF export, multi-tab Google Sheets export, and delete
Future<void> showMobileBatchManagerSheet(
  BuildContext context, {
  required InvoxAppController controller,
  required ValueChanged<String> onStatusMessage,
}) async {
  await controller.ensureHistoryLoaded();
  if (!context.mounted) return;
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => FractionallySizedBox(
      heightFactor: 0.82,
      child: _MobileBatchManagerSheet(
        controller: controller,
        onStatusMessage: onStatusMessage,
      ),
    ),
  );
}

class _MobileBatchManagerSheet extends StatefulWidget {
  const _MobileBatchManagerSheet({
    required this.controller,
    required this.onStatusMessage,
  });

  final InvoxAppController controller;
  final ValueChanged<String> onStatusMessage;

  @override
  State<_MobileBatchManagerSheet> createState() =>
      _MobileBatchManagerSheetState();
}

class _MobileBatchManagerSheetState extends State<_MobileBatchManagerSheet> {
  final Set<String> _selectedIds = <String>{};
  final Map<String, GlobalKey> _rowKeys = <String, GlobalKey>{};
  final TextEditingController _renameController = TextEditingController();

  bool? _dragSelectTarget;
  int? _dragStartIndex;
  Set<String> _dragInitialSelection = <String>{};
  String? _renamingBatchId;
  bool _busy = false;

  @override
  void dispose() {
    _renameController.dispose();
    super.dispose();
  }

  List<Batch> _allBatches() {
    final active = widget.controller.activeBatch;
    return <Batch>[
      ?active,
      ...widget.controller.historyBatches.where((b) => b.id != active?.id),
    ];
  }

  void _beginCheckboxDrag(List<Batch> batches, int index) {
    if (_busy || index < 0 || index >= batches.length) return;
    final id = batches[index].id;
    final targetChecked = !_selectedIds.contains(id);
    setState(() {
      _dragStartIndex = index;
      _dragSelectTarget = targetChecked;
      _dragInitialSelection = Set<String>.of(_selectedIds);
      if (targetChecked) {
        _selectedIds.add(id);
      } else {
        _selectedIds.remove(id);
      }
    });
  }

  void _updateCheckboxDrag(List<Batch> batches, double globalDy) {
    final startIdx = _dragStartIndex;
    final targetChecked = _dragSelectTarget;
    if (startIdx == null || targetChecked == null) return;
    int? hoveredIndex;
    for (var i = 0; i < batches.length; i++) {
      final renderObj = _rowKeys[batches[i].id]?.currentContext
          ?.findRenderObject();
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
      final id = batches[i].id;
      if (targetChecked) {
        next.add(id);
      } else {
        next.remove(id);
      }
    }
    if (next.length != _selectedIds.length || !next.containsAll(_selectedIds)) {
      setState(() {
        _selectedIds
          ..clear()
          ..addAll(next);
      });
    }
  }

  void _endCheckboxDrag() {
    _dragStartIndex = null;
    _dragSelectTarget = null;
    _dragInitialSelection = <String>{};
  }

  void _startRename(Batch batch) {
    if (_busy) return;
    setState(() {
      _renamingBatchId = batch.id;
      _renameController.text = batch.name;
      _renameController.selection = TextSelection(
        baseOffset: 0,
        extentOffset: batch.name.length,
      );
    });
  }

  Future<void> _commitRename(Batch batch) async {
    final trimmed = _renameController.text.trim();
    if (trimmed.isEmpty || trimmed == batch.name) {
      setState(() => _renamingBatchId = null);
      return;
    }
    setState(() => _busy = true);
    try {
      await widget.controller.renameBatch(batch.id, trimmed);
      if (mounted) {
        setState(() => _renamingBatchId = null);
        widget.onStatusMessage('已更新批次名稱：$trimmed');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handleCreateNewBatch() async {
    final createdName = await showDialog<String>(
      context: context,
      builder: (_) => _BatchTextPromptDialog(
        dialogKey: const Key('mobile-create-batch-dialog'),
        inputKey: const Key('mobile-create-batch-input'),
        confirmKey: const Key('mobile-create-batch-confirm-btn'),
        title: '建立新批次',
        initialValue: widget.controller.defaultBatchName,
        confirmLabel: '建立並開啟',
      ),
    );
    if (createdName == null || createdName.isEmpty || !mounted) return;
    setState(() => _busy = true);
    try {
      if (widget.controller.activeBatch != null) {
        await widget.controller.endActiveBatch();
      }
      await widget.controller.startBatch(createdName);
      if (!mounted) return;
      widget.onStatusMessage('已建立並開啟「$createdName」');
      Navigator.of(context).pop();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handleEndActiveBatch(Batch batch) async {
    setState(() => _busy = true);
    try {
      await widget.controller.endActiveBatch();
      if (!mounted) return;
      widget.onStatusMessage('已結束批次「${batch.name}」');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handleOpenHistoryBatch(Batch batch) async {
    setState(() => _busy = true);
    try {
      if (widget.controller.activeBatch != null &&
          widget.controller.activeBatch!.id != batch.id) {
        await widget.controller.endActiveBatch();
      }
      await widget.controller.reopenHistoryBatch(batch.id);
      if (!mounted) return;
      widget.onStatusMessage('已切換至「${batch.name}」');
      Navigator.of(context).pop();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handleExportMergedPdf(List<Batch> selected) async {
    final nonEmpty = selected.where((b) => b.documents.isNotEmpty).toList();
    if (nonEmpty.isEmpty) {
      widget.onStatusMessage('選取的批次沒有可匯出的發票');
      return;
    }
    setState(() => _busy = true);
    try {
      final Batch target;
      if (nonEmpty.length == 1) {
        target = nonEmpty.first;
      } else {
        target = Batch(
          id: 'merged-${DateTime.now().millisecondsSinceEpoch}',
          name: 'Invox 批次合併 ${widget.controller.defaultBatchName}',
          createdAt: DateTime.now(),
          documents: [for (final b in nonEmpty) ...b.documents],
        );
      }
      await widget.controller.exportBatchPdf(
        target,
        destination: ShareDestination.files,
      );
      if (!mounted) return;
      widget.onStatusMessage(
        nonEmpty.length == 1
            ? '已匯出 PDF（共 ${target.documents.length} 張）'
            : '已將 ${nonEmpty.length} 個批次合併匯出為 1 份 PDF（共 ${target.documents.length} 張）',
      );
    } catch (e) {
      if (mounted) widget.onStatusMessage('匯出 PDF 失敗：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handleExportSheets(List<Batch> selected) async {
    if (selected.isEmpty) return;
    final defaultTitle = selected.length == 1
        ? selected.first.name
        : 'Invox 批次匯出 ${widget.controller.defaultBatchName}';
    final chosenTitle = await showDialog<String>(
      context: context,
      builder: (_) => _BatchTextPromptDialog(
        dialogKey: const Key('mobile-export-sheets-dialog'),
        inputKey: const Key('mobile-export-sheets-input'),
        confirmKey: const Key('mobile-export-sheets-confirm-btn'),
        title: '匯出至 Google Sheets（${selected.length} 個分頁）',
        initialValue: defaultTitle,
        confirmLabel: '建立並匯出',
      ),
    );
    if (chosenTitle == null || chosenTitle.isEmpty || !mounted) return;
    setState(() => _busy = true);
    try {
      final created = await widget.controller.exportBatchesToGoogleSheet(
        title: chosenTitle,
        batches: selected,
      );
      if (!mounted) return;
      widget.onStatusMessage(
        '已匯出至「${created.spreadsheetTitle}」（共 ${selected.length} 個分頁）',
      );
    } catch (e) {
      if (mounted) widget.onStatusMessage('匯出至 Google Sheets 失敗：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handleDeleteSelected(List<Batch> allBatches) async {
    final activeId = widget.controller.activeBatch?.id;
    final deletable = allBatches
        .where((b) => _selectedIds.contains(b.id) && b.id != activeId)
        .toList();
    if (deletable.isEmpty) {
      widget.onStatusMessage('無法刪除目前作業中的批次，請先結束批次');
      return;
    }
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: InvoxTheme.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        title: const Text(
          '刪除歷史批次',
          style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
        ),
        content: Text(
          '確定要刪除已選取的 ${deletable.length} 個歷史批次？此操作無法復原。',
          style: const TextStyle(fontSize: 13),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            key: const Key('mobile-batch-delete-confirm-btn'),
            onPressed: () => Navigator.of(ctx).pop(true),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
              foregroundColor: Colors.white,
            ),
            child: const Text('確認刪除'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _busy = true);
    try {
      for (final b in deletable) {
        await widget.controller.deleteHistoryBatch(b.id);
        _selectedIds.remove(b.id);
      }
      if (mounted) widget.onStatusMessage('已刪除 ${deletable.length} 個歷史批次');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.controller,
      builder: (context, _) {
        final batches = _allBatches();
        final activeId = widget.controller.activeBatch?.id;
        final selectedBatches = batches
            .where((b) => _selectedIds.contains(b.id))
            .toList();

        return Container(
          key: const Key('mobile-batch-manager-sheet'),
          decoration: const BoxDecoration(
            color: InvoxTheme.surface,
            borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
          ),
          child: SafeArea(
            top: false,
            child: Column(
              children: [
                const SizedBox(height: 8),
                Container(
                  width: 36,
                  height: 4,
                  decoration: BoxDecoration(
                    color: InvoxTheme.border,
                    borderRadius: BorderRadius.circular(999),
                  ),
                ),
                // Header: title on left, [＋ 建立新批次] + [×] on right
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 10, 12, 10),
                  child: Row(
                    children: [
                      const Expanded(
                        child: Text(
                          '批次管理',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                            color: InvoxTheme.inkPrimary,
                          ),
                        ),
                      ),
                      FilledButton.icon(
                        key: const Key('mobile-batch-create-btn'),
                        onPressed: _busy ? null : _handleCreateNewBatch,
                        style: FilledButton.styleFrom(
                          backgroundColor: InvoxTheme.inkPrimary,
                          foregroundColor: InvoxTheme.surface,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 6,
                          ),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                        icon: const Icon(Icons.add, size: 15),
                        label: const Text(
                          '建立新批次',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      IconButton(
                        key: const Key('mobile-batch-close-btn'),
                        onPressed: () => Navigator.of(context).pop(),
                        icon: const Icon(
                          Icons.close,
                          size: 18,
                          color: InvoxTheme.inkSecondary,
                        ),
                        padding: const EdgeInsets.all(4),
                        constraints: const BoxConstraints(),
                      ),
                    ],
                  ),
                ),
                const Divider(height: 1, color: InvoxTheme.border),
                Expanded(
                  child: batches.isEmpty
                      ? const Center(
                          child: Text(
                            '尚無任何批次，請點擊右上「建立新批次」',
                            style: TextStyle(
                              fontSize: 12,
                              color: InvoxTheme.inkMuted,
                            ),
                          ),
                        )
                      : ListView.separated(
                          padding: const EdgeInsets.all(12),
                          itemCount: batches.length,
                          separatorBuilder: (_, _) => const SizedBox(height: 8),
                          itemBuilder: (context, index) {
                            final batch = batches[index];
                            final isActive = batch.id == activeId;
                            final isSelected = _selectedIds.contains(batch.id);
                            final isRenaming = _renamingBatchId == batch.id;
                            final rowKey = _rowKeys.putIfAbsent(
                              batch.id,
                              () => GlobalKey(
                                debugLabel: 'mobile-batch-row-${batch.id}',
                              ),
                            );
                            return Container(
                              key: rowKey,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 10,
                              ),
                              decoration: BoxDecoration(
                                color: isSelected
                                    ? const Color(0xFFF8FAFC)
                                    : InvoxTheme.surface,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(
                                  color: isSelected
                                      ? InvoxTheme.inkPrimary
                                      : InvoxTheme.border,
                                ),
                              ),
                              child: Row(
                                children: [
                                  // Left checkbox only (click + vertical drag)
                                  Listener(
                                    key: Key('mobile-batch-check-${batch.id}'),
                                    behavior: HitTestBehavior.opaque,
                                    onPointerDown: (_) =>
                                        _beginCheckboxDrag(batches, index),
                                    onPointerMove: (e) => _updateCheckboxDrag(
                                      batches,
                                      e.position.dy,
                                    ),
                                    onPointerUp: (_) => _endCheckboxDrag(),
                                    onPointerCancel: (_) => _endCheckboxDrag(),
                                    child: GestureDetector(
                                      behavior: HitTestBehavior.opaque,
                                      onVerticalDragStart: (_) {},
                                      onVerticalDragUpdate: (_) {},
                                      child: Padding(
                                        padding: const EdgeInsets.all(4),
                                        child: Icon(
                                          isSelected
                                              ? Icons.check_box
                                              : Icons.check_box_outline_blank,
                                          size: 20,
                                          color: isSelected
                                              ? InvoxTheme.inkPrimary
                                              : InvoxTheme.inkSecondary,
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            if (isRenaming)
                                              Expanded(
                                                child: Row(
                                                  children: [
                                                    Expanded(
                                                      child: TextField(
                                                        key: Key(
                                                          'mobile-batch-rename-input-${batch.id}',
                                                        ),
                                                        controller:
                                                            _renameController,
                                                        autofocus: true,
                                                        style: const TextStyle(
                                                          fontSize: 13,
                                                          fontWeight:
                                                              FontWeight.w600,
                                                          color: InvoxTheme
                                                              .inkPrimary,
                                                        ),
                                                        decoration:
                                                            const InputDecoration(
                                                              isDense: true,
                                                              filled: true,
                                                              fillColor:
                                                                  InvoxTheme
                                                                      .background,
                                                              contentPadding:
                                                                  EdgeInsets.symmetric(
                                                                    horizontal:
                                                                        6,
                                                                    vertical: 4,
                                                                  ),
                                                              border:
                                                                  OutlineInputBorder(),
                                                            ),
                                                        onSubmitted: (_) =>
                                                            _commitRename(
                                                              batch,
                                                            ),
                                                      ),
                                                    ),
                                                    InkWell(
                                                      key: const Key(
                                                        'mobile-batch-rename-confirm-btn',
                                                      ),
                                                      onTap: _busy
                                                          ? null
                                                          : () => _commitRename(
                                                              batch,
                                                            ),
                                                      child: const Padding(
                                                        padding: EdgeInsets.all(
                                                          3,
                                                        ),
                                                        child: Icon(
                                                          Icons.check,
                                                          size: 16,
                                                          color: InvoxTheme
                                                              .emerald,
                                                        ),
                                                      ),
                                                    ),
                                                    InkWell(
                                                      onTap: () => setState(
                                                        () => _renamingBatchId =
                                                            null,
                                                      ),
                                                      child: const Padding(
                                                        padding: EdgeInsets.all(
                                                          3,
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
                                                ),
                                              )
                                            else
                                              Flexible(
                                                child: InkWell(
                                                  key: Key(
                                                    'mobile-batch-name-${batch.id}',
                                                  ),
                                                  onTap: _busy
                                                      ? null
                                                      : () =>
                                                            _startRename(batch),
                                                  borderRadius:
                                                      BorderRadius.circular(4),
                                                  child: Text(
                                                    batch.name,
                                                    overflow:
                                                        TextOverflow.ellipsis,
                                                    style: const TextStyle(
                                                      fontSize: 13,
                                                      fontWeight:
                                                          FontWeight.w600,
                                                      color:
                                                          InvoxTheme.inkPrimary,
                                                    ),
                                                  ),
                                                ),
                                              ),
                                            if (isActive && !isRenaming) ...[
                                              const SizedBox(width: 6),
                                              Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                      horizontal: 6,
                                                      vertical: 1,
                                                    ),
                                                decoration: BoxDecoration(
                                                  color:
                                                      InvoxTheme.emeraldSurface,
                                                  borderRadius:
                                                      BorderRadius.circular(
                                                        999,
                                                      ),
                                                  border: Border.all(
                                                    color: InvoxTheme
                                                        .emeraldBorder,
                                                  ),
                                                ),
                                                child: const Text(
                                                  '作業中',
                                                  style: TextStyle(
                                                    fontSize: 10,
                                                    fontWeight: FontWeight.w600,
                                                    color: InvoxTheme.emerald,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ],
                                        ),
                                        const SizedBox(height: 3),
                                        Text(
                                          '${batch.documents.length} 張發票 · NT\$ ${batch.totalAmount}',
                                          style: const TextStyle(
                                            fontSize: 11,
                                            color: InvoxTheme.inkSecondary,
                                          ),
                                        ),
                                        const SizedBox(height: 3),
                                        if (batch.sheetTarget != null)
                                          Row(
                                            children: [
                                              const Icon(
                                                Icons.table_chart_outlined,
                                                size: 11,
                                                color: InvoxTheme.emerald,
                                              ),
                                              const SizedBox(width: 4),
                                              Expanded(
                                                child: Text(
                                                  '${batch.sheetTarget!.spreadsheetTitle} / ${batch.sheetTarget!.sheetTabName}',
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                  style: const TextStyle(
                                                    fontSize: 11,
                                                    color: InvoxTheme.emerald,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          )
                                        else
                                          const Text(
                                            '未連結試算表',
                                            style: TextStyle(
                                              fontSize: 11,
                                              color: InvoxTheme.inkMuted,
                                            ),
                                          ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  if (isActive)
                                    OutlinedButton(
                                      key: const Key('mobile-batch-end-btn'),
                                      onPressed: _busy
                                          ? null
                                          : () => _handleEndActiveBatch(batch),
                                      style: OutlinedButton.styleFrom(
                                        foregroundColor: const Color(
                                          0xFFD97706,
                                        ),
                                        side: const BorderSide(
                                          color: Color(0xFFFCD34D),
                                        ),
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 8,
                                          vertical: 5,
                                        ),
                                        minimumSize: Size.zero,
                                        tapTargetSize:
                                            MaterialTapTargetSize.shrinkWrap,
                                        shape: RoundedRectangleBorder(
                                          borderRadius: BorderRadius.circular(
                                            6,
                                          ),
                                        ),
                                      ),
                                      child: const Text(
                                        '結束批次',
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                    )
                                  else
                                    OutlinedButton(
                                      key: Key('mobile-batch-open-${batch.id}'),
                                      onPressed: _busy
                                          ? null
                                          : () =>
                                                _handleOpenHistoryBatch(batch),
                                      style: OutlinedButton.styleFrom(
                                        foregroundColor: InvoxTheme.inkPrimary,
                                        side: const BorderSide(
                                          color: InvoxTheme.border,
                                        ),
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 5,
                                        ),
                                        minimumSize: Size.zero,
                                        tapTargetSize:
                                            MaterialTapTargetSize.shrinkWrap,
                                        shape: RoundedRectangleBorder(
                                          borderRadius: BorderRadius.circular(
                                            6,
                                          ),
                                        ),
                                      ),
                                      child: const Text(
                                        '開啟',
                                        style: TextStyle(fontSize: 11),
                                      ),
                                    ),
                                  ],
                              ),
                            );
                          },
                        ),
                ),
                if (widget.controller.hasLanPeerConnected &&
                    widget.controller.peerBatches.any(
                      (p) => !batches.any((b) => b.id == p.id),
                    )) ...[
                  const Divider(height: 1, color: InvoxTheme.border),
                  Container(
                    width: double.infinity,
                    color: InvoxTheme.background,
                    padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          '來自 ${widget.controller.lanPeerDeviceName.isEmpty ? '電腦端' : widget.controller.lanPeerDeviceName} 的批次',
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: InvoxTheme.inkSecondary,
                          ),
                        ),
                        const SizedBox(height: 6),
                        ConstrainedBox(
                          constraints: const BoxConstraints(maxHeight: 140),
                          child: ListView.separated(
                            shrinkWrap: true,
                            itemCount: widget.controller.peerBatches
                                .where((p) => !batches.any((b) => b.id == p.id))
                                .length,
                            separatorBuilder: (_, _) =>
                                const SizedBox(height: 6),
                            itemBuilder: (context, idx) {
                              final peerOnly = widget.controller.peerBatches
                                  .where(
                                    (p) => !batches.any((b) => b.id == p.id),
                                  )
                                  .toList();
                              final peer = peerOnly[idx];
                              return Container(
                                key: Key('mobile-peer-batch-${peer.id}'),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 8,
                                ),
                                decoration: BoxDecoration(
                                  color: InvoxTheme.surface,
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(
                                    color: InvoxTheme.emeraldBorder,
                                  ),
                                ),
                                child: Row(
                                  children: [
                                    const Icon(
                                      Icons.computer,
                                      size: 15,
                                      color: InvoxTheme.emerald,
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            peer.name,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                              color: InvoxTheme.inkPrimary,
                                            ),
                                          ),
                                          Text(
                                            '${peer.documentCount} 張發票 · NT\$ ${peer.totalAmount}',
                                            style: const TextStyle(
                                              fontSize: 10,
                                              color: InvoxTheme.inkSecondary,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    FilledButton(
                                      key: Key(
                                        'mobile-open-peer-batch-${peer.id}',
                                      ),
                                      onPressed: _busy
                                          ? null
                                          : () async {
                                              await widget.controller
                                                  .openPeerBatch(peer.id);
                                              if (context.mounted) {
                                                widget.onStatusMessage(
                                                  '正在同步開啟「${peer.name}」…',
                                                );
                                                Navigator.of(context).pop();
                                              }
                                            },
                                      style: FilledButton.styleFrom(
                                        backgroundColor: InvoxTheme.emerald,
                                        foregroundColor: Colors.white,
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 5,
                                        ),
                                        minimumSize: Size.zero,
                                        tapTargetSize:
                                            MaterialTapTargetSize.shrinkWrap,
                                      ),
                                      child: const Text(
                                        '開啟並同步',
                                        style: TextStyle(fontSize: 11),
                                      ),
                                    ),
                                  ],
                                ),
                              );
                            },
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
                if (selectedBatches.isNotEmpty)
                  Container(
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
                    decoration: const BoxDecoration(
                      color: InvoxTheme.background,
                      border: Border(top: BorderSide(color: InvoxTheme.border)),
                    ),
                    child: Row(
                      children: [
                        Text(
                          '已選 ${selectedBatches.length}',
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            color: InvoxTheme.inkSecondary,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: OutlinedButton(
                            key: const Key('mobile-batch-export-pdf-btn'),
                            onPressed: _busy
                                ? null
                                : () => _handleExportMergedPdf(selectedBatches),
                            style: OutlinedButton.styleFrom(
                              foregroundColor: InvoxTheme.inkPrimary,
                              padding: const EdgeInsets.symmetric(vertical: 8),
                              minimumSize: Size.zero,
                            ),
                            child: const Text(
                              '匯出 PDF',
                              style: TextStyle(fontSize: 11),
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: FilledButton(
                            key: const Key('mobile-batch-export-sheets-btn'),
                            onPressed: _busy
                                ? null
                                : () => _handleExportSheets(selectedBatches),
                            style: FilledButton.styleFrom(
                              backgroundColor: InvoxTheme.inkPrimary,
                              foregroundColor: InvoxTheme.surface,
                              padding: const EdgeInsets.symmetric(vertical: 8),
                              minimumSize: Size.zero,
                            ),
                            child: const Text(
                              '匯出 Sheets',
                              style: TextStyle(fontSize: 11),
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        IconButton(
                          key: const Key('mobile-batch-delete-btn'),
                          tooltip: '刪除已選歷史批次',
                          onPressed: _busy
                              ? null
                              : () => _handleDeleteSelected(batches),
                          icon: const Icon(
                            Icons.delete_outline,
                            size: 18,
                            color: Color(0xFFDC2626),
                          ),
                          padding: const EdgeInsets.all(6),
                          constraints: const BoxConstraints(),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _BatchTextPromptDialog extends StatefulWidget {
  const _BatchTextPromptDialog({
    required this.dialogKey,
    required this.inputKey,
    required this.confirmKey,
    required this.title,
    required this.initialValue,
    required this.confirmLabel,
  });

  final Key dialogKey;
  final Key inputKey;
  final Key confirmKey;
  final String title;
  final String initialValue;
  final String confirmLabel;

  @override
  State<_BatchTextPromptDialog> createState() => _BatchTextPromptDialogState();
}

class _BatchTextPromptDialogState extends State<_BatchTextPromptDialog> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.initialValue);
  }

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
      key: widget.dialogKey,
      backgroundColor: InvoxTheme.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      title: Text(
        widget.title,
        style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
      ),
      content: TextField(
        key: widget.inputKey,
        controller: _controller,
        autofocus: true,
        textInputAction: TextInputAction.done,
        onSubmitted: (_) => _submit(),
        style: const TextStyle(fontSize: 13),
        decoration: const InputDecoration(
          isDense: true,
          border: OutlineInputBorder(),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        FilledButton(
          key: widget.confirmKey,
          onPressed: _submit,
          style: FilledButton.styleFrom(
            backgroundColor: InvoxTheme.inkPrimary,
            foregroundColor: InvoxTheme.surface,
          ),
          child: Text(widget.confirmLabel),
        ),
      ],
    );
  }
}
