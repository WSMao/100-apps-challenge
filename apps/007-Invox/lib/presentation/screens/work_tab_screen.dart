import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../../domain/models.dart';
import '../../domain/recognition/recognition.dart';
import '../../services/native_scanner_bridge.dart';
import '../theme/invox_theme.dart';
import '../widgets/invoice_edit_sheet.dart';
import '../widgets/pdf_share_sheet.dart';
import 'invoice_review_screen.dart';
import 'live_scanner_screen.dart';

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
  final FocusNode _inlineRenameFocus = FocusNode();
  bool _isRenaming = false;
  bool _reviewMode = false;
  bool _isBatchScanning = false;
  String? _openDeleteDocId;

  @override
  void initState() {
    super.initState();
    _preBatchController = TextEditingController(
      text: widget.controller.defaultBatchName,
    );
    _inlineRenameFocus.addListener(_onRenameFocusChanged);
  }

  @override
  void dispose() {
    _inlineRenameFocus.removeListener(_onRenameFocusChanged);
    _inlineRenameFocus.dispose();
    _preBatchController.dispose();
    _inlineRenameController.dispose();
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

    if (confirmed == true) {
      setState(() {
        _reviewMode = false;
        _openDeleteDocId = null;
      });
      await widget.controller.endActiveBatch();
      _preBatchController.text = widget.controller.defaultBatchName;
    }
  }

  void _showStatusSnack(String message) {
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
    await showDialog<void>(
      context: context,
      builder: (ctx) => _GoogleSheetsManagerDialog(
        controller: widget.controller,
        onStatusMessage: _showStatusSnack,
      ),
    );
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
        _showStatusSnack('已掃描並加入 ${savedDocs.length} 張發票至清單');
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

            final saved = await widget.controller.saveInvoiceDocument(draft);
            if (!scannerContext.mounted) return;
            Navigator.of(scannerContext).pop();
            if (mounted && saved != null) {
              _showStatusSnack(
                saved.synced
                    ? '已確認並寫入 Google Sheets（${saved.invoiceNo}）'
                    : '已存入本機批次，待網路恢復後同步（${saved.invoiceNo}）',
              );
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
            );
            if (edited == null || !scannerContext.mounted) return;

            final saved = await widget.controller.saveInvoiceDocument(
              edited.copyWith(recognitionSource: 'manual'),
            );
            if (!scannerContext.mounted) return;
            Navigator.of(scannerContext).pop();
            if (mounted && saved != null) {
              _showStatusSnack(
                saved.synced
                    ? '已儲存並寫入 Google Sheets（${saved.invoiceNo}）'
                    : '已存入本機批次，待網路恢復後同步（${saved.invoiceNo}）',
              );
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
    if (!_reviewMode && batch.documents.isEmpty) {
      _showStatusSnack('目前尚無可校對的發票，請先掃描發票');
      return;
    }
    setState(() {
      _reviewMode = !_reviewMode;
      _openDeleteDocId = null;
    });
  }

  Future<void> _editExistingDocument(InvoiceDocument doc) async {
    setState(() => _openDeleteDocId = null);
    final edited = await showInvoiceEditSheet(
      context,
      title: '編輯發票資料',
      document: doc,
      schema: widget.controller.fieldSchema,
      existingDocuments: widget.controller.activeBatch?.documents ?? const [],
      isExistingDocument: true,
      enableFivePercentTaxFallback: widget.controller.taxReverseEnabled,
      defaultPickerDate: _defaultPickerDate,
    );
    if (edited == null || !mounted) return;

    final saved = await widget.controller.saveInvoiceDocument(
      edited.copyWith(recognitionSource: 'manual'),
    );
    if (mounted && saved != null) {
      _showStatusSnack(
        saved.synced
            ? '已儲存並更新 Google Sheets 對應列（${saved.invoiceNo}）'
            : '已更新本機資料，待網路恢復後同步（${saved.invoiceNo}）',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final activeBatch = widget.controller.activeBatch;
    if (activeBatch == null) {
      return _buildPreSession(context);
    }
    return _buildActiveSession(context, activeBatch);
  }

  Widget _buildPairingButton() {
    return _TopIconButton(
      key: const Key('work-pair-icon-btn'),
      tooltip: '掃碼配對電腦',
      onPressed: () => _showStatusSnack('配對電腦功能將於雙端協作階段啟用'),
      child: const Icon(
        Icons.devices_outlined,
        size: 18,
        color: InvoxTheme.inkPrimary,
      ),
    );
  }

  Widget _buildPreSession(BuildContext context) {
    return Column(
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          decoration: const BoxDecoration(
            color: InvoxTheme.surface,
            border: Border(bottom: BorderSide(color: InvoxTheme.border)),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                '作業',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: InvoxTheme.inkPrimary,
                ),
              ),
              _buildPairingButton(),
            ],
          ),
        ),
        Expanded(
          child: Center(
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
                      InkWell(
                        key: const Key('active-batch-name-btn'),
                        onTap: () => _beginInlineRename(batch),
                        borderRadius: BorderRadius.circular(6),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Flexible(
                              child: Text(
                                batch.name,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: InvoxTheme.inkPrimary,
                                ),
                              ),
                            ),
                            const SizedBox(width: 4),
                            const Icon(
                              Icons.edit_outlined,
                              size: 13,
                              color: InvoxTheme.inkMuted,
                            ),
                            if (_reviewMode) ...[
                              const SizedBox(width: 6),
                              Container(
                                key: const Key('review-mode-badge'),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: InvoxTheme.emeraldSurface,
                                  borderRadius: BorderRadius.circular(999),
                                ),
                                child: const Text(
                                  '校對模式',
                                  style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w700,
                                    color: InvoxTheme.emerald,
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    const SizedBox(height: 2),
                    Text(
                      '已核對 ${batch.documents.where((d) => d.verified).length} / ${batch.documents.length} 張發票',
                      style: const TextStyle(
                        fontSize: 11,
                        color: InvoxTheme.inkSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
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
              : ListView.separated(
                  padding: const EdgeInsets.all(12),
                  itemCount: batch.documents.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (context, index) {
                    final doc = batch.documents[index];
                    return _SwipeableInvoiceTile(
                      key: Key('work-swipe-row-${doc.id}'),
                      document: doc,
                      reviewMode: _reviewMode,
                      aiFixing: widget.controller.isAiFixing(doc.id),
                      isDeleteRevealed:
                          _openDeleteDocId == doc.id && !doc.verified,
                      onTap: () {
                        if (_openDeleteDocId != null) {
                          setState(() => _openDeleteDocId = null);
                          return;
                        }
                        if (_reviewMode) {
                          _openFullscreenReview(index);
                        } else {
                          _editExistingDocument(doc);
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
                      },
                    );
                  },
                ),
        ),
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
                  onPressed: () => _toggleReviewMode(batch),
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
    required this.reviewMode,
    required this.aiFixing,
    required this.isDeleteRevealed,
    required this.onTap,
    required this.onVerify,
    required this.onUnverify,
    required this.onDeleteRevealChanged,
    required this.onDelete,
  });

  final InvoiceDocument document;
  final bool reviewMode;
  final bool aiFixing;
  final bool isDeleteRevealed;
  final VoidCallback onTap;
  final Future<void> Function() onVerify;
  final Future<void> Function() onUnverify;
  final ValueChanged<bool> onDeleteRevealChanged;
  final Future<void> Function() onDelete;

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
                onHorizontalDragStart: _onDragStart,
                onHorizontalDragUpdate: (d) => _onDragUpdate(d, maxWidth),
                onHorizontalDragEnd: (d) => _onDragEnd(d, maxWidth),
                child: AnimatedContainer(
                  duration: _isDragging
                      ? Duration.zero
                      : const Duration(milliseconds: 160),
                  curve: Curves.easeOut,
                  transform: Matrix4.translationValues(offset, 0, 0),
                  child: Material(
                    color: doc.verified
                        ? const Color(0xFFF0FDF4)
                        : InvoxTheme.surface,
                    child: InkWell(
                      key: Key('work-doc-card-${doc.id}'),
                      onTap: widget.onTap,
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
                                            'AI 修正中…',
                                            style: TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.w700,
                                              color: Color(0xFF6D28D9),
                                            ),
                                          ),
                                        ),
                                      if (doc.verified)
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 6,
                                            vertical: 2,
                                          ),
                                          decoration: BoxDecoration(
                                            color: InvoxTheme.emerald,
                                            borderRadius: BorderRadius.circular(
                                              999,
                                            ),
                                          ),
                                          child: const Text(
                                            '✓ 已核對',
                                            style: TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.w700,
                                              color: Colors.white,
                                            ),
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
                            Column(
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                Text(
                                  '\$${doc.total.isEmpty ? '—' : doc.total}',
                                  style: const TextStyle(
                                    fontSize: 14,
                                    fontWeight: FontWeight.w700,
                                    color: InvoxTheme.inkPrimary,
                                  ),
                                ),
                                Text(
                                  widget.reviewMode ? '點此校對 ›' : '點擊編輯',
                                  style: const TextStyle(
                                    fontSize: 10,
                                    color: InvoxTheme.inkMuted,
                                  ),
                                ),
                              ],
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

class _GoogleSheetsManagerDialog extends StatefulWidget {
  const _GoogleSheetsManagerDialog({
    required this.controller,
    required this.onStatusMessage,
  });

  final InvoxAppController controller;
  final ValueChanged<String> onStatusMessage;

  @override
  State<_GoogleSheetsManagerDialog> createState() =>
      _GoogleSheetsManagerDialogState();
}

class _GoogleSheetsManagerDialogState
    extends State<_GoogleSheetsManagerDialog> {
  List<SpreadsheetTarget> _availableSheets = const [];
  List<String> _tabsForPickedSheet = const [];
  SpreadsheetTarget? _pickedSheet;
  bool _loadingSheets = false;
  bool _busy = false;
  String? _error;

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
    } catch (e) {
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
      final batchName =
          widget.controller.activeBatch?.name ??
          widget.controller.defaultBatchName;
      final created = await widget.controller.createSpreadsheet(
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
    await widget.controller.selectSpreadsheetTarget(
      sheet.copyWith(sheetTabName: tabName),
    );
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
        final target = widget.controller.sheetTarget;
        final pendingCount = widget.controller.pendingSyncCount;

        return Dialog(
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
                            onPressed: () =>
                                widget.controller.openTargetSpreadsheet(),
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
