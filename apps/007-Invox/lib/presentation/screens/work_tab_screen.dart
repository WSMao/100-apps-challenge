import 'dart:async';

import 'package:flutter/services.dart' show PlatformException;
import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../../domain/models.dart';
import '../../domain/recognition/recognition.dart';
import '../../services/lan_sync_service.dart';
import '../../services/native_scanner_bridge.dart';
import '../theme/invox_theme.dart';
import '../widgets/google_sheets_manager_dialog.dart';
import '../widgets/invoice_edit_sheet.dart';
import '../widgets/mobile_batch_manager_sheet.dart';
import '../widgets/pdf_share_sheet.dart';
import 'invoice_review_screen.dart';
import 'live_scanner_screen.dart';

enum _MobileListTab { all, pending, verified }

enum _MobileSortMode { manual, dateAsc, dateDesc, amountDesc }

class WorkTabScreen extends StatefulWidget {
  const WorkTabScreen({
    super.key,
    required this.controller,
    this.onScanInvoice,
    this.scannerBridge,
    this.recognitionPipeline = const RecognitionPipeline(),
  });

  final InvoxAppController controller;
  final VoidCallback? onScanInvoice;
  final NativeScannerBridge? scannerBridge;
  final RecognitionPipeline recognitionPipeline;

  @override
  State<WorkTabScreen> createState() => _WorkTabScreenState();
}

class _WorkTabScreenState extends State<WorkTabScreen> {
  late final TextEditingController _preBatchController;
  final TextEditingController _inlineRenameController = TextEditingController();
  final TextEditingController _searchController = TextEditingController();
  final FocusNode _inlineRenameFocus = FocusNode();
  bool _isRenaming = false;
  bool _reviewMode = false;
  bool _isBatchScanning = false;
  bool _showSentDrawer = false;
  String? _openDeleteDocId;
  _MobileListTab _listTab = _MobileListTab.all;
  bool _showScanOrder = false;
  _MobileSortMode _sortMode = _MobileSortMode.manual;
  String? _quickFilter;
  bool _searchExpanded = false;
  bool _multiSelectMode = false;
  final Set<String> _selectedIds = <String>{};
  final Map<String, GlobalKey> _docRowKeys = <String, GlobalKey>{};
  bool? _dragSelectTarget;
  int? _dragStartIndex;
  Set<String> _dragInitialSelection = <String>{};
  StreamSubscription<LanDisconnectReason>? _disconnectSub;

  @override
  void initState() {
    super.initState();
    _preBatchController = TextEditingController(
      text: widget.controller.defaultBatchName,
    );
    _inlineRenameFocus.addListener(_onRenameFocusChanged);
    _subscribeDisconnectEvents();
  }

  @override
  void didUpdateWidget(covariant WorkTabScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      _disconnectSub?.cancel();
      _subscribeDisconnectEvents();
    }
  }

  void _subscribeDisconnectEvents() {
    _disconnectSub = widget.controller.desktopDisconnectEvents.listen((reason) {
      if (!mounted) return;
      if (reason == LanDisconnectReason.host) {
        setState(() => _showSentDrawer = false);
        _showStatusSnack('電腦端已中斷配對連線');
      }
    });
  }

  @override
  void dispose() {
    _disconnectSub?.cancel();
    _inlineRenameFocus.removeListener(_onRenameFocusChanged);
    _inlineRenameFocus.dispose();
    _preBatchController.dispose();
    _inlineRenameController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  void _onRenameFocusChanged() {
    if (!_inlineRenameFocus.hasFocus && _isRenaming) {
      _commitInlineRename();
    }
  }

  void _beginInlineRename(Batch batch) {
    setState(() {
      _isRenaming = true;
      _inlineRenameController.text = batch.name;
      _inlineRenameController.selection = TextSelection(
        baseOffset: 0,
        extentOffset: batch.name.length,
      );
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _inlineRenameFocus.requestFocus();
    });
  }

  Future<void> _commitInlineRename() async {
    if (!_isRenaming) return;
    final nextName = _inlineRenameController.text;
    setState(() => _isRenaming = false);
    await widget.controller.renameActiveBatch(nextName);
  }

  Future<void> _confirmEndSession(Batch batch) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: InvoxTheme.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: const Text(
          '結束本次作業？',
          textAlign: TextAlign.center,
          style: TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w700,
            color: InvoxTheme.inkPrimary,
          ),
        ),
        content: Text(
          '「${batch.name}」（共 ${batch.documents.length} 張）將保存至「歷史批次」，隨時可重新開啟。',
          textAlign: TextAlign.center,
          style: const TextStyle(
            fontSize: 12,
            color: InvoxTheme.inkSecondary,
            height: 1.5,
          ),
        ),
        actionsAlignment: MainAxisAlignment.center,
        actions: [
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: () => Navigator.of(ctx).pop(false),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: InvoxTheme.inkPrimary,
                    side: const BorderSide(color: InvoxTheme.border),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                  child: const Text('繼續作業', style: TextStyle(fontSize: 12)),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: FilledButton(
                  key: const Key('confirm-end-session-btn'),
                  onPressed: () => Navigator.of(ctx).pop(true),
                  style: FilledButton.styleFrom(
                    backgroundColor: InvoxTheme.inkPrimary,
                    foregroundColor: InvoxTheme.surface,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                  child: const Text('結束作業', style: TextStyle(fontSize: 12)),
                ),
              ),
            ],
          ),
        ],
      ),
    );

    if (confirmed == true && mounted) {
      setState(() {
        _reviewMode = false;
        _openDeleteDocId = null;
      });
      await widget.controller.endActiveBatch();
      if (!mounted) return;
      _preBatchController.text = widget.controller.defaultBatchName;
    }
  }

  void _showStatusSnack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message, style: const TextStyle(fontSize: 12)),
          behavior: SnackBarBehavior.floating,
          margin: const EdgeInsets.fromLTRB(16, 0, 16, 80),
          backgroundColor: InvoxTheme.inkPrimary,
          duration: const Duration(seconds: 2),
        ),
      );
  }

  Future<void> _openGoogleSheetsModal() async {
    await showGoogleSheetsManagerDialog(
      context,
      controller: widget.controller,
      onStatusMessage: _showStatusSnack,
    );
  }

  Future<void> _openBatchManagerModal() async {
    await showMobileBatchManagerSheet(
      context,
      controller: widget.controller,
      onStatusMessage: _showStatusSnack,
    );
  }

  bool _isMissingRequired(InvoiceDocument doc) {
    final schema = widget.controller.fieldSchema;
    final values = doc.toFieldValueMap();
    for (final field in schema.fields) {
      if (!field.enabled || !field.required) continue;
      if ((values[field.key] ?? '').trim().isEmpty) return true;
    }
    return false;
  }

  Set<String> _duplicateInvoiceNos(Batch batch) {
    final seen = <String>{};
    final dups = <String>{};
    for (final d in batch.documents) {
      final norm = d.invoiceNo.trim().toUpperCase();
      if (norm.isEmpty) continue;
      if (!seen.add(norm)) dups.add(norm);
    }
    return dups;
  }

  List<InvoiceDocument> _filteredDocuments(Batch batch) {
    final dups = _duplicateInvoiceNos(batch);
    final query = _searchController.text.trim().toLowerCase();
    return batch.documents.where((doc) {
      if (_listTab == _MobileListTab.pending && doc.verified) return false;
      if (_listTab == _MobileListTab.verified && !doc.verified) return false;
      if (_quickFilter != null) {
        switch (_quickFilter) {
          case 'missing':
            if (!_isMissingRequired(doc)) return false;
          case 'dup':
            if (!dups.contains(doc.invoiceNo.trim().toUpperCase())) return false;
          case 'unsynced':
            if (doc.synced) return false;
          case 'ocr':
            if (doc.recognitionSource != 'ocr') return false;
          case 'qr':
            if (doc.recognitionSource != 'qr') return false;
          case 'ai':
            if (doc.recognitionSource != 'ai') return false;
        }
      }
      if (query.isNotEmpty) {
        final haystack =
            '${doc.invoiceNo} ${doc.date} ${doc.sellerName} ${doc.sellerTaxId} ${doc.total} ${doc.note}'
                .toLowerCase();
        if (!haystack.contains(query)) return false;
      }
      return true;
    }).toList();
  }

  Future<void> _applySortMode(_MobileSortMode mode) async {
    setState(() => _sortMode = mode);
    switch (mode) {
      case _MobileSortMode.manual:
        break;
      case _MobileSortMode.dateAsc:
        await widget.controller.sortDocumentsByDateInSection(
          verified: false,
          ascending: true,
        );
        await widget.controller.sortDocumentsByDateInSection(
          verified: true,
          ascending: true,
        );
      case _MobileSortMode.dateDesc:
        await widget.controller.sortDocumentsByDateInSection(
          verified: false,
          ascending: false,
        );
        await widget.controller.sortDocumentsByDateInSection(
          verified: true,
          ascending: false,
        );
      case _MobileSortMode.amountDesc:
        final batch = widget.controller.activeBatch;
        if (batch != null) {
          for (final isVerified in const [false, true]) {
            final section = batch.documents
                .where((d) => d.verified == isVerified)
                .toList();
            final sorted = List<InvoiceDocument>.of(section)
              ..sort((a, b) => b.numericTotal.compareTo(a.numericTotal));
            for (var targetIdx = 0; targetIdx < sorted.length; targetIdx++) {
              final currentBatch = widget.controller.activeBatch;
              if (currentBatch == null) break;
              final currentSection = currentBatch.documents
                  .where((d) => d.verified == isVerified)
                  .toList();
              final oldIdx = currentSection.indexWhere(
                (d) => d.id == sorted[targetIdx].id,
              );
              if (oldIdx >= 0 && oldIdx != targetIdx) {
                await widget.controller.reorderDocumentsInSection(
                  verified: isVerified,
                  oldIndex: oldIdx,
                  newIndex: targetIdx,
                );
              }
            }
          }
        }
    }
  }

  Future<void> _reverseListOrder() async {
    await widget.controller.reverseDocumentsInSection(verified: false);
    await widget.controller.reverseDocumentsInSection(verified: true);
    setState(() {
      if (_sortMode == _MobileSortMode.dateAsc) {
        _sortMode = _MobileSortMode.dateDesc;
      } else if (_sortMode == _MobileSortMode.dateDesc) {
        _sortMode = _MobileSortMode.dateAsc;
      }
    });
    _showStatusSnack('已反轉發票順序');
  }

  void _beginDocCheckboxDrag(List<InvoiceDocument> docs, int index) {
    if (index < 0 || index >= docs.length) return;
    final id = docs[index].id;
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

  void _updateDocCheckboxDrag(List<InvoiceDocument> docs, double globalDy) {
    final startIdx = _dragStartIndex;
    final targetChecked = _dragSelectTarget;
    if (startIdx == null || targetChecked == null) return;
    int? hoveredIndex;
    for (var i = 0; i < docs.length; i++) {
      final renderObj = _docRowKeys[docs[i].id]?.currentContext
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
      final id = docs[i].id;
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

  void _endDocCheckboxDrag() {
    _dragStartIndex = null;
    _dragSelectTarget = null;
    _dragInitialSelection = <String>{};
  }

  Future<void> _openSortSheet() async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        key: const Key('mobile-sort-sheet'),
        decoration: const BoxDecoration(
          color: InvoxTheme.surface,
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  '排序方式',
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: InvoxTheme.inkPrimary,
                  ),
                ),
                const SizedBox(height: 10),
                for (final entry in const [
                  (_MobileSortMode.manual, '掃描順序（手動）'),
                  (_MobileSortMode.dateAsc, '交易日期：舊 → 新 ↑'),
                  (_MobileSortMode.dateDesc, '交易日期：新 → 舊 ↓'),
                  (_MobileSortMode.amountDesc, '總計金額：高 → 低 ↓'),
                ])
                  ListTile(
                    key: Key('mobile-sort-option-${entry.$1.name}'),
                    dense: true,
                    contentPadding: const EdgeInsets.symmetric(horizontal: 8),
                    title: Text(
                      entry.$2,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: _sortMode == entry.$1
                            ? FontWeight.w700
                            : FontWeight.w500,
                        color: InvoxTheme.inkPrimary,
                      ),
                    ),
                    trailing: _sortMode == entry.$1
                        ? const Icon(
                            Icons.check,
                            size: 16,
                            color: InvoxTheme.emerald,
                          )
                        : null,
                    onTap: () {
                      Navigator.of(ctx).pop();
                      unawaited(_applySortMode(entry.$1));
                    },
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _openFilterSheet() async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) {
          const chips = [
            ('missing', '缺必要欄'),
            ('dup', '重複'),
            ('unsynced', '待同步'),
            ('ocr', 'OCR'),
            ('qr', 'QR Code'),
            ('ai', 'AI 辨識'),
          ];
          return Container(
            key: const Key('mobile-filter-sheet'),
            decoration: const BoxDecoration(
              color: InvoxTheme.surface,
              borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
            ),
            child: SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 18),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text(
                          '快速篩選',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                            color: InvoxTheme.inkPrimary,
                          ),
                        ),
                        TextButton(
                          key: const Key('mobile-filter-clear-btn'),
                          onPressed: () {
                            setState(() => _quickFilter = null);
                            setSheetState(() {});
                          },
                          child: const Text(
                            '清除',
                            style: TextStyle(
                              fontSize: 12,
                              color: Color(0xFFDC2626),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final chip in chips)
                          ChoiceChip(
                            key: Key('mobile-filter-chip-${chip.$1}'),
                            label: Text(
                              chip.$2,
                              style: TextStyle(
                                fontSize: 12,
                                color: _quickFilter == chip.$1
                                    ? InvoxTheme.surface
                                    : InvoxTheme.inkPrimary,
                              ),
                            ),
                            selected: _quickFilter == chip.$1,
                            selectedColor: InvoxTheme.inkPrimary,
                            backgroundColor: InvoxTheme.background,
                            onSelected: (_) {
                              setState(() {
                                _quickFilter = _quickFilter == chip.$1
                                    ? null
                                    : chip.$1;
                              });
                              setSheetState(() {});
                            },
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }

  Future<void> _openBatchAiModeSheet(List<InvoiceDocument> targets) async {
    if (targets.isEmpty) return;
    final mode = await showModalBottomSheet<AiFixMode>(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        key: const Key('mobile-ai-mode-sheet'),
        decoration: const BoxDecoration(
          color: InvoxTheme.surface,
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'AI 辨識（共 ${targets.length} 張）',
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: InvoxTheme.inkPrimary,
                  ),
                ),
                const SizedBox(height: 10),
                for (final m in AiFixMode.values)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: InkWell(
                      key: Key('mobile-ai-mode-${m.name}'),
                      onTap: () => Navigator.of(ctx).pop(m),
                      borderRadius: BorderRadius.circular(12),
                      child: Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: InvoxTheme.background,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: InvoxTheme.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              m.label,
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                color: InvoxTheme.inkPrimary,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              m.hoverHint,
                              style: const TextStyle(
                                fontSize: 11,
                                color: InvoxTheme.inkSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
    if (mode == null || !mounted) return;
    _showStatusSnack('開始對 ${targets.length} 張發票執行 AI 辨識…');
    for (final doc in targets) {
      unawaited(widget.controller.requestAsyncAiFix(doc.id, mode: mode));
    }
    setState(() {
      _multiSelectMode = false;
      _selectedIds.clear();
    });
  }

  Future<void> _batchSetVerified(
    List<InvoiceDocument> targets,
    bool verified,
  ) async {
    if (targets.isEmpty) return;
    for (final doc in targets) {
      await widget.controller.setDocumentVerified(doc.id, verified);
    }
    if (!mounted) return;
    _showStatusSnack(
      verified
          ? '已批次核可 ${targets.length} 張發票'
          : '已退回 ${targets.length} 張發票至待確認',
    );
    setState(() {
      _multiSelectMode = false;
      _selectedIds.clear();
    });
  }

  Future<void> _batchDeleteDocuments(List<InvoiceDocument> targets) async {
    if (targets.isEmpty) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: InvoxTheme.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        title: const Text(
          '刪除已選取發票',
          style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
        ),
        content: Text(
          '確定要刪除已選取的 ${targets.length} 張發票嗎？',
          style: const TextStyle(fontSize: 13),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            key: const Key('mobile-batch-delete-docs-confirm-btn'),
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
    for (final doc in targets) {
      await widget.controller.deleteDocument(doc.id);
    }
    if (!mounted) return;
    _showStatusSnack('已刪除 ${targets.length} 張發票');
    setState(() {
      _multiSelectMode = false;
      _selectedIds.clear();
    });
  }

  DateTime? get _defaultPickerDate =>
      DateTime.tryParse(widget.controller.defaultBatchName);

  Future<void> _openLiveScanner() async {
    final bridge =
        widget.scannerBridge ?? const MethodChannelNativeScannerBridge();

    // v3 workflow: iOS VNDocumentCameraViewController scans 1..N pages and
    // returns directly to the Work Tab list without an intermediate review screen.
    if (bridge.usesDocumentScanner) {
      if (_isBatchScanning) return;
      setState(() {
        _isBatchScanning = true;
        _openDeleteDocId = null;
      });
      try {
        final captures = await bridge.scanDocuments();
        if (!mounted || captures.isEmpty) return;
        final savedDocs = await widget.controller.ingestScannedCaptures(
          captures,
          pipeline: widget.recognitionPipeline,
        );
        if (!mounted || savedDocs.isEmpty) return;
        if (widget.controller.isPairedWithDesktop) {
          final outbox = widget.controller.desktopOutboxCount;
          _showStatusSnack(
            outbox > 0
                ? '已掃描 ${savedDocs.length} 張發票（$outbox 張待補傳）'
                : '已傳送 ${savedDocs.length} 張發票至電腦',
          );
        }
      } on PlatformException catch (e) {
        if (!mounted) return;
        if (e.code == 'CAMERA_PERMISSION_DENIED') {
          _showStatusSnack('請於系統設定開啟 Invox 相機權限');
        } else {
          _showStatusSnack(e.message ?? '掃描失敗，請重試');
        }
      } catch (_) {
        if (!mounted) return;
        _showStatusSnack('掃描過程發生錯誤，請重試');
      } finally {
        if (mounted) {
          setState(() => _isBatchScanning = false);
        }
      }
      return;
    }

    await Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        fullscreenDialog: true,
        builder: (scannerContext) => LiveScannerScreen(
          bridge: bridge,
          pipeline: widget.recognitionPipeline,
          enableFivePercentTaxFallback: widget.controller.taxReverseEnabled,
          onConfirm: (recognized, flattenedJpeg) async {
            final draft = widget.controller.createDocumentFromRecognition(
              recognized,
              flattenedJpeg: flattenedJpeg,
            );
            final dup = widget.controller.checkDuplicateInvoice(
              draft.invoiceNo,
            );
            if (dup.isDuplicate) {
              final override = await showDuplicateInvoiceDialog(
                scannerContext,
                invoiceNo: draft.invoiceNo,
                matchingDocument: dup.matchingDocument,
              );
              if (!override || !scannerContext.mounted) return;
            }

            final saved = await widget.controller.saveInvoiceDocument(
              draft.copyWith(verified: true),
            );
            if (!scannerContext.mounted) return;
            Navigator.of(scannerContext).pop();
            if (mounted &&
                saved != null &&
                !saved.synced &&
                widget.controller.sheetTarget != null) {
              _showStatusSnack('已存入本機批次，待網路恢復後同步（${saved.invoiceNo}）');
            }
          },
          onEdit: (recognized, flattenedJpeg) async {
            final draft = widget.controller.createDocumentFromRecognition(
              recognized,
              flattenedJpeg: flattenedJpeg,
            );
            final edited = await showInvoiceEditSheet(
              scannerContext,
              title: '修正辨識資料',
              document: draft,
              schema: widget.controller.fieldSchema,
              existingDocuments:
                  widget.controller.activeBatch?.documents ?? const [],
              isExistingDocument: false,
              enableFivePercentTaxFallback:
                  widget.controller.taxReverseEnabled,
              defaultPickerDate: _defaultPickerDate,
              dateFormat: widget.controller.dateFormat,
            );
            if (edited == null || !scannerContext.mounted) return;

            final saved = await widget.controller.saveInvoiceDocument(
              edited.copyWith(recognitionSource: 'manual', verified: true),
            );
            if (!scannerContext.mounted) return;
            Navigator.of(scannerContext).pop();
            if (mounted &&
                saved != null &&
                !saved.synced &&
                widget.controller.sheetTarget != null) {
              _showStatusSnack('已存入本機批次，待網路恢復後同步（${saved.invoiceNo}）');
            }
          },
        ),
      ),
    );
  }

  Future<void> _openFullscreenReview(int index) async {
    setState(() => _openDeleteDocId = null);
    await Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        fullscreenDialog: true,
        builder: (_) => InvoiceReviewScreen(
          controller: widget.controller,
          initialIndex: index,
          defaultPickerDate: _defaultPickerDate,
        ),
      ),
    );
  }

  void _toggleReviewMode(Batch batch) {
    if (!_reviewMode && batch.documents.isEmpty) return;
    setState(() {
      _reviewMode = !_reviewMode;
      _openDeleteDocId = null;
    });
  }

  Future<void> _editExistingDocumentInList(
    List<InvoiceDocument> docs,
    int initialIndex,
  ) async {
    setState(() => _openDeleteDocId = null);
    if (initialIndex < 0 || initialIndex >= docs.length) return;
    final doc = docs[initialIndex];
    final hasPrev = initialIndex > 0;
    final hasNext = initialIndex + 1 < docs.length;

    Future<void> saveUpdated(
      InvoiceDocument updated, {
      bool markVerified = false,
    }) async {
      final saved = await widget.controller.saveInvoiceDocument(
        updated.copyWith(
          recognitionSource: 'manual',
          verified: markVerified ? true : updated.verified,
        ),
      );
      if (mounted &&
          saved != null &&
          !saved.synced &&
          saved.verified &&
          widget.controller.sheetTarget != null) {
        _showStatusSnack('已更新本機資料，待網路恢復後同步（${saved.invoiceNo}）');
      }
    }

    await showInvoiceEditSheet(
      context,
      title: '編輯發票資料 (${initialIndex + 1}/${docs.length})',
      document: doc,
      schema: widget.controller.fieldSchema,
      existingDocuments: widget.controller.activeBatch?.documents ?? const [],
      isExistingDocument: true,
      enableFivePercentTaxFallback: widget.controller.taxReverseEnabled,
      defaultPickerDate: _defaultPickerDate,
      dateFormat: widget.controller.dateFormat,
      showNavigationActions: true,
      hasPrevious: hasPrev,
      hasNext: hasNext,
      onPrevious: (updated) async {
        await saveUpdated(updated);
        if (!mounted || !hasPrev) return;
        final batch = widget.controller.activeBatch;
        if (batch == null) return;
        final refreshed = _filteredDocuments(batch);
        final nextIdx = (initialIndex - 1).clamp(0, refreshed.length - 1);
        if (refreshed.isNotEmpty) {
          unawaited(_editExistingDocumentInList(refreshed, nextIdx));
        }
      },
      onConfirmAndNext: (updated) async {
        await saveUpdated(updated, markVerified: true);
        if (!mounted) return;
        final batch = widget.controller.activeBatch;
        if (batch == null) return;
        final refreshed = _filteredDocuments(batch);
        if (refreshed.isEmpty) {
          _showStatusSnack('已核可，目前清單已完成');
          return;
        }
        final nextIdx = _listTab == _MobileListTab.pending
            ? initialIndex.clamp(0, refreshed.length - 1)
            : (initialIndex + 1);
        if (nextIdx < refreshed.length) {
          unawaited(_editExistingDocumentInList(refreshed, nextIdx));
        } else {
          _showStatusSnack('已核可，已經是最後一張');
        }
      },
      onNext: (updated) async {
        await saveUpdated(updated);
        if (!mounted || !hasNext) return;
        final batch = widget.controller.activeBatch;
        if (batch == null) return;
        final refreshed = _filteredDocuments(batch);
        final nextIdx = (initialIndex + 1).clamp(0, refreshed.length - 1);
        if (refreshed.isNotEmpty) {
          unawaited(_editExistingDocumentInList(refreshed, nextIdx));
        }
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    if (widget.controller.isPairedWithDesktop) {
      return _buildPreSession(context);
    }
    final activeBatch = widget.controller.activeBatch;
    if (activeBatch == null) {
      return _buildPreSession(context);
    }
    return _buildActiveSession(context, activeBatch);
  }

  Future<void> _handlePairingTap() async {
    if (widget.controller.isPairedWithDesktop) {
      final disconnect = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          backgroundColor: InvoxTheme.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          title: const Text(
            '取消配對電腦？',
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w700,
              color: InvoxTheme.inkPrimary,
            ),
          ),
          content: Text(
            '目前已連線至 ${widget.controller.pairedDesktopInfo?.host ?? '電腦'}，確定要中斷配對嗎？',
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
                    onPressed: () => Navigator.of(ctx).pop(false),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: InvoxTheme.inkPrimary,
                      side: const BorderSide(color: InvoxTheme.border),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                    child: const Text('保持連線', style: TextStyle(fontSize: 12)),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton(
                    onPressed: () => Navigator.of(ctx).pop(true),
                    style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFFDC2626),
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                    child: const Text('取消配對', style: TextStyle(fontSize: 12)),
                  ),
                ),
              ],
            ),
          ],
        ),
      );
      if (disconnect == true && mounted) {
        await widget.controller.disconnectDesktop();
        if (mounted) {
          setState(() => _showSentDrawer = false);
        }
      }
      return;
    }

    String? rawQr;
    try {
      rawQr = await scanNativePairingQr();
    } on PlatformException catch (e) {
      if (!mounted) return;
      if (e.code == 'CAMERA_PERMISSION_DENIED') {
        _showStatusSnack('請於系統設定開啟 Invox 相機權限以掃描配對碼');
      } else {
        _showStatusSnack(e.message ?? '無法開啟配對掃碼相機');
      }
      return;
    } catch (_) {
      if (!mounted) return;
      _showStatusSnack('無法開啟配對掃碼相機');
      return;
    }
    if (!mounted) return;
    if (rawQr == null || rawQr.trim().isEmpty) {
      return;
    }

    final info = LanPairingInfo.tryParseQrPayload(rawQr);
    if (info == null) {
      _showStatusSnack('無法辨識配對 QR Code，請對準電腦版顯示的配對碼');
      return;
    }

    try {
      await widget.controller.pairWithDesktop(info);
    } catch (_) {
      if (!mounted) return;
      _showStatusSnack('無法連線至電腦，請確認手機與電腦在同一個 Wi-Fi 區網');
    }
  }

  Widget _buildPairingButton() {
    final paired = widget.controller.isPairedWithDesktop;
    return _TopIconButton(
      key: const Key('work-pair-icon-btn'),
      tooltip: paired ? '已連線電腦（點擊可中斷）' : '連線配對電腦',
      backgroundColor: paired ? InvoxTheme.emeraldSurface : InvoxTheme.surface,
      borderColor: paired ? InvoxTheme.emeraldBorder : InvoxTheme.border,
      onPressed: _handlePairingTap,
      child: Icon(
        paired ? Icons.computer : Icons.computer_outlined,
        size: 18,
        color: paired ? InvoxTheme.emerald : InvoxTheme.inkPrimary,
      ),
    );
  }

  Widget _buildPairedStatusBar() {
    final info = widget.controller.pairedDesktopInfo;
    final sentDocs = widget.controller.sentToDesktopDocuments;
    final batchName = widget.controller.pairedDesktopBatchName.trim();
    final hostName = widget.controller.pairedDesktopHostName.trim();
    final outboxCount = widget.controller.desktopOutboxCount;
    final statusLabel = batchName.isNotEmpty
        ? '已配對 · $batchName'
        : hostName.isNotEmpty
        ? '已配對 · $hostName'
        : '已配對${info != null ? ' · ${info.host}' : ''}';
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          key: const Key('paired-status-bar'),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          decoration: const BoxDecoration(
            color: InvoxTheme.emeraldSurface,
            border: Border(
              bottom: BorderSide(color: InvoxTheme.emeraldBorder),
            ),
          ),
          child: Row(
            children: [
              Container(
                width: 8,
                height: 8,
                decoration: const BoxDecoration(
                  color: InvoxTheme.emerald,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  statusLabel,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: InvoxTheme.emerald,
                  ),
                ),
              ),
              if (outboxCount > 0) ...[
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 6,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEF3C7),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    '$outboxCount 待補傳',
                    style: const TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFFB45309),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
              ],
              InkWell(
                key: const Key('paired-sent-list-toggle-btn'),
                onTap: () => setState(() => _showSentDrawer = !_showSentDrawer),
                borderRadius: BorderRadius.circular(8),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: _showSentDrawer
                        ? InvoxTheme.emerald
                        : InvoxTheme.surface,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: InvoxTheme.emeraldBorder),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        Icons.list_alt_rounded,
                        size: 14,
                        color: _showSentDrawer
                            ? Colors.white
                            : InvoxTheme.emerald,
                      ),
                      const SizedBox(width: 4),
                      Text(
                        '${sentDocs.length}',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: _showSentDrawer
                              ? Colors.white
                              : InvoxTheme.emerald,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
        if (_showSentDrawer)
          Container(
            constraints: const BoxConstraints(maxHeight: 160),
            width: double.infinity,
            decoration: const BoxDecoration(
              color: InvoxTheme.surface,
              border: Border(bottom: BorderSide(color: InvoxTheme.border)),
            ),
            child: sentDocs.isEmpty
                ? const Padding(
                    padding: EdgeInsets.all(14),
                    child: Text(
                      '尚未傳送任何發票至電腦',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 11,
                        color: InvoxTheme.inkMuted,
                      ),
                    ),
                  )
                : ListView.separated(
                    shrinkWrap: true,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 8,
                    ),
                    itemCount: sentDocs.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 6),
                    itemBuilder: (_, idx) {
                      final d = sentDocs[idx];
                      return Row(
                        children: [
                          const Icon(
                            Icons.check_circle,
                            size: 14,
                            color: InvoxTheme.emerald,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              '${d.invoiceNo.isEmpty ? '待辨識發票' : d.invoiceNo} · ${d.sellerName.isEmpty ? '待補賣方' : d.sellerName}',
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 12,
                                color: InvoxTheme.inkPrimary,
                              ),
                            ),
                          ),
                          Text(
                            '\$${d.total.isEmpty ? '—' : d.total}',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: InvoxTheme.inkPrimary,
                            ),
                          ),
                        ],
                      );
                    },
                  ),
          ),
      ],
    );
  }

  Widget _buildPreSession(BuildContext context) {
    final paired = widget.controller.isPairedWithDesktop;
    final activeBatch = widget.controller.activeBatch;
    final pairedBatchName = widget.controller.pairedDesktopBatchName.trim();
    final batchLabel = activeBatch != null
        ? activeBatch.name
        : (paired && pairedBatchName.isNotEmpty ? pairedBatchName : '尚未建立批次');
    final hasBatchLabel =
        activeBatch != null || (paired && pairedBatchName.isNotEmpty);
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
              Flexible(
                child: InkWell(
                  key: const Key('mobile-batch-switcher-btn'),
                  onTap: _openBatchManagerModal,
                  borderRadius: BorderRadius.circular(10),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: InvoxTheme.background,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: InvoxTheme.border),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.circle,
                          size: 8,
                          color: hasBatchLabel
                              ? InvoxTheme.emerald
                              : InvoxTheme.inkMuted,
                        ),
                        const SizedBox(width: 6),
                        Flexible(
                          child: Text(
                            batchLabel,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                              color: hasBatchLabel
                                  ? InvoxTheme.inkPrimary
                                  : InvoxTheme.inkSecondary,
                            ),
                          ),
                        ),
                        const SizedBox(width: 4),
                        const Icon(
                          Icons.keyboard_arrow_down,
                          size: 16,
                          color: InvoxTheme.inkMuted,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const Spacer(),
              _buildPairingButton(),
              if (!paired) ...[
                const SizedBox(width: 6),
                _TopIconButton(
                  key: const Key('work-sheets-icon-btn'),
                  tooltip: '請先建立或開啟批次',
                  backgroundColor: InvoxTheme.surface,
                  borderColor: InvoxTheme.border,
                  onPressed: () => _showStatusSnack('請先建立或開啟批次後再連結試算表'),
                  child: const Icon(
                    Icons.table_chart_outlined,
                    size: 18,
                    color: InvoxTheme.inkMuted,
                  ),
                ),
                const SizedBox(width: 6),
                _TopIconButton(
                  key: const Key('work-share-icon-btn'),
                  tooltip: '匯出／分享 PDF',
                  onPressed: () => _showStatusSnack('請先建立或開啟批次'),
                  child: const Icon(
                    Icons.ios_share_outlined,
                    size: 18,
                    color: InvoxTheme.inkMuted,
                  ),
                ),
              ],
            ],
          ),
        ),
        if (paired) _buildPairedStatusBar(),
        Expanded(
          child: paired
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Container(
                          width: 64,
                          height: 64,
                          decoration: BoxDecoration(
                            color: InvoxTheme.emeraldSurface,
                            borderRadius: BorderRadius.circular(18),
                            border: Border.all(
                              color: InvoxTheme.emeraldBorder,
                            ),
                          ),
                          child: const Icon(
                            Icons.document_scanner_outlined,
                            size: 30,
                            color: InvoxTheme.emerald,
                          ),
                        ),
                        const SizedBox(height: 16),
                        const Text(
                          '極簡掃描傳送模式',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                            color: InvoxTheme.inkPrimary,
                          ),
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          '掃描發票後將自動校正並即時傳送至電腦端核對',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 12,
                            color: InvoxTheme.inkSecondary,
                          ),
                        ),
                        const SizedBox(height: 20),
                        SizedBox(
                          width: double.infinity,
                          child: FilledButton.icon(
                            key: const Key('paired-scan-send-btn'),
                            onPressed: _isBatchScanning
                                ? null
                                : () {
                                    if (widget.onScanInvoice != null) {
                                      widget.onScanInvoice!();
                                    } else {
                                      _openLiveScanner();
                                    }
                                  },
                            style: FilledButton.styleFrom(
                              backgroundColor: InvoxTheme.emerald,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(vertical: 14),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                            icon: const Icon(Icons.camera_alt_outlined, size: 18),
                            label: Text(
                              _isBatchScanning ? '傳送中…' : '掃描並傳送',
                              style: const TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                )
              : Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 24),
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: InvoxTheme.surface,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: InvoxTheme.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text(
                      '建立本次作業批次',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: InvoxTheme.inkPrimary,
                      ),
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      key: const Key('pre-batch-name-input'),
                      controller: _preBatchController,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                        color: InvoxTheme.inkPrimary,
                      ),
                      decoration: InputDecoration(
                        hintText: '輸入批次名稱...',
                        hintStyle: const TextStyle(
                          fontSize: 13,
                          color: InvoxTheme.inkMuted,
                        ),
                        filled: true,
                        fillColor: InvoxTheme.background,
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 12,
                        ),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                          borderSide: const BorderSide(
                            color: InvoxTheme.border,
                          ),
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                          borderSide: const BorderSide(
                            color: InvoxTheme.border,
                          ),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                          borderSide: const BorderSide(
                            color: InvoxTheme.inkPrimary,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),
                    FilledButton(
                      key: const Key('start-session-btn'),
                      onPressed: () =>
                          widget.controller.startBatch(_preBatchController.text),
                      style: FilledButton.styleFrom(
                        backgroundColor: InvoxTheme.inkPrimary,
                        foregroundColor: InvoxTheme.surface,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      child: const Text(
                        '開始作業',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildActiveSession(BuildContext context, Batch batch) {
    final visibleDocs = _filteredDocuments(batch);
    final pendingCount = batch.documents.where((d) => !d.verified).length;
    final verifiedCount = batch.documents.where((d) => d.verified).length;
    final selectedDocs = visibleDocs
        .where((d) => _selectedIds.contains(d.id))
        .toList();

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
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (_isRenaming)
                      TextField(
                        key: const Key('inline-batch-rename-input'),
                        controller: _inlineRenameController,
                        focusNode: _inlineRenameFocus,
                        textInputAction: TextInputAction.done,
                        onSubmitted: (_) => _commitInlineRename(),
                        onTapOutside: (_) => _inlineRenameFocus.unfocus(),
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: InvoxTheme.inkPrimary,
                        ),
                        decoration: InputDecoration(
                          isDense: true,
                          filled: true,
                          fillColor: InvoxTheme.background,
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 4,
                          ),
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(6),
                            borderSide: const BorderSide(
                              color: InvoxTheme.inkPrimary,
                            ),
                          ),
                        ),
                      )
                    else
                      Row(
                        children: [
                          Flexible(
                            child: InkWell(
                              key: const Key('mobile-batch-switcher-btn'),
                              onTap: _openBatchManagerModal,
                              borderRadius: BorderRadius.circular(8),
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: InvoxTheme.background,
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(color: InvoxTheme.border),
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    const Icon(
                                      Icons.circle,
                                      size: 7,
                                      color: InvoxTheme.emerald,
                                    ),
                                    const SizedBox(width: 5),
                                    Flexible(
                                      child: Text(
                                        batch.name,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          fontSize: 13,
                                          fontWeight: FontWeight.w700,
                                          color: InvoxTheme.inkPrimary,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 2),
                                    const Icon(
                                      Icons.keyboard_arrow_down,
                                      size: 15,
                                      color: InvoxTheme.inkSecondary,
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 4),
                          InkWell(
                            key: const Key('active-batch-name-btn'),
                            onTap: () => _beginInlineRename(batch),
                            borderRadius: BorderRadius.circular(6),
                            child: const Padding(
                              padding: EdgeInsets.all(4),
                              child: Icon(
                                Icons.edit_outlined,
                                size: 13,
                                color: InvoxTheme.inkMuted,
                              ),
                            ),
                          ),
                        ],
                      ),
                    const SizedBox(height: 2),
                    Text(
                      '已核對 $verifiedCount / ${batch.documents.length} 張發票',
                      style: const TextStyle(
                        fontSize: 11,
                        color: InvoxTheme.inkSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 6),
              _buildPairingButton(),
              const SizedBox(width: 6),
              _TopIconButton(
                key: const Key('work-sheets-icon-btn'),
                tooltip: '檢視 Google Sheets',
                backgroundColor: InvoxTheme.emeraldSurface,
                borderColor: InvoxTheme.emeraldBorder,
                onPressed: _openGoogleSheetsModal,
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    const Icon(
                      Icons.table_chart_outlined,
                      size: 18,
                      color: InvoxTheme.sheetsGreen,
                    ),
                    if (widget.controller.pendingSyncCount > 0)
                      Positioned(
                        top: -3,
                        right: -3,
                        child: Container(
                          width: 8,
                          height: 8,
                          decoration: const BoxDecoration(
                            color: Color(0xFFD97706),
                            shape: BoxShape.circle,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 6),
              _TopIconButton(
                key: const Key('work-share-icon-btn'),
                tooltip: '匯出／分享 PDF',
                onPressed: () => showPdfShareSheet(
                  context,
                  controller: widget.controller,
                  batch: batch,
                ),
                child: const Icon(
                  Icons.ios_share_outlined,
                  size: 18,
                  color: InvoxTheme.inkPrimary,
                ),
              ),
            ],
          ),
        ),
        if (widget.controller.isPairedWithDesktop) _buildPairedStatusBar(),
        // Segmented Tabs: 全部 / 待確認 / 已確認
        Container(
          color: InvoxTheme.surface,
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
          child: Container(
            padding: const EdgeInsets.all(3),
            decoration: BoxDecoration(
              color: InvoxTheme.background,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: InvoxTheme.border),
            ),
            child: Row(
              children: [
                for (final item in [
                  (_MobileListTab.all, '全部 (${batch.documents.length})'),
                  (_MobileListTab.pending, '待確認 ($pendingCount)'),
                  (_MobileListTab.verified, '已確認 ($verifiedCount)'),
                ])
                  Expanded(
                    child: InkWell(
                      key: Key('mobile-tab-${item.$1.name}'),
                      onTap: () => setState(() {
                        _listTab = item.$1;
                        _selectedIds.clear();
                      }),
                      borderRadius: BorderRadius.circular(7),
                      child: Container(
                        padding: const EdgeInsets.symmetric(vertical: 5),
                        decoration: BoxDecoration(
                          color: _listTab == item.$1
                              ? InvoxTheme.surface
                              : Colors.transparent,
                          borderRadius: BorderRadius.circular(7),
                        ),
                        child: Text(
                          item.$2,
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: _listTab == item.$1
                                ? FontWeight.w700
                                : FontWeight.w500,
                            color: _listTab == item.$1
                                ? InvoxTheme.inkPrimary
                                : InvoxTheme.inkSecondary,
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
        // Unified Compact Icon Control Bar (Same order as Desktop!)
        Container(
          padding: const EdgeInsets.fromLTRB(12, 4, 12, 8),
          decoration: const BoxDecoration(
            color: InvoxTheme.surface,
            border: Border(bottom: BorderSide(color: InvoxTheme.border)),
          ),
          child: Row(
            children: [
              _CompactBarIconBtn(
                key: const Key('mobile-scan-order-btn'),
                tooltip: '顯示掃描順序',
                active: _showScanOrder,
                onTap: () => setState(() => _showScanOrder = !_showScanOrder),
                child: Text(
                  '#',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: _showScanOrder
                        ? InvoxTheme.surface
                        : InvoxTheme.inkPrimary,
                  ),
                ),
              ),
              const SizedBox(width: 6),
              _CompactBarIconBtn(
                key: const Key('mobile-reverse-order-btn'),
                tooltip: '反轉上下順序',
                active: false,
                onTap: _reverseListOrder,
                child: const Icon(
                  Icons.swap_vert,
                  size: 15,
                  color: InvoxTheme.inkPrimary,
                ),
              ),
              const SizedBox(width: 6),
              _CompactBarIconBtn(
                key: const Key('mobile-sort-btn'),
                tooltip: '排序',
                active: _sortMode != _MobileSortMode.manual,
                onTap: _openSortSheet,
                child: Icon(
                  Icons.sort,
                  size: 15,
                  color: _sortMode != _MobileSortMode.manual
                      ? InvoxTheme.surface
                      : InvoxTheme.inkPrimary,
                ),
              ),
              const SizedBox(width: 6),
              _CompactBarIconBtn(
                key: const Key('mobile-filter-btn'),
                tooltip: '篩選',
                active: _quickFilter != null,
                onTap: _openFilterSheet,
                child: Icon(
                  Icons.filter_alt_outlined,
                  size: 15,
                  color: _quickFilter != null
                      ? InvoxTheme.surface
                      : InvoxTheme.inkPrimary,
                ),
              ),
              const Spacer(),
              _CompactBarIconBtn(
                key: const Key('mobile-search-btn'),
                tooltip: '搜尋',
                active: _searchExpanded || _searchController.text.isNotEmpty,
                onTap: () => setState(() => _searchExpanded = !_searchExpanded),
                child: Icon(
                  Icons.search,
                  size: 15,
                  color: (_searchExpanded || _searchController.text.isNotEmpty)
                      ? InvoxTheme.surface
                      : InvoxTheme.inkPrimary,
                ),
              ),
              const SizedBox(width: 6),
              InkWell(
                key: const Key('mobile-multiselect-btn'),
                onTap: () => setState(() {
                  _multiSelectMode = !_multiSelectMode;
                  _selectedIds.clear();
                }),
                borderRadius: BorderRadius.circular(7),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 5,
                  ),
                  decoration: BoxDecoration(
                    color: _multiSelectMode
                        ? InvoxTheme.inkPrimary
                        : InvoxTheme.background,
                    borderRadius: BorderRadius.circular(7),
                    border: Border.all(
                      color: _multiSelectMode
                          ? InvoxTheme.inkPrimary
                          : InvoxTheme.border,
                    ),
                  ),
                  child: Text(
                    _multiSelectMode ? '完成' : '多選',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: _multiSelectMode
                          ? InvoxTheme.surface
                          : InvoxTheme.inkPrimary,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        if (_searchExpanded)
          Container(
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 6),
            decoration: const BoxDecoration(
              color: InvoxTheme.background,
              border: Border(bottom: BorderSide(color: InvoxTheme.border)),
            ),
            child: TextField(
              key: const Key('mobile-search-input'),
              controller: _searchController,
              autofocus: true,
              onChanged: (_) => setState(() {}),
              style: const TextStyle(fontSize: 12),
              decoration: InputDecoration(
                isDense: true,
                filled: true,
                fillColor: InvoxTheme.surface,
                hintText: '搜尋發票號碼、日期、賣方、備註…',
                prefixIcon: const Icon(Icons.search, size: 16),
                suffixIcon: _searchController.text.isNotEmpty
                    ? IconButton(
                        icon: const Icon(Icons.close, size: 15),
                        onPressed: () {
                          _searchController.clear();
                          setState(() {});
                        },
                      )
                    : null,
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 8,
                  vertical: 8,
                ),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(8),
                ),
              ),
            ),
          ),
        Expanded(
          child: batch.documents.isEmpty
              ? const Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        Icons.receipt_long_outlined,
                        size: 40,
                        color: Color(0xFFCBD5E1),
                      ),
                      SizedBox(height: 8),
                      Text(
                        '尚無發票紀錄',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: InvoxTheme.inkSecondary,
                        ),
                      ),
                      SizedBox(height: 4),
                      Text(
                        '點擊下方「掃描發票」開始辨識並寫入',
                        style: TextStyle(
                          fontSize: 11,
                          color: InvoxTheme.inkMuted,
                        ),
                      ),
                    ],
                  ),
                )
              : visibleDocs.isEmpty
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Text(
                        '目前篩選條件下沒有發票',
                        style: TextStyle(
                          fontSize: 12,
                          color: InvoxTheme.inkMuted,
                        ),
                      ),
                      const SizedBox(height: 8),
                      OutlinedButton(
                        onPressed: () {
                          _searchController.clear();
                          setState(() {
                            _quickFilter = null;
                            _listTab = _MobileListTab.all;
                          });
                        },
                        child: const Text('重設篩選', style: TextStyle(fontSize: 11)),
                      ),
                    ],
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(12),
                  itemCount: visibleDocs.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (context, index) {
                    final doc = visibleDocs[index];
                    final rowKey = _docRowKeys.putIfAbsent(
                      doc.id,
                      () => GlobalKey(debugLabel: 'mobile-doc-row-${doc.id}'),
                    );
                    final isSelected = _selectedIds.contains(doc.id);
                    return Container(
                      key: rowKey,
                      child: _SwipeableInvoiceTile(
                        key: Key('work-swipe-row-${doc.id}'),
                        document: doc,
                        dateFormat: widget.controller.dateFormat,
                        reviewMode: _reviewMode,
                        aiFixing: widget.controller.isAiFixing(doc.id),
                        showScanOrder: _showScanOrder,
                        scanOrderIndex:
                            (doc.scanOrder != null && doc.scanOrder! > 0)
                            ? doc.scanOrder!
                            : index + 1,
                        multiSelectMode: _multiSelectMode,
                        isSelected: isSelected,
                        onCheckboxPointerDown: () =>
                            _beginDocCheckboxDrag(visibleDocs, index),
                        onCheckboxPointerMove: (dy) =>
                            _updateDocCheckboxDrag(visibleDocs, dy),
                        onCheckboxPointerUp: _endDocCheckboxDrag,
                        onLongPress: () {
                          if (!_multiSelectMode) {
                            setState(() {
                              _multiSelectMode = true;
                              _selectedIds.add(doc.id);
                            });
                          }
                        },
                        isDeleteRevealed:
                            _openDeleteDocId == doc.id && !doc.verified,
                        onTap: () {
                          if (_multiSelectMode) {
                            setState(() {
                              if (isSelected) {
                                _selectedIds.remove(doc.id);
                              } else {
                                _selectedIds.add(doc.id);
                              }
                            });
                            return;
                          }
                          if (_openDeleteDocId != null) {
                            setState(() => _openDeleteDocId = null);
                            return;
                          }
                          if (_reviewMode) {
                            final fullIdx = batch.documents.indexWhere(
                              (d) => d.id == doc.id,
                            );
                            _openFullscreenReview(fullIdx >= 0 ? fullIdx : 0);
                          } else {
                            _editExistingDocumentInList(visibleDocs, index);
                          }
                        },
                        onVerify: () async {
                          setState(() => _openDeleteDocId = null);
                          await widget.controller.setDocumentVerified(
                            doc.id,
                            true,
                          );
                        },
                        onUnverify: () async {
                          setState(() => _openDeleteDocId = null);
                          await widget.controller.setDocumentVerified(
                            doc.id,
                            false,
                          );
                        },
                        onDeleteRevealChanged: (revealed) {
                          setState(() {
                            _openDeleteDocId = revealed ? doc.id : null;
                          });
                        },
                        onDelete: () async {
                          setState(() => _openDeleteDocId = null);
                          await widget.controller.deleteDocument(doc.id);
                          if (mounted &&
                              _reviewMode &&
                              (widget
                                      .controller
                                      .activeBatch
                                      ?.documents
                                      .isEmpty ??
                                  true)) {
                            setState(() => _reviewMode = false);
                          }
                        },
                      ),
                    );
                  },
                ),
        ),
        if (_multiSelectMode)
          Container(
            key: const Key('mobile-multiselect-bar'),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
            decoration: const BoxDecoration(
              color: InvoxTheme.inkPrimary,
              border: Border(top: BorderSide(color: InvoxTheme.border)),
            ),
            child: Row(
              children: [
                OutlinedButton(
                  key: const Key('mobile-select-all-btn'),
                  onPressed: () {
                    setState(() {
                      final allSelected =
                          visibleDocs.isNotEmpty &&
                          visibleDocs.every(
                            (d) => _selectedIds.contains(d.id),
                          );
                      if (allSelected) {
                        _selectedIds.clear();
                      } else {
                        _selectedIds
                          ..clear()
                          ..addAll(visibleDocs.map((d) => d.id));
                      }
                    });
                  },
                  style: OutlinedButton.styleFrom(
                    foregroundColor: InvoxTheme.surface,
                    side: const BorderSide(color: Colors.white38),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 6,
                    ),
                    minimumSize: Size.zero,
                  ),
                  child: const Text('全選', style: TextStyle(fontSize: 11)),
                ),
                const SizedBox(width: 6),
                Text(
                  '已選 ${selectedDocs.length}',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: InvoxTheme.surface,
                  ),
                ),
                const Spacer(),
                FilledButton(
                  key: const Key('mobile-batch-ai-btn'),
                  onPressed: selectedDocs.isEmpty
                      ? null
                      : () => _openBatchAiModeSheet(selectedDocs),
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xFF7C3AED),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 7,
                    ),
                    minimumSize: Size.zero,
                  ),
                  child: const Text('AI 辨識', style: TextStyle(fontSize: 11)),
                ),
                const SizedBox(width: 6),
                FilledButton(
                  key: const Key('mobile-batch-verify-btn'),
                  onPressed: selectedDocs.isEmpty
                      ? null
                      : () => _batchSetVerified(
                          selectedDocs,
                          _listTab != _MobileListTab.verified,
                        ),
                  style: FilledButton.styleFrom(
                    backgroundColor: InvoxTheme.emerald,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 7,
                    ),
                    minimumSize: Size.zero,
                  ),
                  child: Text(
                    _listTab == _MobileListTab.verified ? '退回' : '核可',
                    style: const TextStyle(fontSize: 11),
                  ),
                ),
                const SizedBox(width: 6),
                IconButton(
                  key: const Key('mobile-batch-delete-btn'),
                  onPressed: selectedDocs.isEmpty
                      ? null
                      : () => _batchDeleteDocuments(selectedDocs),
                  icon: const Icon(
                    Icons.delete_outline,
                    size: 18,
                    color: Color(0xFFFCA5A5),
                  ),
                  padding: const EdgeInsets.all(6),
                  constraints: const BoxConstraints(),
                ),
              ],
            ),
          )
        else
          // Unified 3-Step Bottom Action Bar (Left -> Center -> Right):
        // 1. 掃描發票 | 2. 開始校對 (lights up when active) | 3. 結束作業
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
          decoration: const BoxDecoration(
            color: InvoxTheme.surface,
            border: Border(top: BorderSide(color: InvoxTheme.border)),
          ),
          child: Row(
            children: [
              Expanded(
                child: FilledButton(
                  key: const Key('scan-invoice-btn'),
                  onPressed: _isBatchScanning
                      ? null
                      : (widget.onScanInvoice ?? _openLiveScanner),
                  style: FilledButton.styleFrom(
                    backgroundColor: InvoxTheme.inkPrimary,
                    foregroundColor: InvoxTheme.surface,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  child: Text(
                    _isBatchScanning ? '掃描中…' : '掃描發票',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: FilledButton(
                  key: const Key('start-review-mode-btn'),
                  onPressed: (!_reviewMode && batch.documents.isEmpty)
                      ? null
                      : () => _toggleReviewMode(batch),
                  style: FilledButton.styleFrom(
                    backgroundColor: _reviewMode
                        ? InvoxTheme.emerald
                        : InvoxTheme.inkPrimary,
                    foregroundColor: InvoxTheme.surface,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  child: Text(
                    _reviewMode ? '校對中 ✓' : '開始校對',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: FilledButton(
                  key: const Key('end-session-btn'),
                  onPressed: () => _confirmEndSession(batch),
                  style: FilledButton.styleFrom(
                    backgroundColor: InvoxTheme.inkPrimary,
                    foregroundColor: InvoxTheme.surface,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  child: const Text(
                    '結束作業',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _SwipeableInvoiceTile extends StatefulWidget {
  const _SwipeableInvoiceTile({
    super.key,
    required this.document,
    required this.dateFormat,
    required this.reviewMode,
    required this.aiFixing,
    required this.isDeleteRevealed,
    required this.onTap,
    required this.onVerify,
    required this.onUnverify,
    required this.onDeleteRevealChanged,
    required this.onDelete,
    this.showScanOrder = false,
    this.scanOrderIndex = 1,
    this.multiSelectMode = false,
    this.isSelected = false,
    this.onLongPress,
    this.onCheckboxPointerDown,
    this.onCheckboxPointerMove,
    this.onCheckboxPointerUp,
  });

  final InvoiceDocument document;
  final InvoiceDateFormat dateFormat;
  final bool reviewMode;
  final bool aiFixing;
  final bool isDeleteRevealed;
  final VoidCallback onTap;
  final Future<void> Function() onVerify;
  final Future<void> Function() onUnverify;
  final ValueChanged<bool> onDeleteRevealChanged;
  final Future<void> Function() onDelete;
  final bool showScanOrder;
  final int scanOrderIndex;
  final bool multiSelectMode;
  final bool isSelected;
  final VoidCallback? onLongPress;
  final VoidCallback? onCheckboxPointerDown;
  final ValueChanged<double>? onCheckboxPointerMove;
  final VoidCallback? onCheckboxPointerUp;

  @override
  State<_SwipeableInvoiceTile> createState() => _SwipeableInvoiceTileState();
}

class _SwipeableInvoiceTileState extends State<_SwipeableInvoiceTile> {
  static const double _trashRevealOffset = -72.0;
  static const double _verifyThreshold = 68.0;
  static const double _unverifyThreshold = -68.0;
  static const double _lightDeleteThreshold = -52.0;

  double _dragOffset = 0.0;
  bool _isDragging = false;

  @override
  void didUpdateWidget(covariant _SwipeableInvoiceTile oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!_isDragging) {
      if (widget.isDeleteRevealed && !widget.document.verified) {
        _dragOffset = _trashRevealOffset;
      } else if (!widget.isDeleteRevealed && _dragOffset == _trashRevealOffset) {
        _dragOffset = 0.0;
      }
    }
  }

  double get _effectiveOffset => _isDragging
      ? _dragOffset
      : (widget.isDeleteRevealed && !widget.document.verified
            ? _trashRevealOffset
            : 0.0);

  void _onDragStart(DragStartDetails details) {
    setState(() {
      _isDragging = true;
      _dragOffset = _effectiveOffset;
    });
  }

  void _onDragUpdate(DragUpdateDetails details, double maxWidth) {
    setState(() {
      var next = _dragOffset + details.delta.dx;
      if (widget.document.verified) {
        // Verified: only allow left swipe (unverify)
        next = next.clamp(-140.0, 0.0);
      } else {
        // Unverified: right swipe to verify, left swipe to light/full delete
        next = next.clamp(-maxWidth * 0.85, 130.0);
      }
      _dragOffset = next;
    });
  }

  Future<void> _onDragEnd(DragEndDetails details, double maxWidth) async {
    final dx = _dragOffset;
    final fullDeleteThreshold = -(maxWidth * 0.52).clamp(150.0, 260.0);
    setState(() {
      _isDragging = false;
      _dragOffset = 0.0;
    });

    if (!widget.document.verified && dx >= _verifyThreshold) {
      await widget.onVerify();
      return;
    }

    if (widget.document.verified && dx <= _unverifyThreshold) {
      await widget.onUnverify();
      return;
    }

    if (!widget.document.verified && dx <= fullDeleteThreshold) {
      await widget.onDelete();
      return;
    }

    if (!widget.document.verified && dx <= _lightDeleteThreshold) {
      widget.onDeleteRevealChanged(true);
      return;
    }

    if (widget.isDeleteRevealed) {
      widget.onDeleteRevealChanged(false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final doc = widget.document;
    return LayoutBuilder(
      builder: (context, constraints) {
        final maxWidth = constraints.maxWidth > 0 ? constraints.maxWidth : 340.0;
        final fullDeleteThreshold = -(maxWidth * 0.52).clamp(150.0, 260.0);
        final offset = _effectiveOffset;
        final isFullDeleteReady =
            !doc.verified && _isDragging && offset <= fullDeleteThreshold;

        return ClipRRect(
          borderRadius: BorderRadius.circular(12),
          child: Stack(
            children: [
              // Background swipe actions
              Positioned.fill(
                child: offset > 0
                    ? Container(
                        color: InvoxTheme.emerald,
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        alignment: Alignment.centerLeft,
                        child: const Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.check, size: 16, color: Colors.white),
                            SizedBox(width: 6),
                            Text(
                              '核對完成',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                color: Colors.white,
                              ),
                            ),
                          ],
                        ),
                      )
                    : Container(
                        color: doc.verified
                            ? const Color(0xFFF59E0B)
                            : const Color(0xFFDC2626),
                        padding: const EdgeInsets.symmetric(horizontal: 14),
                        alignment: Alignment.centerRight,
                        child: doc.verified
                            ? const Text(
                                '↩ 取消核對',
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: Colors.white,
                                ),
                              )
                            : Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  if (isFullDeleteReady) ...[
                                    const Text(
                                      '放開立即刪除',
                                      style: TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.w700,
                                        color: Colors.white,
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                  ],
                                  Material(
                                    color: const Color(0xFFB91C1C),
                                    borderRadius: BorderRadius.circular(8),
                                    child: InkWell(
                                      key: Key('swipe-delete-btn-${doc.id}'),
                                      borderRadius: BorderRadius.circular(8),
                                      onTap: widget.onDelete,
                                      child: const SizedBox(
                                        width: 40,
                                        height: 40,
                                        child: Icon(
                                          Icons.delete_outline,
                                          size: 20,
                                          color: Colors.white,
                                        ),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                      ),
              ),
              // Foreground draggable card
              GestureDetector(
                onHorizontalDragStart: widget.multiSelectMode
                    ? null
                    : _onDragStart,
                onHorizontalDragUpdate: widget.multiSelectMode
                    ? null
                    : (d) => _onDragUpdate(d, maxWidth),
                onHorizontalDragEnd: widget.multiSelectMode
                    ? null
                    : (d) => _onDragEnd(d, maxWidth),
                child: AnimatedContainer(
                  duration: _isDragging
                      ? Duration.zero
                      : const Duration(milliseconds: 160),
                  curve: Curves.easeOut,
                  transform: Matrix4.translationValues(
                    widget.multiSelectMode ? 0 : offset,
                    0,
                    0,
                  ),
                  child: Material(
                    color: widget.isSelected
                        ? const Color(0xFFF1F5F9)
                        : doc.verified
                        ? const Color(0xFFF0FDF4)
                        : InvoxTheme.surface,
                    child: InkWell(
                      key: Key('work-doc-card-${doc.id}'),
                      onTap: widget.onTap,
                      onLongPress: widget.onLongPress,
                      child: Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: widget.isSelected
                                ? InvoxTheme.inkPrimary
                                : doc.verified
                                ? InvoxTheme.emeraldBorder
                                : InvoxTheme.border,
                            width: widget.isSelected ? 1.4 : 1.0,
                          ),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            if (widget.multiSelectMode) ...[
                              Listener(
                                key: Key('mobile-doc-check-${doc.id}'),
                                behavior: HitTestBehavior.opaque,
                                onPointerDown: (_) =>
                                    widget.onCheckboxPointerDown?.call(),
                                onPointerMove: (e) => widget
                                    .onCheckboxPointerMove
                                    ?.call(e.position.dy),
                                onPointerUp: (_) =>
                                    widget.onCheckboxPointerUp?.call(),
                                onPointerCancel: (_) =>
                                    widget.onCheckboxPointerUp?.call(),
                                child: GestureDetector(
                                  behavior: HitTestBehavior.opaque,
                                  onVerticalDragStart: (_) {},
                                  onVerticalDragUpdate: (_) {},
                                  child: Padding(
                                    padding: const EdgeInsets.only(right: 8),
                                    child: Icon(
                                      widget.isSelected
                                          ? Icons.check_box
                                          : Icons.check_box_outline_blank,
                                      size: 20,
                                      color: widget.isSelected
                                          ? InvoxTheme.inkPrimary
                                          : InvoxTheme.inkSecondary,
                                    ),
                                  ),
                                ),
                              ),
                            ],
                            if (widget.showScanOrder) ...[
                              Container(
                                margin: const EdgeInsets.only(right: 8),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: InvoxTheme.background,
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(color: InvoxTheme.border),
                                ),
                                child: Text(
                                  '#${widget.scanOrderIndex}',
                                  style: const TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w700,
                                    color: InvoxTheme.inkSecondary,
                                  ),
                                ),
                              ),
                            ],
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
                                      if (widget.aiFixing)
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 6,
                                            vertical: 2,
                                          ),
                                          decoration: BoxDecoration(
                                            color: const Color(0xFFEDE9FE),
                                            borderRadius: BorderRadius.circular(
                                              999,
                                            ),
                                          ),
                                          child: const Text(
                                            'AI 辨識中…',
                                            style: TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.w700,
                                              color: Color(0xFF6D28D9),
                                            ),
                                          ),
                                        ),
                                      if (!doc.synced)
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 6,
                                            vertical: 2,
                                          ),
                                          decoration: BoxDecoration(
                                            color: const Color(0xFFFEF3C7),
                                            borderRadius: BorderRadius.circular(
                                              999,
                                            ),
                                          ),
                                          child: const Text(
                                            '待同步',
                                            style: TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.w600,
                                              color: Color(0xFFB45309),
                                            ),
                                          ),
                                        ),
                                    ],
                                  ),
                                  const SizedBox(height: 3),
                                  Text(
                                    '${doc.sellerName.isEmpty ? '待補賣方' : doc.sellerName} · ${doc.date.isEmpty ? '待補日期' : widget.dateFormat.formatString(doc.date)}',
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
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _TopIconButton extends StatelessWidget {
  const _TopIconButton({
    super.key,
    required this.tooltip,
    required this.onPressed,
    required this.child,
    this.backgroundColor = InvoxTheme.surface,
    this.borderColor = InvoxTheme.border,
  });

  final String tooltip;
  final VoidCallback onPressed;
  final Widget child;
  final Color backgroundColor;
  final Color borderColor;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: InkWell(
        onTap: onPressed,
        borderRadius: BorderRadius.circular(8),
        child: Container(
          padding: const EdgeInsets.all(7),
          decoration: BoxDecoration(
            color: backgroundColor,
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: borderColor),
          ),
          child: child,
        ),
      ),
    );
  }
}

class _CompactBarIconBtn extends StatelessWidget {
  const _CompactBarIconBtn({
    super.key,
    required this.tooltip,
    required this.active,
    required this.onTap,
    required this.child,
  });

  final String tooltip;
  final bool active;
  final VoidCallback onTap;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(7),
        child: Container(
          width: 28,
          height: 28,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? InvoxTheme.inkPrimary : InvoxTheme.background,
            borderRadius: BorderRadius.circular(7),
            border: Border.all(
              color: active ? InvoxTheme.inkPrimary : InvoxTheme.border,
            ),
          ),
          child: child,
        ),
      ),
    );
  }
}

