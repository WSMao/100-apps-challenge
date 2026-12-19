import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../../domain/models.dart';
import '../theme/invox_theme.dart';
import '../widgets/pdf_share_sheet.dart';

class WorkTabScreen extends StatefulWidget {
  const WorkTabScreen({super.key, required this.controller});

  final InvoxAppController controller;

  @override
  State<WorkTabScreen> createState() => _WorkTabScreenState();
}

class _WorkTabScreenState extends State<WorkTabScreen> {
  late final TextEditingController _preBatchController;
  final TextEditingController _inlineRenameController = TextEditingController();
  final FocusNode _inlineRenameFocus = FocusNode();
  bool _isRenaming = false;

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
      await widget.controller.endActiveBatch();
      _preBatchController.text = widget.controller.defaultBatchName;
    }
  }

  void _showPlaceholderSnack(String message) {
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
      onPressed: () => _showPlaceholderSnack('配對電腦功能將於雙端協作階段啟用'),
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
                          ],
                        ),
                      ),
                    const SizedBox(height: 2),
                    Text(
                      '已記錄 ${batch.documents.length} 張發票',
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
                onPressed: () => _showPlaceholderSnack('Google Sheets 串接將於後續工單啟用'),
                child: const Icon(
                  Icons.table_chart_outlined,
                  size: 18,
                  color: InvoxTheme.sheetsGreen,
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
                    return Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: InvoxTheme.surface,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: InvoxTheme.border),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                doc.invoiceNo,
                                style: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: InvoxTheme.inkPrimary,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '${doc.sellerName} · ${doc.date}',
                                style: const TextStyle(
                                  fontSize: 11,
                                  color: InvoxTheme.inkSecondary,
                                ),
                              ),
                            ],
                          ),
                          Text(
                            '\$${doc.total}',
                            style: const TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                              color: InvoxTheme.inkPrimary,
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: const BoxDecoration(
            color: InvoxTheme.surface,
            border: Border(top: BorderSide(color: InvoxTheme.border)),
          ),
          child: Row(
            children: [
              OutlinedButton(
                key: const Key('end-session-btn'),
                onPressed: () => _confirmEndSession(batch),
                style: OutlinedButton.styleFrom(
                  foregroundColor: InvoxTheme.inkPrimary,
                  side: const BorderSide(color: InvoxTheme.border),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 14,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                child: const Text(
                  '結束作業',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: FilledButton.icon(
                  key: const Key('scan-invoice-btn'),
                  onPressed: () => _showPlaceholderSnack('即時掃描辨識將於 #350 啟用'),
                  style: FilledButton.styleFrom(
                    backgroundColor: InvoxTheme.inkPrimary,
                    foregroundColor: InvoxTheme.surface,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  icon: const Icon(Icons.qr_code_scanner, size: 18),
                  label: const Text(
                    '掃描發票',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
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
