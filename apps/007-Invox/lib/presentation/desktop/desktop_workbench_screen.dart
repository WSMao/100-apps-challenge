import 'dart:async';
import 'dart:io' show Platform;

import 'package:flutter/services.dart'
    show HardwareKeyboard, KeyDownEvent, KeyRepeatEvent, LogicalKeyboardKey;
import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../../domain/field_schema.dart';
import '../../domain/models.dart';
import '../../domain/recognition/duplicate_detector.dart';
import '../../services/lan_sync_service.dart';
import '../../services/share_service.dart';
import '../screens/settings_tab_screen.dart';
import '../theme/invox_theme.dart';
import '../widgets/google_sheets_manager_dialog.dart';
import 'desktop_invoice_viewer.dart';
import 'desktop_review_form.dart';
import 'pairing_qr_dialog.dart';

/// macOS / Windows Desktop Workbench matching
/// `apps/007-Invox/docs/design/invox-wireframe-prototype.html`.
class DesktopWorkbenchScreen extends StatefulWidget {
  const DesktopWorkbenchScreen({
    super.key,
    required this.controller,
    this.lanPairingServer,
    this.autoStartLanServer = true,
  });

  final InvoxAppController controller;
  final LanPairingServer? lanPairingServer;
  final bool autoStartLanServer;

  @override
  State<DesktopWorkbenchScreen> createState() => _DesktopWorkbenchScreenState();
}

enum _SidebarExpandState { split, pendingExpanded, verifiedExpanded }

enum _SidebarFilterMode {
  all,
  missingRequired,
  duplicate,
  pendingSync,
  ocr,
  qrCode,
  ai,
}

enum _SidebarFilterOperator {
  isEmpty('未填'),
  isNotEmpty('已填'),
  equals('等於'),
  dateBefore('之前'),
  dateAfter('之後'),
  dateBetween('介於'),
  greaterThan('大於'),
  lessThan('小於');

  const _SidebarFilterOperator(this.label);
  final String label;

  bool get needsPrimaryValue =>
      this != _SidebarFilterOperator.isEmpty &&
      this != _SidebarFilterOperator.isNotEmpty;

  bool get needsSecondaryValue => this == _SidebarFilterOperator.dateBetween;
}

class _SidebarFilterRule {
  _SidebarFilterRule({
    required this.id,
    required this.fieldKey,
    required this.operator,
  }) : valueController = TextEditingController(),
       secondaryValueController = TextEditingController();

  final String id;
  String fieldKey;
  _SidebarFilterOperator operator;
  final TextEditingController valueController;
  final TextEditingController secondaryValueController;

  void dispose() {
    valueController.dispose();
    secondaryValueController.dispose();
  }
}

enum _SidebarSortMode { manual, dateAsc, dateDesc, amountDesc, amountAsc }

class _DesktopWorkbenchScreenState extends State<DesktopWorkbenchScreen> {
  final FocusNode _keyboardFocusNode = FocusNode(debugLabel: 'DesktopWorkbench');
  final GlobalKey<DesktopReviewFormState> _reviewFormKey =
      GlobalKey<DesktopReviewFormState>();

  late final LanPairingServer _lanServer;
  late final bool _ownsLanServer;
  bool _sidebarOpen = true;
  bool _showScanOrder = false;
  _SidebarExpandState _sidebarExpand = _SidebarExpandState.split;
  bool _filterBarOpen = false;
  bool _searchBarOpen = false;
  _SidebarFilterMode _filterMode = _SidebarFilterMode.all;
  final List<_SidebarFilterRule> _filterRules = [];
  int _nextFilterRuleSeq = 0;
  _SidebarSortMode _sortMode = _SidebarSortMode.manual;
  final TextEditingController _filterQueryController = TextEditingController();
  final FocusNode _searchFocusNode = FocusNode(debugLabel: 'sidebar-search');
  final ScrollController _pendingListScrollController = ScrollController();
  final ScrollController _verifiedListScrollController = ScrollController();
  final Map<String, GlobalKey> _docTileKeys = {};
  String _filterQuery = '';
  bool _isConfirming = false;
  String? _selectedDocumentId;
  String? _selectionAnchorId;
  bool _selectionCleared = false;
  final Set<String> _checkedIds = <String>{};
  String _lastPushedStatusFingerprint = '';

  @override
  void initState() {
    super.initState();
    _ownsLanServer = widget.lanPairingServer == null;
    _lanServer = widget.lanPairingServer ?? LanPairingServer();
    _lanServer.onInvoiceReceived = _handleIncomingPairedInvoice;
    widget.controller.attachLanServer(_lanServer);
    widget.controller.addListener(_syncServerBatchStatus);
    _syncServerBatchStatus();
    if (widget.autoStartLanServer && !_lanServer.isRunning) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || _lanServer.isRunning) return;
        unawaited(
          _lanServer.start().catchError(
            (_) => const LanPairingInfo(
              host: '127.0.0.1',
              port: 0,
              token: '000000',
            ),
          ),
        );
      });
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_syncServerBatchStatus);
    widget.controller.attachLanServer(null);
    if (_lanServer.onInvoiceReceived == _handleIncomingPairedInvoice) {
      _lanServer.onInvoiceReceived = null;
    }
    if (_ownsLanServer) {
      _lanServer.dispose();
    }
    _keyboardFocusNode.dispose();
    _searchFocusNode.dispose();
    _pendingListScrollController.dispose();
    _verifiedListScrollController.dispose();
    _filterQueryController.dispose();
    for (final rule in _filterRules) {
      rule.dispose();
    }
    _filterRules.clear();
    super.dispose();
  }

  void _syncServerBatchStatus() {
    final batch = widget.controller.activeBatch;
    final name = batch?.name ?? '';
    final docs = batch?.documents ?? const <InvoiceDocument>[];
    final fingerprint =
        '$name|${docs.map((d) => '${d.id}:${d.invoiceNo}:${d.date}:${d.sellerName}:${d.total}:${d.verified}:${d.synced}:${d.scanOrder}').join(',')}';
    if (fingerprint == _lastPushedStatusFingerprint &&
        _lanServer.hostName.isNotEmpty) {
      return;
    }
    _lastPushedStatusFingerprint = fingerprint;
    String hostName = '';
    try {
      hostName = Platform.localHostname;
    } catch (_) {}
    _lanServer.updateStatus(
      batchName: name,
      hostName: hostName,
      documents: docs,
    );
  }

  Future<void> _handleIncomingPairedInvoice(InvoiceDocument doc) async {
    final added = await widget.controller.receivePairedInvoice(doc);
    if (!mounted) return;
    final currentSelected = _resolveSelectedDocument(
      widget.controller.activeBatch,
    );
    setState(() {
      if (_selectedDocumentId == null ||
          currentSelected == null ||
          currentSelected.verified) {
        _selectedDocumentId = added.id;
      }
    });
    _showStatusMessage(
      '收到手機傳送發票：${added.invoiceNo.isNotEmpty ? added.invoiceNo : '新掃描單據'}',
    );
  }

  void _showStatusMessage(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message, style: const TextStyle(fontSize: 12)),
          behavior: SnackBarBehavior.floating,
          duration: const Duration(seconds: 2),
        ),
      );
  }

  InvoiceDocument? _resolveSelectedDocument(Batch? batch) {
    if (batch == null || _selectionCleared) return null;
    final visibleOrdered = [
      ..._visiblePendingDocuments(),
      ..._visibleVerifiedDocuments(),
    ];
    if (visibleOrdered.isEmpty) return null;
    if (_selectedDocumentId != null) {
      for (final d in visibleOrdered) {
        if (d.id == _selectedDocumentId) return d;
      }
    }
    return visibleOrdered.first;
  }

  void _selectDocument(String id, {List<InvoiceDocument>? sectionDocs}) {
    final isMetaOrCtrl =
        HardwareKeyboard.instance.isMetaPressed ||
        HardwareKeyboard.instance.isControlPressed;
    final isShift = HardwareKeyboard.instance.isShiftPressed;
    final anchorId =
        _selectionAnchorId ??
        _selectedDocumentId ??
        _resolveSelectedDocument(widget.controller.activeBatch)?.id;

    _keyboardFocusNode.requestFocus();
    setState(() {
      if (isShift && sectionDocs != null && anchorId != null) {
        final startIdx = sectionDocs.indexWhere((d) => d.id == anchorId);
        final endIdx = sectionDocs.indexWhere((d) => d.id == id);
        if (startIdx >= 0 && endIdx >= 0) {
          final low = startIdx < endIdx ? startIdx : endIdx;
          final high = startIdx < endIdx ? endIdx : startIdx;
          final sectionIds = sectionDocs.map((d) => d.id).toSet();
          _checkedIds.removeAll(sectionIds);
          for (var i = low; i <= high; i++) {
            _checkedIds.add(sectionDocs[i].id);
          }
          _selectionCleared = false;
          _selectionAnchorId = anchorId;
          _selectedDocumentId = id;
          return;
        }
      }

      if (isMetaOrCtrl) {
        if (_checkedIds.isEmpty && anchorId != null && !_selectionCleared) {
          _checkedIds.add(anchorId);
        }
        final removed = _checkedIds.remove(id);
        if (removed) {
          if (_checkedIds.isNotEmpty) {
            final fallbackId = _checkedIds.last;
            _selectionCleared = false;
            _selectionAnchorId = fallbackId;
            _selectedDocumentId = fallbackId;
          } else {
            _selectionCleared = true;
            _selectionAnchorId = null;
            _selectedDocumentId = null;
          }
        } else {
          _checkedIds.add(id);
          _selectionCleared = false;
          _selectionAnchorId = id;
          _selectedDocumentId = id;
        }
        return;
      }

      _checkedIds.clear();
      _selectionCleared = false;
      _selectionAnchorId = id;
      _selectedDocumentId = id;
    });
  }

  void _toggleSelectAllInSection(List<InvoiceDocument> sectionDocs) {
    if (sectionDocs.isEmpty) return;
    final sectionIds = sectionDocs.map((d) => d.id).toSet();
    final allSelected = sectionIds.every(_checkedIds.contains);
    setState(() {
      if (allSelected) {
        _checkedIds.removeAll(sectionIds);
      } else {
        _checkedIds.addAll(sectionIds);
        _selectionCleared = false;
        _selectedDocumentId ??= sectionDocs.first.id;
      }
    });
  }

  GlobalKey _tileKeyFor(String docId) =>
      _docTileKeys.putIfAbsent(docId, () => GlobalKey(debugLabel: 'tile-$docId'));

  void _scrollDocumentIntoView(
    String docId, {
    required bool isVerified,
    required int index,
    required int delta,
  }) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final ctx = _docTileKeys[docId]?.currentContext;
      if (ctx != null && ctx.mounted) {
        Scrollable.ensureVisible(
          ctx,
          alignmentPolicy: delta >= 0
              ? ScrollPositionAlignmentPolicy.keepVisibleAtEnd
              : ScrollPositionAlignmentPolicy.keepVisibleAtStart,
          duration: const Duration(milliseconds: 120),
          curve: Curves.easeOut,
        );
        return;
      }
      final controller = isVerified
          ? _verifiedListScrollController
          : _pendingListScrollController;
      if (!controller.hasClients) return;
      const estimatedItemExtent = 62.0;
      final viewport = controller.position.viewportDimension;
      final targetTop = index * estimatedItemExtent;
      final targetBottom = targetTop + estimatedItemExtent;
      final currentOffset = controller.offset;
      double? nextOffset;
      if (targetBottom > currentOffset + viewport) {
        nextOffset = targetBottom - viewport + 16;
      } else if (targetTop < currentOffset) {
        nextOffset = targetTop - 8;
      }
      if (nextOffset != null) {
        controller.animateTo(
          nextOffset.clamp(0.0, controller.position.maxScrollExtent),
          duration: const Duration(milliseconds: 120),
          curve: Curves.easeOut,
        );
      }
    });
  }

  void _navigateByDelta(int delta, {bool extendSelection = false}) {
    final batch = widget.controller.activeBatch;
    final visiblePending = _visiblePendingDocuments();
    final visibleVerified = _visibleVerifiedDocuments();
    if (visiblePending.isEmpty && visibleVerified.isEmpty) return;

    final current = _resolveSelectedDocument(batch);
    final List<InvoiceDocument> sectionDocs;
    final String sectionName;
    if (current != null && visiblePending.any((d) => d.id == current.id)) {
      sectionDocs = visiblePending;
      sectionName = '待確認佇列';
    } else if (current != null &&
        visibleVerified.any((d) => d.id == current.id)) {
      sectionDocs = visibleVerified;
      sectionName = '已確認清單';
    } else if (current != null) {
      sectionDocs = current.verified ? visibleVerified : visiblePending;
      sectionName = current.verified ? '已確認清單' : '待確認佇列';
    } else if (visiblePending.isNotEmpty) {
      sectionDocs = visiblePending;
      sectionName = '待確認佇列';
    } else {
      sectionDocs = visibleVerified;
      sectionName = '已確認清單';
    }

    if (sectionDocs.isEmpty) return;

    final currentIdx = current == null
        ? -1
        : sectionDocs.indexWhere((d) => d.id == current.id);

    if (currentIdx < 0) {
      if (extendSelection) return;
      final nextId = sectionDocs.first.id;
      setState(() {
        _checkedIds.clear();
        _selectionCleared = false;
        _selectionAnchorId = nextId;
        _selectedDocumentId = nextId;
      });
      return;
    }

    final rawNextIdx = currentIdx + delta;
    if (rawNextIdx < 0) {
      _showStatusMessage('已到$sectionName最上方');
      return;
    }
    if (rawNextIdx >= sectionDocs.length) {
      _showStatusMessage('已到$sectionName最底部');
      return;
    }

    if (extendSelection) {
      final anchorId =
          (_selectionAnchorId != null &&
              sectionDocs.any((d) => d.id == _selectionAnchorId))
          ? _selectionAnchorId!
          : current!.id;
      final anchorIdx = sectionDocs.indexWhere((d) => d.id == anchorId);
      final low = anchorIdx < rawNextIdx ? anchorIdx : rawNextIdx;
      final high = anchorIdx < rawNextIdx ? rawNextIdx : anchorIdx;
      final sectionIds = sectionDocs.map((d) => d.id).toSet();

      setState(() {
        _checkedIds.removeAll(sectionIds);
        for (var i = low; i <= high; i++) {
          _checkedIds.add(sectionDocs[i].id);
        }
        _selectionAnchorId = anchorId;
        _selectedDocumentId = sectionDocs[rawNextIdx].id;
      });
      _scrollDocumentIntoView(
        sectionDocs[rawNextIdx].id,
        isVerified: sectionDocs[rawNextIdx].verified,
        index: rawNextIdx,
        delta: delta,
      );
      return;
    }

    final nextId = sectionDocs[rawNextIdx].id;
    setState(() {
      _checkedIds.clear();
      _selectionAnchorId = nextId;
      _selectedDocumentId = nextId;
    });
    _scrollDocumentIntoView(
      nextId,
      isVerified: sectionDocs[rawNextIdx].verified,
      index: rawNextIdx,
      delta: delta,
    );
  }

  Future<bool> _confirmMissingRequiredFields(List<String> missingLabels) async {
    final proceed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        key: const Key('desktop-missing-required-dialog'),
        backgroundColor: InvoxTheme.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        title: const Text(
          '尚有必要欄位未填寫',
          style: TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w700,
            color: InvoxTheme.inkPrimary,
          ),
        ),
        content: Text(
          '以下必要欄位尚未填寫：${missingLabels.join('、')}。\n確定仍要核可並移至已確認清單嗎？',
          style: const TextStyle(
            fontSize: 13,
            color: InvoxTheme.inkSecondary,
            height: 1.5,
          ),
        ),
        actions: [
          OutlinedButton(
            key: const Key('desktop-missing-required-cancel-btn'),
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            key: const Key('desktop-missing-required-confirm-btn'),
            autofocus: true,
            onPressed: () => Navigator.of(ctx).pop(true),
            style: FilledButton.styleFrom(
              backgroundColor: InvoxTheme.inkPrimary,
              foregroundColor: InvoxTheme.surface,
            ),
            child: const Text('仍要確認'),
          ),
        ],
      ),
    );
    return proceed == true;
  }

  Future<void> _autoSaveDraftDocument(InvoiceDocument updated) async {
    if (_isConfirming) return;
    await widget.controller.saveInvoiceDocument(
      updated,
      syncToSheets: updated.verified,
    );
  }

  Future<void> _confirmAndSaveDocument(InvoiceDocument updated) async {
    if (_isConfirming) return;
    _isConfirming = true;
    try {
      final missingRequired = widget.controller.fieldSchema
          .missingRequiredFields(updated.toFieldValueMap());
      if (missingRequired.isNotEmpty) {
        final proceed = await _confirmMissingRequiredFields(
          missingRequired.map((f) => f.label).toList(),
        );
        if (!proceed || !mounted) return;
      }

      final dupCheck = widget.controller.checkDuplicateInvoice(
        updated.invoiceNo,
        excludeDocumentId: updated.id,
      );
      if (dupCheck.isDuplicate) {
        final proceed = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            key: const Key('desktop-duplicate-confirm-dialog'),
            backgroundColor: InvoxTheme.surface,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
            ),
            title: const Text(
              '重複發票號碼',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: InvoxTheme.inkPrimary,
              ),
            ),
            content: Text(
              '發票號碼 ${updated.invoiceNo} 已存在於目前批次中，仍要確認儲存嗎？',
              style: const TextStyle(
                fontSize: 13,
                color: InvoxTheme.inkSecondary,
              ),
            ),
            actions: [
              OutlinedButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: const Text('取消'),
              ),
              FilledButton(
                key: const Key('desktop-duplicate-confirm-btn'),
                onPressed: () => Navigator.of(ctx).pop(true),
                style: FilledButton.styleFrom(
                  backgroundColor: InvoxTheme.inkPrimary,
                  foregroundColor: InvoxTheme.surface,
                ),
                child: const Text('仍要儲存'),
              ),
            ],
          ),
        );
        if (proceed != true || !mounted) return;
      }

      final wasPending = !updated.verified;
      final visiblePendingBefore = wasPending
          ? _visiblePendingDocuments()
          : const <InvoiceDocument>[];
      final saved = await widget.controller.saveInvoiceDocument(
        updated.copyWith(verified: true),
      );
      if (!mounted || saved == null) return;

      if (wasPending) {
        final remainingVisiblePending = _visiblePendingDocuments();
        final nextId = _pickNextPendingDocumentId(
          pendingBefore: visiblePendingBefore,
          removedId: updated.id,
          remainingPending: remainingVisiblePending,
        );
        setState(() {
          _checkedIds.remove(updated.id);
          _selectedDocumentId = nextId ?? saved.id;
          _selectionAnchorId = _selectedDocumentId;
        });
      }
      if (!saved.synced && widget.controller.sheetTarget != null) {
        _showStatusMessage('已儲存本機，等待同步至試算表');
      }
    } finally {
      _isConfirming = false;
    }
  }

  Map<String, int> _computeInvoiceNoCounts(List<InvoiceDocument> docs) {
    final counts = <String, int>{};
    for (final doc in docs) {
      final norm = DuplicateInvoiceDetector.normalizeInvoiceNo(doc.invoiceNo);
      if (norm.isNotEmpty) {
        counts[norm] = (counts[norm] ?? 0) + 1;
      }
    }
    return counts;
  }

  static List<_SidebarFilterOperator> _operatorsForField(String fieldKey) {
    if (fieldKey == StandardFieldKeys.date) {
      return const [
        _SidebarFilterOperator.dateBefore,
        _SidebarFilterOperator.dateAfter,
        _SidebarFilterOperator.dateBetween,
        _SidebarFilterOperator.isEmpty,
        _SidebarFilterOperator.isNotEmpty,
      ];
    }
    if (fieldKey == StandardFieldKeys.invoiceNo ||
        fieldKey == StandardFieldKeys.sellerTaxId ||
        fieldKey == StandardFieldKeys.buyerTaxId) {
      return const [
        _SidebarFilterOperator.equals,
        _SidebarFilterOperator.isEmpty,
        _SidebarFilterOperator.isNotEmpty,
      ];
    }
    if (fieldKey == StandardFieldKeys.total ||
        fieldKey == StandardFieldKeys.subtotal ||
        fieldKey == StandardFieldKeys.tax) {
      return const [
        _SidebarFilterOperator.greaterThan,
        _SidebarFilterOperator.equals,
        _SidebarFilterOperator.lessThan,
        _SidebarFilterOperator.isEmpty,
        _SidebarFilterOperator.isNotEmpty,
      ];
    }
    return const [
      _SidebarFilterOperator.isEmpty,
      _SidebarFilterOperator.isNotEmpty,
    ];
  }

  static bool _isNumericField(String fieldKey) =>
      fieldKey == StandardFieldKeys.total ||
      fieldKey == StandardFieldKeys.subtotal ||
      fieldKey == StandardFieldKeys.tax;

  bool get _hasActiveSidebarFilter =>
      _filterQuery.trim().isNotEmpty ||
      _filterMode != _SidebarFilterMode.all ||
      _filterRules.isNotEmpty;

  bool _matchesFilterRule(InvoiceDocument doc, _SidebarFilterRule rule) {
    final raw = (doc.toFieldValueMap()[rule.fieldKey] ?? '').trim();
    switch (rule.operator) {
      case _SidebarFilterOperator.isEmpty:
        return raw.isEmpty;
      case _SidebarFilterOperator.isNotEmpty:
        return raw.isNotEmpty;
      case _SidebarFilterOperator.dateBefore:
        final target = InvoiceDateFormat.tryParse(
          rule.valueController.text.trim(),
        );
        if (target == null) return true;
        final docDate = InvoiceDateFormat.tryParse(raw);
        if (docDate == null) return false;
        return docDate.isBefore(target);
      case _SidebarFilterOperator.dateAfter:
        final target = InvoiceDateFormat.tryParse(
          rule.valueController.text.trim(),
        );
        if (target == null) return true;
        final docDate = InvoiceDateFormat.tryParse(raw);
        if (docDate == null) return false;
        return docDate.isAfter(target);
      case _SidebarFilterOperator.dateBetween:
        final start = InvoiceDateFormat.tryParse(
          rule.valueController.text.trim(),
        );
        final end = InvoiceDateFormat.tryParse(
          rule.secondaryValueController.text.trim(),
        );
        if (start == null && end == null) return true;
        final docDate = InvoiceDateFormat.tryParse(raw);
        if (docDate == null) return false;
        if (start != null && docDate.isBefore(start)) return false;
        if (end != null && docDate.isAfter(end)) return false;
        return true;
      case _SidebarFilterOperator.greaterThan:
        final target = double.tryParse(
          rule.valueController.text.trim().replaceAll(',', ''),
        );
        if (target == null) return true;
        final numVal = double.tryParse(raw.replaceAll(',', ''));
        if (numVal == null) return false;
        return numVal > target;
      case _SidebarFilterOperator.lessThan:
        final target = double.tryParse(
          rule.valueController.text.trim().replaceAll(',', ''),
        );
        if (target == null) return true;
        final numVal = double.tryParse(raw.replaceAll(',', ''));
        if (numVal == null) return false;
        return numVal < target;
      case _SidebarFilterOperator.equals:
        if (_isNumericField(rule.fieldKey)) {
          final target = double.tryParse(
            rule.valueController.text.trim().replaceAll(',', ''),
          );
          if (target == null) return true;
          final numVal = double.tryParse(raw.replaceAll(',', ''));
          if (numVal == null) return false;
          return numVal == target;
        }
        if (rule.fieldKey == StandardFieldKeys.invoiceNo) {
          final target = DuplicateInvoiceDetector.normalizeInvoiceNo(
            rule.valueController.text,
          );
          if (target.isEmpty) return true;
          return DuplicateInvoiceDetector.normalizeInvoiceNo(raw) == target;
        }
        final target = rule.valueController.text.trim();
        if (target.isEmpty) return true;
        return raw == target;
    }
  }

  void _addFilterRule(List<FieldDefinition> enabledFields) {
    if (enabledFields.isEmpty) return;
    final defaultFieldKey = enabledFields.first.key;
    final ops = _operatorsForField(defaultFieldKey);
    setState(() {
      _filterRules.add(
        _SidebarFilterRule(
          id: 'rule-${_nextFilterRuleSeq++}',
          fieldKey: defaultFieldKey,
          operator: ops.first,
        ),
      );
    });
  }

  void _removeFilterRule(int index) {
    if (index < 0 || index >= _filterRules.length) return;
    setState(() {
      final removed = _filterRules.removeAt(index);
      removed.dispose();
    });
  }

  void _clearAllFilters() {
    _filterQueryController.clear();
    setState(() {
      _filterQuery = '';
      _filterMode = _SidebarFilterMode.all;
      for (final rule in _filterRules) {
        rule.dispose();
      }
      _filterRules.clear();
    });
  }

  bool _matchesSidebarFilter(
    InvoiceDocument doc,
    Map<String, int> invoiceNoCounts,
  ) {
    final query = _filterQuery.trim().toLowerCase();
    if (query.isNotEmpty) {
      final haystack =
          '${doc.invoiceNo} ${doc.sellerName} ${doc.sellerTaxId} ${doc.date} ${doc.total} ${doc.note}'
              .toLowerCase();
      if (!haystack.contains(query)) return false;
    }
    for (final rule in _filterRules) {
      if (!_matchesFilterRule(doc, rule)) return false;
    }
    final schema = widget.controller.fieldSchema;
    switch (_filterMode) {
      case _SidebarFilterMode.all:
        return true;
      case _SidebarFilterMode.missingRequired:
        return schema.missingRequiredFields(doc.toFieldValueMap()).isNotEmpty;
      case _SidebarFilterMode.duplicate:
        final norm = DuplicateInvoiceDetector.normalizeInvoiceNo(doc.invoiceNo);
        return norm.isNotEmpty && (invoiceNoCounts[norm] ?? 0) > 1;
      case _SidebarFilterMode.pendingSync:
        return doc.verified && !doc.synced;
      case _SidebarFilterMode.ocr:
        return doc.recognitionSource.trim().toLowerCase() == 'ocr';
      case _SidebarFilterMode.qrCode:
        return doc.recognitionSource.trim().toLowerCase() == 'qr';
      case _SidebarFilterMode.ai:
        return doc.recognitionSource.trim().toLowerCase() == 'ai';
    }
  }

  List<InvoiceDocument> _visiblePendingDocuments() {
    final allDocs = widget.controller.activeBatch?.documents ?? const [];
    final pendingDocs = allDocs.where((d) => !d.verified).toList();
    if (!_hasActiveSidebarFilter) return pendingDocs;
    final counts = _computeInvoiceNoCounts(allDocs);
    return pendingDocs
        .where((d) => _matchesSidebarFilter(d, counts))
        .toList();
  }

  List<InvoiceDocument> _visibleVerifiedDocuments() {
    final allDocs = widget.controller.activeBatch?.documents ?? const [];
    final verifiedDocs = allDocs.where((d) => d.verified).toList();
    if (!_hasActiveSidebarFilter) return verifiedDocs;
    final counts = _computeInvoiceNoCounts(allDocs);
    return verifiedDocs
        .where((d) => _matchesSidebarFilter(d, counts))
        .toList();
  }

  String? _pickNextPendingDocumentId({
    required List<InvoiceDocument> pendingBefore,
    required String removedId,
    required List<InvoiceDocument> remainingPending,
  }) {
    if (remainingPending.isEmpty) return null;
    final remainingIds = remainingPending.map((d) => d.id).toSet();
    final currentIndex = pendingBefore.indexWhere((d) => d.id == removedId);
    if (currentIndex >= 0) {
      // Prefer the next item after the confirmed one in the visible pending list.
      for (var i = currentIndex + 1; i < pendingBefore.length; i++) {
        final candidateId = pendingBefore[i].id;
        if (remainingIds.contains(candidateId)) {
          return candidateId;
        }
      }
      // If there is no next item (was last), step up to the closest preceding item.
      for (var i = currentIndex - 1; i >= 0; i--) {
        final candidateId = pendingBefore[i].id;
        if (remainingIds.contains(candidateId)) {
          return candidateId;
        }
      }
    }
    return remainingPending.first.id;
  }

  Future<void> _showDocumentContextMenu(
    InvoiceDocument doc,
    Offset globalPosition, {
    required List<InvoiceDocument> sectionDocs,
  }) async {
    final visibleDocs = [
      ..._visiblePendingDocuments(),
      ..._visibleVerifiedDocuments(),
    ];
    final List<InvoiceDocument> targets;
    if (_checkedIds.contains(doc.id) && _checkedIds.length > 1) {
      targets = visibleDocs.where((d) => _checkedIds.contains(d.id)).toList();
    } else {
      if (_selectedDocumentId != doc.id ||
          _checkedIds.isNotEmpty ||
          _selectionCleared) {
        setState(() {
          _selectionCleared = false;
          _selectedDocumentId = doc.id;
          _selectionAnchorId = doc.id;
          _checkedIds.clear();
        });
      }
      targets = [doc];
    }
    if (targets.isEmpty) return;

    final overlay = Overlay.of(context).context.findRenderObject() as RenderBox?;
    final overlaySize = overlay?.size ?? MediaQuery.of(context).size;
    final selectedAction = await showMenu<String>(
      context: context,
      position: RelativeRect.fromRect(
        Rect.fromLTWH(globalPosition.dx, globalPosition.dy, 1, 1),
        Offset.zero & overlaySize,
      ),
      elevation: 8,
      color: InvoxTheme.surface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: const BorderSide(color: InvoxTheme.border),
      ),
      items: [
        PopupMenuItem<String>(
          key: const Key('desktop-doc-context-ai-fix'),
          value: 'ai_fix',
          height: 36,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.auto_awesome_rounded,
                size: 16,
                color: InvoxTheme.inkPrimary,
              ),
              const SizedBox(width: 8),
              Text(
                targets.length > 1 ? 'AI 辨識（${targets.length} 筆）' : 'AI 辨識',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: InvoxTheme.inkPrimary,
                ),
              ),
              const SizedBox(width: 6),
              const Icon(
                Icons.chevron_right_rounded,
                size: 15,
                color: InvoxTheme.inkMuted,
              ),
            ],
          ),
        ),
        const PopupMenuDivider(height: 6),
        PopupMenuItem<String>(
          key: const Key('desktop-doc-context-delete'),
          value: 'delete',
          height: 36,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.delete_outline_rounded,
                size: 16,
                color: Color(0xFFDC2626),
              ),
              const SizedBox(width: 8),
              Text(
                targets.length > 1 ? '刪除已選取的 ${targets.length} 筆發票' : '刪除發票',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFFDC2626),
                ),
              ),
            ],
          ),
        ),
      ],
    );
    if (!mounted) return;
    if (selectedAction == 'ai_fix') {
      final mode = await showMenu<AiFixMode>(
        context: context,
        position: RelativeRect.fromRect(
          Rect.fromLTWH(globalPosition.dx, globalPosition.dy, 1, 1),
          Offset.zero & overlaySize,
        ),
        elevation: 8,
        color: InvoxTheme.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(10),
          side: const BorderSide(color: InvoxTheme.border),
        ),
        items: [
          for (final m in AiFixMode.values)
            PopupMenuItem<AiFixMode>(
              key: Key('desktop-doc-context-ai-mode-${m.name}'),
              value: m,
              height: 36,
              child: Tooltip(
                message: m.hoverHint,
                waitDuration: const Duration(milliseconds: 180),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      switch (m) {
                        AiFixMode.ocrText => Icons.text_snippet_outlined,
                        AiFixMode.fullImage => Icons.image_outlined,
                        AiFixMode.autoTextThenImage =>
                          Icons.auto_awesome_outlined,
                      },
                      size: 15,
                      color: InvoxTheme.inkSecondary,
                    ),
                    const SizedBox(width: 8),
                    Text(
                      m.label,
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: InvoxTheme.inkPrimary,
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      );
      if (mode != null && mounted) {
        await _triggerAiFixForDocuments(targets, mode);
      }
      return;
    }
    if (selectedAction == 'delete') {
      await _confirmDeleteDocuments(targets);
    }
  }

  Future<void> _triggerAiFixForDocuments(
    List<InvoiceDocument> docs,
    AiFixMode mode,
  ) async {
    if (docs.isEmpty) return;
    final total = docs.length;
    _showStatusMessage(
      total > 1
          ? '開始 AI 辨識（$total 筆，${mode.label}）…'
          : '開始 AI 辨識（${mode.label}）…',
    );
    var completed = 0;
    String? firstError;
    for (var i = 0; i < total; i++) {
      if (!mounted) return;
      final doc = docs[i];
      if (total > 1 && i > 0) {
        _showStatusMessage('AI 辨識中（${i + 1}/$total）…');
      }
      try {
        final res = await widget.controller.requestAsyncAiFix(
          doc.id,
          mode: mode,
        );
        if (res != null) completed++;
      } catch (error) {
        firstError ??= error.toString();
      }
    }
    if (!mounted) return;
    if (firstError != null) {
      _showStatusMessage(
        completed > 0
            ? '已完成 $completed/$total 筆，部分失敗：$firstError'
            : firstError,
      );
    } else if (completed > 0) {
      _showStatusMessage(
        total > 1 ? '已完成 $completed 筆 AI 辨識' : '已完成 AI 辨識',
      );
    }
  }

  Future<void> _confirmDeleteDocuments(List<InvoiceDocument> docs) async {
    if (docs.isEmpty) return;
    final isBatch = docs.length > 1;
    final label = docs.first.invoiceNo.isNotEmpty
        ? docs.first.invoiceNo
        : '此筆發票';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        key: const Key('desktop-delete-doc-dialog'),
        backgroundColor: InvoxTheme.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        title: Text(
          isBatch ? '批次刪除發票' : '刪除發票',
          style: const TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w700,
            color: InvoxTheme.inkPrimary,
          ),
        ),
        content: Text(
          isBatch
              ? '確定要從目前批次刪除已選取的 ${docs.length} 筆發票嗎？'
              : '確定要從目前批次刪除「$label」嗎？',
          style: const TextStyle(fontSize: 13, color: InvoxTheme.inkSecondary),
        ),
        actions: [
          OutlinedButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            key: const Key('desktop-delete-doc-confirm-btn'),
            onPressed: () => Navigator.of(ctx).pop(true),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
              foregroundColor: InvoxTheme.surface,
            ),
            child: const Text('刪除'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    final deletedIds = <String>{};
    for (final doc in docs) {
      await widget.controller.deleteDocument(doc.id);
      deletedIds.add(doc.id);
    }
    if (!mounted) return;
    setState(() {
      _checkedIds.removeAll(deletedIds);
      if (_selectedDocumentId != null &&
          deletedIds.contains(_selectedDocumentId)) {
        _selectedDocumentId = null;
      }
      if (_selectionAnchorId != null &&
          deletedIds.contains(_selectionAnchorId)) {
        _selectionAnchorId = null;
      }
    });
  }

  bool _isTextInputFocused() {
    final focused = FocusManager.instance.primaryFocus;
    final ctx = focused?.context;
    if (ctx == null) return false;
    return ctx.widget is EditableText ||
        ctx.findAncestorWidgetOfExactType<EditableText>() != null;
  }

  KeyEventResult _handleKeyEvent(FocusNode node, KeyEvent event) {
    final isDownOrRepeat = event is KeyDownEvent || event is KeyRepeatEvent;
    if (!isDownOrRepeat) return KeyEventResult.ignored;
    if (ModalRoute.of(context)?.isCurrent != true) {
      return KeyEventResult.ignored;
    }

    final key = event.logicalKey;
    final isEnter =
        key == LogicalKeyboardKey.enter ||
        key == LogicalKeyboardKey.numpadEnter;
    final isMetaOrCtrl =
        HardwareKeyboard.instance.isMetaPressed ||
        HardwareKeyboard.instance.isControlPressed;
    final isAlt = HardwareKeyboard.instance.isAltPressed;
    final isShift = HardwareKeyboard.instance.isShiftPressed;
    final inTextField = _isTextInputFocused();

    if (event is KeyDownEvent &&
        key == LogicalKeyboardKey.tab &&
        !inTextField) {
      final focused = _reviewFormKey.currentState?.focusFirstField() ?? false;
      if (focused) {
        return KeyEventResult.handled;
      }
    }

    if (event is KeyDownEvent && isEnter && (isMetaOrCtrl || !inTextField)) {
      _reviewFormKey.currentState?.submitCurrentDocument();
      return KeyEventResult.handled;
    }

    if (key == LogicalKeyboardKey.arrowUp && (isAlt || !inTextField)) {
      _navigateByDelta(-1, extendSelection: isShift);
      return KeyEventResult.handled;
    }

    if (key == LogicalKeyboardKey.arrowDown && (isAlt || !inTextField)) {
      _navigateByDelta(1, extendSelection: isShift);
      return KeyEventResult.handled;
    }

    return KeyEventResult.ignored;
  }

  /// Checks whether [docs] still satisfies the active [_sortMode].
  /// Same-day (or equal-amount) swaps keep the sort invariant intact;
  /// moving an item across a different date/amount boundary clears [_sortMode].
  static bool _satisfiesSortMode(
    List<InvoiceDocument> docs,
    _SidebarSortMode mode,
  ) {
    if (mode == _SidebarSortMode.manual || docs.length < 2) return true;
    for (var i = 0; i < docs.length - 1; i++) {
      final a = docs[i];
      final b = docs[i + 1];
      switch (mode) {
        case _SidebarSortMode.dateAsc:
        case _SidebarSortMode.dateDesc:
          final da = InvoiceDateFormat.tryParse(a.date);
          final db = InvoiceDateFormat.tryParse(b.date);
          if (da == null && db != null) return false;
          if (da != null && db != null) {
            final cmp = da.compareTo(db);
            if (mode == _SidebarSortMode.dateAsc && cmp > 0) return false;
            if (mode == _SidebarSortMode.dateDesc && cmp < 0) return false;
          }
        case _SidebarSortMode.amountDesc:
          if (a.numericTotal < b.numericTotal) return false;
        case _SidebarSortMode.amountAsc:
          if (a.numericTotal > b.numericTotal) return false;
        case _SidebarSortMode.manual:
          break;
      }
    }
    return true;
  }

  Future<void> _handleManualReorder({
    required bool verified,
    required int oldIndex,
    required int newIndex,
  }) async {
    final batch = widget.controller.activeBatch;
    if (batch == null) return;
    final sectionDocs = batch.documents
        .where((d) => d.verified == verified)
        .toList();
    if (oldIndex < 0 || oldIndex >= sectionDocs.length) return;
    final targetIndex = newIndex.clamp(0, sectionDocs.length - 1);
    if (oldIndex == targetIndex) return;

    if (_sortMode != _SidebarSortMode.manual) {
      final simulated = List<InvoiceDocument>.of(sectionDocs);
      final moved = simulated.removeAt(oldIndex);
      simulated.insert(targetIndex, moved);

      if (!_satisfiesSortMode(simulated, _sortMode)) {
        final cancelSort = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            key: const Key('desktop-sort-violation-dialog'),
            backgroundColor: InvoxTheme.surface,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
            ),
            title: const Text(
              '違反目前排序規則',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: InvoxTheme.inkPrimary,
              ),
            ),
            content: const Text(
              '此次手動調整違反了目前的排序順序。是否取消排序並套用這次移動？\n（選擇「取消」將維持原排序並撤銷本次拖拉）',
              style: TextStyle(fontSize: 13, color: InvoxTheme.inkSecondary),
            ),
            actions: [
              OutlinedButton(
                key: const Key('desktop-sort-violation-cancel-btn'),
                onPressed: () => Navigator.of(ctx).pop(false),
                child: const Text('取消'),
              ),
              FilledButton(
                key: const Key('desktop-sort-violation-confirm-btn'),
                onPressed: () => Navigator.of(ctx).pop(true),
                style: FilledButton.styleFrom(
                  backgroundColor: InvoxTheme.inkPrimary,
                  foregroundColor: InvoxTheme.surface,
                ),
                child: const Text('取消排序'),
              ),
            ],
          ),
        );
        if (cancelSort != true || !mounted) return;
        setState(() => _sortMode = _SidebarSortMode.manual);
      }
    }

    await widget.controller.reorderDocumentsInSection(
      verified: verified,
      oldIndex: oldIndex,
      newIndex: newIndex,
    );
  }

  Future<void> _openBatchManagerDialog() async {
    await widget.controller.ensureHistoryLoaded();
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (_) => _BatchManagerDialog(
        controller: widget.controller,
        onSwitchBatch: (batchId) => _switchBatch(batchId),
        onShowStatus: (msg) => _showStatusMessage(msg),
      ),
    );
  }

  Future<void> _openNewBatchDialog() async {
    final createdName = await showDialog<String>(
      context: context,
      builder: (_) =>
          _NewBatchDialog(initialName: widget.controller.defaultBatchName),
    );

    if (createdName == null || !mounted) return;
    if (widget.controller.activeBatch != null) {
      await widget.controller.endActiveBatch();
    }
    await widget.controller.startBatch(createdName);
    if (!mounted) return;
    setState(() {
      _selectionCleared = false;
      _checkedIds.clear();
      _docTileKeys.clear();
      _selectedDocumentId = null;
    });
  }

  Future<void> _switchBatch(String batchId) async {
    if (widget.controller.activeBatch?.id == batchId) return;
    await widget.controller.reopenHistoryBatch(batchId);
    if (!mounted) return;
    setState(() {
      _selectionCleared = false;
      _checkedIds.clear();
      _docTileKeys.clear();
      _selectedDocumentId = null;
    });
  }

  Future<void> _exportBatchPdfDirectly(Batch batch) async {
    if (batch.documents.isEmpty) return;
    try {
      await widget.controller.exportBatchPdf(
        batch,
        destination: ShareDestination.files,
      );
    } catch (e) {
      _showStatusMessage('匯出 PDF 失敗：$e');
    }
  }

  Future<void> _openSettingsDialog() async {
    await showDialog<void>(
      context: context,
      builder: (ctx) => Dialog(
        key: const Key('desktop-settings-dialog'),
        backgroundColor: InvoxTheme.background,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 460, maxHeight: 560),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(16),
            child: AnimatedBuilder(
              animation: widget.controller,
              builder: (_, _) => Stack(
                children: [
                  SettingsTabScreen(controller: widget.controller),
                  Positioned(
                    top: 6,
                    right: 6,
                    child: IconButton(
                      key: const Key('desktop-settings-close-btn'),
                      onPressed: () => Navigator.of(ctx).pop(),
                      icon: const Icon(
                        Icons.close,
                        size: 18,
                        color: InvoxTheme.inkSecondary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Focus(
      focusNode: _keyboardFocusNode,
      autofocus: true,
      onKeyEvent: _handleKeyEvent,
      child: AnimatedBuilder(
        animation: Listenable.merge([widget.controller, _lanServer]),
        builder: (context, _) {
          final activeBatch = widget.controller.activeBatch;
          final allDocs = activeBatch?.documents ?? const <InvoiceDocument>[];
          final invoiceNoCounts = <String, int>{};
          for (final doc in allDocs) {
            final norm = DuplicateInvoiceDetector.normalizeInvoiceNo(
              doc.invoiceNo,
            );
            if (norm.isNotEmpty) {
              invoiceNoCounts[norm] = (invoiceNoCounts[norm] ?? 0) + 1;
            }
          }
          final pendingDocs = allDocs.where((d) => !d.verified).toList();
          final verifiedDocs = allDocs.where((d) => d.verified).toList();
          final selectedDoc = _resolveSelectedDocument(activeBatch);

          return Scaffold(
            backgroundColor: InvoxTheme.background,
            body: Column(
              children: [
                _buildTopBar(context, activeBatch),
                Expanded(
                  child: LayoutBuilder(
                    builder: (context, constraints) {
                      final sidebarWidth = (constraints.maxWidth * 0.22)
                          .clamp(210.0, 270.0);
                      return Row(
                        children: [
                          if (_sidebarOpen)
                            SizedBox(
                              key: const Key('desktop-sidebar'),
                              width: sidebarWidth,
                                child: _buildSidebar(
                                  pendingDocs: pendingDocs,
                                  verifiedDocs: verifiedDocs,
                                  invoiceNoCounts: invoiceNoCounts,
                                  selectedDoc: selectedDoc,
                                ),
                            ),
                          Expanded(
                            flex: 40,
                            child: DesktopInvoiceViewer(
                              document: selectedDoc,
                              dateFormat: widget.controller.dateFormat,
                              enabledFields:
                                  widget.controller.fieldSchema.enabledFields,
                              isAiFixing:
                                  (selectedDoc != null &&
                                      widget.controller.isAiFixing(
                                        selectedDoc.id,
                                      )) ||
                                  _checkedIds.any(
                                    (id) => widget.controller.isAiFixing(id),
                                  ),
                              onRequestAiFix: selectedDoc == null
                                  ? null
                                  : (mode) {
                                      final visibleDocs = [
                                        ..._visiblePendingDocuments(),
                                        ..._visibleVerifiedDocuments(),
                                      ];
                                      final multiTargets = _checkedIds.length > 1
                                          ? visibleDocs
                                                .where(
                                                  (d) =>
                                                      _checkedIds.contains(d.id),
                                                )
                                                .toList()
                                          : const <InvoiceDocument>[];
                                      final targets = multiTargets.length > 1
                                          ? multiTargets
                                          : [selectedDoc];
                                      _triggerAiFixForDocuments(targets, mode);
                                    },
                              onAssignField: (fieldKey, value) => _reviewFormKey
                                  .currentState
                                  ?.setFieldValue(fieldKey, value),
                              onRotationChanged: selectedDoc == null
                                  ? null
                                  : (turns) => widget.controller
                                        .setDocumentRotation(
                                          selectedDoc.id,
                                          turns,
                                        ),
                            ),
                          ),
                          Expanded(
                            flex: 38,
                            child: DesktopReviewForm(
                              key: _reviewFormKey,
                              document: selectedDoc,
                              schema: widget.controller.fieldSchema,
                              batchDocuments: allDocs,
                              invoiceNoCounts: invoiceNoCounts,
                              taxReverseEnabled:
                                  widget.controller.taxReverseEnabled,
                              dateFormat: widget.controller.dateFormat,
                              onConfirm: _confirmAndSaveDocument,
                              onAutoSave: _autoSaveDraftDocument,
                              onNavigate: _navigateByDelta,
                              onFinishEditing: () =>
                                  _keyboardFocusNode.requestFocus(),
                            ),
                          ),
                        ],
                      );
                    },
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _buildTopBar(BuildContext context, Batch? activeBatch) {
    final allBatches = <Batch>[
      ?activeBatch,
      ...widget.controller.historyBatches.where(
        (b) => b.id != activeBatch?.id,
      ),
    ];
    final sheetTarget = widget.controller.sheetTarget;
    final pendingSync = widget.controller.pendingSyncCount;
    final connected = _lanServer.isClientConnected;

    return Container(
      height: 52,
      padding: const EdgeInsets.symmetric(horizontal: 14),
      decoration: const BoxDecoration(
        color: InvoxTheme.surface,
        border: Border(bottom: BorderSide(color: InvoxTheme.border)),
      ),
      child: Row(
        children: [
          // Left Zone: Sidebar toggle + Batch Selector + New Batch
          IconButton(
            key: const Key('desktop-sidebar-toggle-btn'),
            tooltip: _sidebarOpen ? '收合側邊欄' : '展開側邊欄',
            onPressed: () => setState(() => _sidebarOpen = !_sidebarOpen),
            icon: Icon(
              _sidebarOpen
                  ? Icons.view_sidebar_outlined
                  : Icons.view_sidebar,
              size: 18,
              color: InvoxTheme.inkSecondary,
            ),
            padding: const EdgeInsets.all(6),
            constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
          ),
          const SizedBox(width: 6),
          // Modern Batch Selector Popover
          PopupMenuButton<String>(
            key: const Key('desktop-batch-dropdown'),
            tooltip: '切換作業批次',
            offset: const Offset(0, 38),
            elevation: 8,
            color: InvoxTheme.surface,
            surfaceTintColor: Colors.transparent,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: const BorderSide(color: InvoxTheme.border),
            ),
            onSelected: (value) {
              if (value == '__manage__') {
                _openBatchManagerDialog();
              } else {
                _switchBatch(value);
              }
            },
            itemBuilder: (context) => [
              for (final b in allBatches)
                PopupMenuItem<String>(
                  value: b.id,
                  height: 44,
                  child: Row(
                    children: [
                      SizedBox(
                        width: 18,
                        child: b.id == activeBatch?.id
                            ? const Icon(
                                Icons.check_rounded,
                                size: 15,
                                color: InvoxTheme.emerald,
                              )
                            : const Icon(
                                Icons.folder_outlined,
                                size: 14,
                                color: InvoxTheme.inkMuted,
                              ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Text(
                              b.isArchived ? '${b.name} (已封存)' : b.name,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: b.id == activeBatch?.id
                                    ? FontWeight.w700
                                    : FontWeight.w500,
                                color: InvoxTheme.inkPrimary,
                              ),
                            ),
                            Text(
                              '${b.documents.length} 張 · NT\$ ${b.totalAmount}',
                              style: const TextStyle(
                                fontSize: 10,
                                color: InvoxTheme.inkMuted,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              const PopupMenuDivider(height: 8),
              const PopupMenuItem<String>(
                key: Key('desktop-batch-menu-manage-item'),
                value: '__manage__',
                height: 36,
                child: Row(
                  children: [
                    Icon(
                      Icons.tune_rounded,
                      size: 14,
                      color: InvoxTheme.inkPrimary,
                    ),
                    SizedBox(width: 8),
                    Text(
                      '批次管理…',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: InvoxTheme.inkPrimary,
                      ),
                    ),
                  ],
                ),
              ),
            ],
            child: Container(
              height: 34,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(
                color: InvoxTheme.background,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: InvoxTheme.border),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(
                    Icons.folder_outlined,
                    size: 14,
                    color: InvoxTheme.inkSecondary,
                  ),
                  const SizedBox(width: 7),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 168),
                    child: Text(
                      activeBatch?.name ?? '選擇或建立批次',
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: activeBatch != null
                            ? FontWeight.w600
                            : FontWeight.w500,
                        color: activeBatch != null
                            ? InvoxTheme.inkPrimary
                            : InvoxTheme.inkSecondary,
                      ),
                    ),
                  ),
                  const SizedBox(width: 4),
                  const Icon(
                    Icons.keyboard_arrow_down_rounded,
                    size: 16,
                    color: InvoxTheme.inkSecondary,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 8),
          OutlinedButton(
            key: const Key('desktop-new-batch-btn'),
            onPressed: _openNewBatchDialog,
            style: OutlinedButton.styleFrom(
              foregroundColor: InvoxTheme.inkPrimary,
              side: const BorderSide(color: InvoxTheme.border),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(8),
              ),
            ),
            child: const Text(
              '＋ 新批次',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500),
            ),
          ),
          const SizedBox(width: 6),
          OutlinedButton.icon(
            key: const Key('desktop-batch-manager-btn'),
            onPressed: _openBatchManagerDialog,
            icon: const Icon(Icons.folder_copy_outlined, size: 13),
            label: const Text(
              '批次管理',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500),
            ),
            style: OutlinedButton.styleFrom(
              foregroundColor: InvoxTheme.inkSecondary,
              side: const BorderSide(color: InvoxTheme.border),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(8),
              ),
            ),
          ),

          const Spacer(),

          // Center Zone: Phone Connection Capsule
          InkWell(
            key: const Key('desktop-pair-capsule'),
            onTap: () => showPairingQrDialog(context, server: _lanServer),
            borderRadius: BorderRadius.circular(999),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              decoration: BoxDecoration(
                color: connected
                    ? InvoxTheme.emeraldSurface
                    : InvoxTheme.background,
                borderRadius: BorderRadius.circular(999),
                border: Border.all(
                  color: connected
                      ? InvoxTheme.emeraldBorder
                      : InvoxTheme.border,
                ),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: connected
                          ? InvoxTheme.emerald
                          : InvoxTheme.inkMuted,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 7),
                  Text(
                    connected
                        ? '${_lanServer.connectedClientName} 已連線'
                        : '配對手機',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: connected
                          ? InvoxTheme.emerald
                          : InvoxTheme.inkPrimary,
                    ),
                  ),
                ],
              ),
            ),
          ),

          const Spacer(),

          // Right Zone: Google Sheets + Export PDF + Settings
          OutlinedButton(
            key: const Key('desktop-sheets-btn'),
            onPressed: () => showGoogleSheetsManagerDialog(
              context,
              controller: widget.controller,
              onStatusMessage: _showStatusMessage,
            ),
            style: OutlinedButton.styleFrom(
              backgroundColor: sheetTarget != null
                  ? InvoxTheme.emeraldSurface
                  : InvoxTheme.surface,
              foregroundColor: sheetTarget != null
                  ? InvoxTheme.emerald
                  : InvoxTheme.inkPrimary,
              side: BorderSide(
                color: sheetTarget != null
                    ? InvoxTheme.emeraldBorder
                    : InvoxTheme.border,
              ),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(8),
              ),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  Icons.table_chart_outlined,
                  size: 14,
                  color: sheetTarget != null
                      ? InvoxTheme.sheetsGreen
                      : InvoxTheme.inkSecondary,
                ),
                const SizedBox(width: 6),
                Text(
                  sheetTarget != null ? sheetTarget.sheetTabName : '連結試算表',
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (pendingSync > 0) ...[
                  const SizedBox(width: 6),
                  Container(
                    key: const Key('desktop-pending-sync-badge'),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 1,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEF3C7),
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      '$pendingSync 待同步',
                      style: const TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFFB45309),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 8),
          FilledButton(
            key: const Key('desktop-export-pdf-btn'),
            onPressed: activeBatch == null || activeBatch.documents.isEmpty
                ? null
                : () => _exportBatchPdfDirectly(activeBatch),
            style: FilledButton.styleFrom(
              backgroundColor: InvoxTheme.inkPrimary,
              foregroundColor: InvoxTheme.surface,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(8),
              ),
            ),
            child: const Text(
              '匯出 PDF',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
            ),
          ),
          const SizedBox(width: 8),
          IconButton(
            key: const Key('desktop-settings-btn'),
            tooltip: '設定與欄位範本',
            onPressed: _openSettingsDialog,
            icon: const Icon(
              Icons.settings_outlined,
              size: 18,
              color: InvoxTheme.inkSecondary,
            ),
            padding: const EdgeInsets.all(6),
            constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
          ),
        ],
      ),
    );
  }

  Future<void> _moveDocsToPending(List<InvoiceDocument> docs) async {
    if (docs.isEmpty || _isConfirming) return;
    _isConfirming = true;
    try {
      for (final doc in docs) {
        if (doc.verified) {
          await widget.controller.setDocumentVerified(doc.id, false);
        }
      }
      if (!mounted) return;
      setState(() {
        for (final doc in docs) {
          _checkedIds.remove(doc.id);
        }
        _selectedDocumentId = docs.first.id;
      });
    } finally {
      _isConfirming = false;
    }
  }

  Future<void> _moveDocsToVerified(
    List<InvoiceDocument> docs,
    InvoiceDocument? selectedDoc,
  ) async {
    if (docs.isEmpty || _isConfirming) return;
    // Single pending doc matching active form -> submit form so edits are preserved.
    if (docs.length == 1 &&
        selectedDoc != null &&
        docs.single.id == selectedDoc.id) {
      setState(() => _checkedIds.remove(selectedDoc.id));
      _reviewFormKey.currentState?.submitCurrentDocument();
      return;
    }

    _isConfirming = true;
    try {
      final schema = widget.controller.fieldSchema;
      final missingLabelSet = <String>{};
      for (final doc in docs) {
        if (doc.verified) continue;
        for (final f in schema.missingRequiredFields(doc.toFieldValueMap())) {
          missingLabelSet.add(f.label);
        }
      }
      if (missingLabelSet.isNotEmpty) {
        final proceed = await _confirmMissingRequiredFields(
          missingLabelSet.toList(),
        );
        if (!proceed || !mounted) return;
      }

      final visiblePendingBefore = _visiblePendingDocuments();
      final movedIds = <String>[];
      for (final doc in docs) {
        if (doc.verified) continue;
        await widget.controller.setDocumentVerified(doc.id, true);
        movedIds.add(doc.id);
      }
      if (!mounted) return;
      final remainingVisiblePending = _visiblePendingDocuments();
      final nextId = movedIds.isNotEmpty
          ? _pickNextPendingDocumentId(
              pendingBefore: visiblePendingBefore,
              removedId: movedIds.last,
              remainingPending: remainingVisiblePending,
            )
          : null;
      setState(() {
        for (final id in movedIds) {
          _checkedIds.remove(id);
        }
        if (nextId != null) {
          _selectedDocumentId = nextId;
          _selectionAnchorId = nextId;
        } else if (movedIds.isNotEmpty) {
          _selectedDocumentId = movedIds.last;
          _selectionAnchorId = movedIds.last;
        }
      });
    } finally {
      _isConfirming = false;
    }
  }

  Widget _buildFilterRuleCard({
    required int index,
    required _SidebarFilterRule rule,
    required List<FieldDefinition> enabledFields,
  }) {
    final ops = _operatorsForField(rule.fieldKey);
    if (!ops.contains(rule.operator)) {
      rule.operator = ops.first;
    }
    final fieldLabel =
        enabledFields
            .where((f) => f.key == rule.fieldKey)
            .map((f) => f.label)
            .firstOrNull ??
        rule.fieldKey;
    final dateHint = widget.controller.dateFormat.example;
    final primaryHint = switch (rule.fieldKey) {
      StandardFieldKeys.date =>
        rule.operator == _SidebarFilterOperator.dateBetween
            ? '起日 ($dateHint)'
            : dateHint,
      StandardFieldKeys.invoiceNo => '例：AB-12345678',
      StandardFieldKeys.sellerTaxId || StandardFieldKeys.buyerTaxId => '8 碼統編',
      StandardFieldKeys.total ||
      StandardFieldKeys.subtotal ||
      StandardFieldKeys.tax => '金額數字',
      _ => '輸入值',
    };

    InputDecoration compactInputDecoration(String hint) => InputDecoration(
      isDense: true,
      filled: true,
      fillColor: InvoxTheme.background,
      hintText: hint,
      hintStyle: const TextStyle(fontSize: 10, color: InvoxTheme.inkMuted),
      contentPadding: const EdgeInsets.symmetric(horizontal: 7, vertical: 5),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(6),
        borderSide: const BorderSide(color: InvoxTheme.border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(6),
        borderSide: const BorderSide(color: InvoxTheme.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(6),
        borderSide: const BorderSide(color: InvoxTheme.inkPrimary),
      ),
    );

    return Container(
      key: Key('desktop-filter-rule-$index'),
      padding: const EdgeInsets.all(6),
      decoration: BoxDecoration(
        color: InvoxTheme.surface,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: InvoxTheme.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              // Field selector
              Expanded(
                flex: 6,
                child: PopupMenuButton<String>(
                  key: Key('desktop-filter-rule-field-$index'),
                  tooltip: '選擇欄位',
                  offset: const Offset(0, 28),
                  elevation: 8,
                  color: InvoxTheme.surface,
                  surfaceTintColor: Colors.transparent,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                    side: const BorderSide(color: InvoxTheme.border),
                  ),
                  onSelected: (nextKey) {
                    final nextOps = _operatorsForField(nextKey);
                    setState(() {
                      rule.fieldKey = nextKey;
                      if (!nextOps.contains(rule.operator)) {
                        rule.operator = nextOps.first;
                      }
                      rule.valueController.clear();
                      rule.secondaryValueController.clear();
                    });
                  },
                  itemBuilder: (_) => [
                    for (final f in enabledFields)
                      PopupMenuItem<String>(
                        value: f.key,
                        height: 30,
                        child: Row(
                          children: [
                            Icon(
                              rule.fieldKey == f.key
                                  ? Icons.check_rounded
                                  : Icons.label_outline_rounded,
                              size: 13,
                              color: rule.fieldKey == f.key
                                  ? InvoxTheme.inkPrimary
                                  : InvoxTheme.inkMuted,
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                f.label,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: rule.fieldKey == f.key
                                      ? FontWeight.w700
                                      : FontWeight.w500,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                  child: Container(
                    height: 24,
                    padding: const EdgeInsets.symmetric(horizontal: 6),
                    decoration: BoxDecoration(
                      color: InvoxTheme.background,
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: InvoxTheme.border),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            fieldLabel,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w600,
                              color: InvoxTheme.inkPrimary,
                            ),
                          ),
                        ),
                        const Icon(
                          Icons.keyboard_arrow_down_rounded,
                          size: 13,
                          color: InvoxTheme.inkSecondary,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 4),
              // Operator selector
              Expanded(
                flex: 4,
                child: PopupMenuButton<_SidebarFilterOperator>(
                  key: Key('desktop-filter-rule-op-$index'),
                  tooltip: '選擇條件',
                  offset: const Offset(0, 28),
                  elevation: 8,
                  color: InvoxTheme.surface,
                  surfaceTintColor: Colors.transparent,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                    side: const BorderSide(color: InvoxTheme.border),
                  ),
                  onSelected: (nextOp) {
                    setState(() => rule.operator = nextOp);
                  },
                  itemBuilder: (_) => [
                    for (final op in ops)
                      PopupMenuItem<_SidebarFilterOperator>(
                        value: op,
                        height: 30,
                        child: Row(
                          children: [
                            SizedBox(
                              width: 15,
                              child: rule.operator == op
                                  ? const Icon(
                                      Icons.check_rounded,
                                      size: 13,
                                      color: InvoxTheme.inkPrimary,
                                    )
                                  : null,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              op.label,
                              style: TextStyle(
                                fontSize: 11.5,
                                fontWeight: rule.operator == op
                                    ? FontWeight.w700
                                    : FontWeight.w500,
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                  child: Container(
                    height: 24,
                    padding: const EdgeInsets.symmetric(horizontal: 6),
                    decoration: BoxDecoration(
                      color: InvoxTheme.background,
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: InvoxTheme.border),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            rule.operator.label,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w600,
                              color: InvoxTheme.inkSecondary,
                            ),
                          ),
                        ),
                        const Icon(
                          Icons.keyboard_arrow_down_rounded,
                          size: 13,
                          color: InvoxTheme.inkSecondary,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 4),
              InkWell(
                key: Key('desktop-filter-rule-remove-$index'),
                onTap: () => _removeFilterRule(index),
                borderRadius: BorderRadius.circular(4),
                child: const Padding(
                  padding: EdgeInsets.all(2),
                  child: Icon(
                    Icons.close_rounded,
                    size: 13,
                    color: InvoxTheme.inkMuted,
                  ),
                ),
              ),
            ],
          ),
          if (rule.operator.needsPrimaryValue) ...[
            const SizedBox(height: 5),
            if (rule.operator.needsSecondaryValue)
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      key: Key('desktop-filter-rule-value-$index'),
                      controller: rule.valueController,
                      onChanged: (_) => setState(() {}),
                      style: const TextStyle(fontSize: 10.5),
                      decoration: compactInputDecoration(primaryHint),
                    ),
                  ),
                  const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 4),
                    child: Text(
                      '~',
                      style: TextStyle(
                        fontSize: 10.5,
                        color: InvoxTheme.inkMuted,
                      ),
                    ),
                  ),
                  Expanded(
                    child: TextField(
                      key: Key('desktop-filter-rule-value2-$index'),
                      controller: rule.secondaryValueController,
                      onChanged: (_) => setState(() {}),
                      style: const TextStyle(fontSize: 10.5),
                      decoration: compactInputDecoration('迄日 ($dateHint)'),
                    ),
                  ),
                ],
              )
            else
              TextField(
                key: Key('desktop-filter-rule-value-$index'),
                controller: rule.valueController,
                onChanged: (_) => setState(() {}),
                style: const TextStyle(fontSize: 10.5),
                decoration: compactInputDecoration(primaryHint),
              ),
          ],
        ],
      ),
    );
  }

  Widget _buildSidebar({
    required List<InvoiceDocument> pendingDocs,
    required List<InvoiceDocument> verifiedDocs,
    required Map<String, int> invoiceNoCounts,
    required InvoiceDocument? selectedDoc,
  }) {
    final selectedId = selectedDoc?.id;
    final checkedPending = pendingDocs
        .where((d) => _checkedIds.contains(d.id))
        .toList();
    final checkedVerified = verifiedDocs
        .where((d) => _checkedIds.contains(d.id))
        .toList();
    final hasAnyChecked =
        checkedPending.isNotEmpty || checkedVerified.isNotEmpty;

    final targetMoveUp = hasAnyChecked
        ? checkedVerified
        : (selectedDoc != null && selectedDoc.verified
              ? [selectedDoc]
              : const <InvoiceDocument>[]);
    final targetMoveDown = hasAnyChecked
        ? checkedPending
        : (selectedDoc != null && !selectedDoc.verified
              ? [selectedDoc]
              : const <InvoiceDocument>[]);

    final canMoveUp = targetMoveUp.isNotEmpty;
    final canMoveDown = targetMoveDown.isNotEmpty;
    final allPendingChecked =
        pendingDocs.isNotEmpty &&
        pendingDocs.every((d) => _checkedIds.contains(d.id));
    final allVerifiedChecked =
        verifiedDocs.isNotEmpty &&
        verifiedDocs.every((d) => _checkedIds.contains(d.id));

    bool isDocDuplicate(InvoiceDocument doc) {
      final norm = DuplicateInvoiceDetector.normalizeInvoiceNo(doc.invoiceNo);
      return norm.isNotEmpty && (invoiceNoCounts[norm] ?? 0) > 1;
    }

    final schema = widget.controller.fieldSchema;
    final enabledFields = schema.enabledFields;
    final enabledKeys = {for (final f in enabledFields) f.key};
    _filterRules.removeWhere((rule) {
      if (enabledKeys.contains(rule.fieldKey)) return false;
      rule.dispose();
      return true;
    });
    final hasActiveFilter = _hasActiveSidebarFilter;
    final visiblePendingDocs = hasActiveFilter
        ? pendingDocs
              .where((d) => _matchesSidebarFilter(d, invoiceNoCounts))
              .toList()
        : pendingDocs;
    final visibleVerifiedDocs = hasActiveFilter
        ? verifiedDocs
              .where((d) => _matchesSidebarFilter(d, invoiceNoCounts))
              .toList()
        : verifiedDocs;

    final allDocs = widget.controller.activeBatch?.documents ?? const [];
    int resolveScanOrder(InvoiceDocument doc) {
      if (doc.scanOrder != null) return doc.scanOrder!;
      final idx = allDocs.indexWhere((d) => d.id == doc.id);
      return idx >= 0 ? idx + 1 : 1;
    }

    return Container(
      decoration: const BoxDecoration(
        color: InvoxTheme.surface,
        border: Border(right: BorderSide(color: InvoxTheme.border)),
      ),
      child: Column(
        children: [
          // Shared Sidebar Control Bar (Scan Order, Reverse, Sort, Filter, Search)
          Container(
            key: const Key('desktop-sidebar-control-bar'),
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
            decoration: const BoxDecoration(
              color: InvoxTheme.background,
              border: Border(bottom: BorderSide(color: InvoxTheme.border)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Expanded(
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          alignment: Alignment.centerLeft,
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                          Tooltip(
                            message: _showScanOrder ? '隱藏掃描順序' : '顯示掃描順序',
                            child: InkWell(
                              key: const Key('desktop-toggle-scan-order-btn'),
                              onTap: () => setState(
                                () => _showScanOrder = !_showScanOrder,
                              ),
                              borderRadius: BorderRadius.circular(6),
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 5,
                                  vertical: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: _showScanOrder
                                      ? InvoxTheme.inkPrimary
                                      : InvoxTheme.surface,
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(
                                    color: _showScanOrder
                                        ? InvoxTheme.inkPrimary
                                        : InvoxTheme.border,
                                  ),
                                ),
                                child: Icon(
                                  Icons.format_list_numbered_rounded,
                                  size: 13,
                                  color: _showScanOrder
                                      ? InvoxTheme.surface
                                      : InvoxTheme.inkSecondary,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 4),
                          Tooltip(
                            message: '反轉上下順序',
                            child: InkWell(
                              key: const Key('desktop-reverse-order-btn'),
                              onTap: () async {
                                await widget.controller
                                    .reverseDocumentsInSection(
                                      verified: false,
                                    );
                                await widget.controller
                                    .reverseDocumentsInSection(
                                      verified: true,
                                    );
                                if (mounted &&
                                    _sortMode != _SidebarSortMode.manual) {
                                  setState(() {
                                    _sortMode = switch (_sortMode) {
                                      _SidebarSortMode.dateAsc =>
                                        _SidebarSortMode.dateDesc,
                                      _SidebarSortMode.dateDesc =>
                                        _SidebarSortMode.dateAsc,
                                      _SidebarSortMode.amountDesc =>
                                        _SidebarSortMode.amountAsc,
                                      _SidebarSortMode.amountAsc =>
                                        _SidebarSortMode.amountDesc,
                                      _SidebarSortMode.manual =>
                                        _SidebarSortMode.manual,
                                    };
                                  });
                                }
                              },
                              borderRadius: BorderRadius.circular(6),
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 5,
                                  vertical: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: InvoxTheme.surface,
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(color: InvoxTheme.border),
                                ),
                                child: const Icon(
                                  Icons.swap_vert_rounded,
                                  size: 13,
                                  color: InvoxTheme.inkSecondary,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 4),
                          PopupMenuButton<String>(
                            key: const Key('desktop-sidebar-sort-btn'),
                            tooltip: '排序待確認與已確認清單',
                            offset: const Offset(0, 30),
                            color: InvoxTheme.surface,
                            surfaceTintColor: Colors.transparent,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10),
                              side: const BorderSide(color: InvoxTheme.border),
                            ),
                            onSelected: (value) async {
                              switch (value) {
                                case 'date_asc':
                                  await widget.controller
                                      .sortDocumentsByDateInSection(
                                        verified: false,
                                        ascending: true,
                                      );
                                  await widget.controller
                                      .sortDocumentsByDateInSection(
                                        verified: true,
                                        ascending: true,
                                      );
                                  if (mounted) {
                                    setState(
                                      () => _sortMode =
                                          _SidebarSortMode.dateAsc,
                                    );
                                  }
                                case 'date_desc':
                                  await widget.controller
                                      .sortDocumentsByDateInSection(
                                        verified: false,
                                        ascending: false,
                                      );
                                  await widget.controller
                                      .sortDocumentsByDateInSection(
                                        verified: true,
                                        ascending: false,
                                      );
                                  if (mounted) {
                                    setState(
                                      () => _sortMode =
                                          _SidebarSortMode.dateDesc,
                                    );
                                  }
                                case 'amount_desc':
                                  await widget.controller
                                      .sortDocumentsByAmountInSection(
                                        verified: false,
                                        ascending: false,
                                      );
                                  await widget.controller
                                      .sortDocumentsByAmountInSection(
                                        verified: true,
                                        ascending: false,
                                      );
                                  if (mounted) {
                                    setState(
                                      () => _sortMode =
                                          _SidebarSortMode.amountDesc,
                                    );
                                  }
                                case 'amount_asc':
                                  await widget.controller
                                      .sortDocumentsByAmountInSection(
                                        verified: false,
                                        ascending: true,
                                      );
                                  await widget.controller
                                      .sortDocumentsByAmountInSection(
                                        verified: true,
                                        ascending: true,
                                      );
                                  if (mounted) {
                                    setState(
                                      () => _sortMode =
                                          _SidebarSortMode.amountAsc,
                                    );
                                  }
                                case 'reverse':
                                  await widget.controller
                                      .reverseDocumentsInSection(
                                        verified: false,
                                      );
                                  await widget.controller
                                      .reverseDocumentsInSection(
                                        verified: true,
                                      );
                                  if (mounted) {
                                    setState(() {
                                      _sortMode = switch (_sortMode) {
                                        _SidebarSortMode.dateAsc =>
                                          _SidebarSortMode.dateDesc,
                                        _SidebarSortMode.dateDesc =>
                                          _SidebarSortMode.dateAsc,
                                        _SidebarSortMode.amountDesc =>
                                          _SidebarSortMode.amountAsc,
                                        _SidebarSortMode.amountAsc =>
                                          _SidebarSortMode.amountDesc,
                                        _SidebarSortMode.manual =>
                                          _SidebarSortMode.manual,
                                      };
                                    });
                                  }
                              }
                            },
                            itemBuilder: (_) => [
                              for (final item in const [
                                (
                                  'date_asc',
                                  'desktop-sort-date-asc',
                                  '依日期（舊 → 新）',
                                  _SidebarSortMode.dateAsc,
                                ),
                                (
                                  'date_desc',
                                  'desktop-sort-date-desc',
                                  '依日期（新 → 舊）',
                                  _SidebarSortMode.dateDesc,
                                ),
                                (
                                  'amount_desc',
                                  'desktop-sort-amount-desc',
                                  '依金額（高 → 低）',
                                  _SidebarSortMode.amountDesc,
                                ),
                                (
                                  'amount_asc',
                                  'desktop-sort-amount-asc',
                                  '依金額（低 → 高）',
                                  _SidebarSortMode.amountAsc,
                                ),
                              ])
                                PopupMenuItem<String>(
                                  key: Key(item.$2),
                                  value: item.$1,
                                  height: 34,
                                  child: Row(
                                    children: [
                                      SizedBox(
                                        width: 16,
                                        child: _sortMode == item.$4
                                            ? const Icon(
                                                Icons.check_rounded,
                                                size: 14,
                                                color: InvoxTheme.emerald,
                                              )
                                            : null,
                                      ),
                                      const SizedBox(width: 4),
                                      Text(
                                        item.$3,
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: _sortMode == item.$4
                                              ? FontWeight.w700
                                              : FontWeight.w500,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              const PopupMenuDivider(height: 8),
                              const PopupMenuItem<String>(
                                key: Key('desktop-sort-reverse-all'),
                                value: 'reverse',
                                height: 34,
                                child: Row(
                                  children: [
                                    SizedBox(width: 20),
                                    Text(
                                      '反轉目前順序',
                                      style: TextStyle(fontSize: 12),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 5,
                                vertical: 4,
                              ),
                              decoration: BoxDecoration(
                                color: _sortMode != _SidebarSortMode.manual
                                    ? InvoxTheme.inkPrimary
                                    : InvoxTheme.surface,
                                borderRadius: BorderRadius.circular(6),
                                border: Border.all(
                                  color: _sortMode != _SidebarSortMode.manual
                                      ? InvoxTheme.inkPrimary
                                      : InvoxTheme.border,
                                ),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    Icons.sort_rounded,
                                    size: 13,
                                    color: _sortMode != _SidebarSortMode.manual
                                        ? InvoxTheme.surface
                                        : InvoxTheme.inkSecondary,
                                  ),
                                  const SizedBox(width: 2),
                                  Text(
                                    switch (_sortMode) {
                                      _SidebarSortMode.dateAsc => 'Sort ↑',
                                      _SidebarSortMode.dateDesc => 'Sort ↓',
                                      _SidebarSortMode.amountDesc => 'Sort \$↓',
                                      _SidebarSortMode.amountAsc => 'Sort \$↑',
                                      _SidebarSortMode.manual => 'Sort',
                                    },
                                    key: const Key('desktop-sidebar-sort-label'),
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w600,
                                      color:
                                          _sortMode != _SidebarSortMode.manual
                                          ? InvoxTheme.surface
                                          : InvoxTheme.inkPrimary,
                                    ),
                                  ),
                                  Icon(
                                    Icons.keyboard_arrow_down_rounded,
                                    size: 12,
                                    color: _sortMode != _SidebarSortMode.manual
                                        ? InvoxTheme.surface
                                        : InvoxTheme.inkMuted,
                                  ),
                                ],
                              ),
                            ),
                          ),
                          const SizedBox(width: 4),
                          InkWell(
                            key: const Key('desktop-sidebar-filter-btn'),
                            onTap: () => setState(
                              () => _filterBarOpen = !_filterBarOpen,
                            ),
                            borderRadius: BorderRadius.circular(6),
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 5,
                                vertical: 4,
                              ),
                              decoration: BoxDecoration(
                                color:
                                    (_filterBarOpen ||
                                        _filterMode !=
                                            _SidebarFilterMode.all ||
                                        _filterRules.isNotEmpty)
                                    ? InvoxTheme.inkPrimary
                                    : InvoxTheme.surface,
                                borderRadius: BorderRadius.circular(6),
                                border: Border.all(
                                  color:
                                      (_filterBarOpen ||
                                          _filterMode !=
                                              _SidebarFilterMode.all ||
                                          _filterRules.isNotEmpty)
                                      ? InvoxTheme.inkPrimary
                                      : InvoxTheme.border,
                                ),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    Icons.filter_list_rounded,
                                    size: 13,
                                    color:
                                        (_filterBarOpen ||
                                            _filterMode !=
                                                _SidebarFilterMode.all ||
                                            _filterRules.isNotEmpty)
                                        ? InvoxTheme.surface
                                        : InvoxTheme.inkSecondary,
                                  ),
                                  const SizedBox(width: 2),
                                  Text(
                                    'Filter',
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w600,
                                      color:
                                          (_filterBarOpen ||
                                              _filterMode !=
                                                  _SidebarFilterMode.all ||
                                              _filterRules.isNotEmpty)
                                          ? InvoxTheme.surface
                                          : InvoxTheme.inkPrimary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                    const SizedBox(width: 4),
                    Tooltip(
                      message: _searchBarOpen ? '收合搜尋列' : '搜尋發票',
                      child: InkWell(
                        key: const Key('desktop-sidebar-search-btn'),
                        onTap: () {
                          final nextOpen = !_searchBarOpen;
                          setState(() => _searchBarOpen = nextOpen);
                          if (nextOpen) {
                            WidgetsBinding.instance.addPostFrameCallback((_) {
                              if (mounted && _searchBarOpen) {
                                _searchFocusNode.requestFocus();
                              }
                            });
                          }
                        },
                        borderRadius: BorderRadius.circular(6),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 5,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color:
                                (_searchBarOpen ||
                                    _filterQuery.trim().isNotEmpty)
                                ? InvoxTheme.inkPrimary
                                : InvoxTheme.surface,
                            borderRadius: BorderRadius.circular(6),
                            border: Border.all(
                              color:
                                  (_searchBarOpen ||
                                      _filterQuery.trim().isNotEmpty)
                                  ? InvoxTheme.inkPrimary
                                  : InvoxTheme.border,
                            ),
                          ),
                          child: Icon(
                            Icons.search_rounded,
                            size: 13,
                            color:
                                (_searchBarOpen ||
                                    _filterQuery.trim().isNotEmpty)
                                ? InvoxTheme.surface
                                : InvoxTheme.inkSecondary,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                if (_searchBarOpen) ...[
                  const SizedBox(height: 6),
                  TextField(
                    key: const Key('desktop-sidebar-filter-input'),
                    controller: _filterQueryController,
                    focusNode: _searchFocusNode,
                    onChanged: (v) => setState(() => _filterQuery = v),
                    style: const TextStyle(fontSize: 11),
                    decoration: InputDecoration(
                      isDense: true,
                      filled: true,
                      fillColor: InvoxTheme.surface,
                      hintText: '搜尋號碼、賣方、日期、金額…',
                      hintStyle: const TextStyle(
                        fontSize: 11,
                        color: InvoxTheme.inkMuted,
                      ),
                      prefixIcon: const Icon(
                        Icons.search_rounded,
                        size: 14,
                        color: InvoxTheme.inkMuted,
                      ),
                      prefixIconConstraints: const BoxConstraints(
                        minWidth: 28,
                        minHeight: 26,
                      ),
                      suffixIcon: _filterQuery.isNotEmpty
                          ? InkWell(
                              key: const Key('desktop-sidebar-search-clear-btn'),
                              onTap: () {
                                _filterQueryController.clear();
                                setState(() => _filterQuery = '');
                              },
                              child: const Icon(
                                Icons.close_rounded,
                                size: 14,
                                color: InvoxTheme.inkMuted,
                              ),
                            )
                          : null,
                      suffixIconConstraints: const BoxConstraints(
                        minWidth: 26,
                        minHeight: 26,
                      ),
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 6,
                      ),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(6),
                        borderSide: const BorderSide(color: InvoxTheme.border),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(6),
                        borderSide: const BorderSide(color: InvoxTheme.border),
                      ),
                    ),
                  ),
                ],
                if (_filterBarOpen) ...[
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      const Text(
                        '快速篩選',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w600,
                          color: InvoxTheme.inkSecondary,
                        ),
                      ),
                      const Spacer(),
                      if (hasActiveFilter)
                        InkWell(
                          key: const Key('desktop-sidebar-filter-clear-btn'),
                          onTap: _clearAllFilters,
                          borderRadius: BorderRadius.circular(4),
                          child: const Padding(
                            padding: EdgeInsets.symmetric(
                              horizontal: 4,
                              vertical: 2,
                            ),
                            child: Text(
                              '清除篩選',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w600,
                                color: Color(0xFFDC2626),
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Wrap(
                    spacing: 4,
                    runSpacing: 4,
                    children: [
                      for (final entry in const [
                        (_SidebarFilterMode.missingRequired, '缺必要欄'),
                        (_SidebarFilterMode.duplicate, '重複'),
                        (_SidebarFilterMode.pendingSync, '待同步'),
                        (_SidebarFilterMode.ocr, 'OCR'),
                        (_SidebarFilterMode.qrCode, 'QR Code'),
                        (_SidebarFilterMode.ai, 'AI 辨識'),
                      ])
                        InkWell(
                          key: Key('desktop-filter-chip-${entry.$1.name}'),
                          onTap: () => setState(() {
                            _filterMode = _filterMode == entry.$1
                                ? _SidebarFilterMode.all
                                : entry.$1;
                          }),
                          borderRadius: BorderRadius.circular(999),
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 7,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: _filterMode == entry.$1
                                  ? InvoxTheme.inkPrimary
                                  : InvoxTheme.surface,
                              borderRadius: BorderRadius.circular(999),
                              border: Border.all(
                                color: _filterMode == entry.$1
                                    ? InvoxTheme.inkPrimary
                                    : InvoxTheme.border,
                              ),
                            ),
                            child: Text(
                              entry.$2,
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w600,
                                color: _filterMode == entry.$1
                                    ? InvoxTheme.surface
                                    : InvoxTheme.inkSecondary,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                  if (_filterRules.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    for (var i = 0; i < _filterRules.length; i++) ...[
                      if (i > 0) const SizedBox(height: 6),
                      _buildFilterRuleCard(
                        index: i,
                        rule: _filterRules[i],
                        enabledFields: enabledFields,
                      ),
                    ],
                  ],
                  const SizedBox(height: 6),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: InkWell(
                      key: const Key('desktop-filter-add-rule-btn'),
                      onTap: () => _addFilterRule(enabledFields),
                      borderRadius: BorderRadius.circular(6),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: InvoxTheme.surface,
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(color: InvoxTheme.border),
                        ),
                        child: const Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.add_rounded,
                              size: 13,
                              color: InvoxTheme.inkSecondary,
                            ),
                            SizedBox(width: 3),
                            Text(
                              '新增篩選條件',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w600,
                                color: InvoxTheme.inkSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
          // Top section: 待確認佇列
          _SidebarSectionHeader(
            title: '待確認佇列',
            count: visiblePendingDocs.length,
            badgeKey: const Key('desktop-pending-count-badge'),
            badgeBackground: const Color(0xFFFEF3C7),
            badgeForeground: const Color(0xFF92400E),
            selectAllKey: const Key('desktop-select-all-pending-btn'),
            allSelected: allPendingChecked,
            onToggleSelectAll: pendingDocs.isEmpty
                ? null
                : () => _toggleSelectAllInSection(pendingDocs),
            leadingAction: Tooltip(
              message: _sidebarExpand == _SidebarExpandState.pendingExpanded
                  ? '還原上下分割'
                  : '放大待確認佇列',
              child: InkWell(
                key: const Key('desktop-expand-pending-btn'),
                onTap: () => setState(() {
                  _sidebarExpand =
                      _sidebarExpand == _SidebarExpandState.pendingExpanded
                      ? _SidebarExpandState.split
                      : _SidebarExpandState.pendingExpanded;
                }),
                borderRadius: BorderRadius.circular(5),
                child: Container(
                  padding: const EdgeInsets.all(3),
                  decoration: BoxDecoration(
                    color: _sidebarExpand == _SidebarExpandState.pendingExpanded
                        ? InvoxTheme.inkPrimary
                        : Colors.transparent,
                    borderRadius: BorderRadius.circular(5),
                    border: Border.all(
                      color:
                          _sidebarExpand == _SidebarExpandState.pendingExpanded
                          ? InvoxTheme.inkPrimary
                          : InvoxTheme.border,
                    ),
                  ),
                  child: Icon(
                    _sidebarExpand == _SidebarExpandState.pendingExpanded
                        ? Icons.close_fullscreen_rounded
                        : Icons.open_in_full_rounded,
                    size: 13,
                    color: _sidebarExpand == _SidebarExpandState.pendingExpanded
                        ? InvoxTheme.surface
                        : InvoxTheme.inkSecondary,
                  ),
                ),
              ),
            ),
          ),
          if (_sidebarExpand != _SidebarExpandState.verifiedExpanded)
            Expanded(
              child: visiblePendingDocs.isEmpty
                  ? Center(
                      child: Text(
                        hasActiveFilter ? '無符合篩選條件的單據' : '佇列已清空 ✓',
                        style: const TextStyle(
                          fontSize: 11,
                          color: InvoxTheme.inkMuted,
                        ),
                      ),
                    )
                  : ReorderableListView.builder(
                      key: const Key('desktop-pending-reorder-list'),
                      scrollController: _pendingListScrollController,
                      padding: const EdgeInsets.all(8),
                      buildDefaultDragHandles: false,
                      itemCount: visiblePendingDocs.length,
                      onReorderItem: (oldIndex, newIndex) {
                        if (hasActiveFilter) return;
                        _handleManualReorder(
                          verified: false,
                          oldIndex: oldIndex,
                          newIndex: newIndex,
                        );
                      },
                      itemBuilder: (context, index) {
                        final doc = visiblePendingDocs[index];
                        return ReorderableDragStartListener(
                          key: ValueKey('pending-drag-${doc.id}'),
                          index: index,
                          child: Padding(
                            padding: EdgeInsets.only(
                              bottom: index == visiblePendingDocs.length - 1
                                  ? 0
                                  : 6,
                            ),
                            child: KeyedSubtree(
                              key: _tileKeyFor(doc.id),
                              child: _SidebarDocTile(
                                document: doc,
                                selected:
                                    doc.id == selectedId ||
                                    _checkedIds.contains(doc.id),
                                scanOrder: _showScanOrder
                                    ? resolveScanOrder(doc)
                                    : null,
                                isDuplicate: isDocDuplicate(doc),
                                showSyncBadge: false,
                                onTap: () => _selectDocument(
                                  doc.id,
                                  sectionDocs: visiblePendingDocs,
                                ),
                                onSecondaryTapDown: (pos) =>
                                    _showDocumentContextMenu(
                                      doc,
                                      pos,
                                      sectionDocs: visiblePendingDocs,
                                    ),
                              ),
                            ),
                          ),
                        );
                      },
                    ),
            ),
          Container(
            key: const Key('desktop-queue-transfer-bar'),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: const BoxDecoration(
              color: InvoxTheme.background,
              border: Border.symmetric(
                horizontal: BorderSide(color: InvoxTheme.border),
              ),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                OutlinedButton(
                  key: const Key('desktop-move-to-pending-btn'),
                  onPressed: canMoveUp
                      ? () => _moveDocsToPending(targetMoveUp)
                      : null,
                  style: OutlinedButton.styleFrom(
                    foregroundColor: InvoxTheme.inkPrimary,
                    disabledForegroundColor: InvoxTheme.inkMuted,
                    side: BorderSide(
                      color: canMoveUp
                          ? InvoxTheme.border
                          : const Color(0xFFE2E8F0),
                    ),
                    backgroundColor: InvoxTheme.surface,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 4,
                    ),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                  ),
                  child: const Tooltip(
                    message: '移回待確認佇列',
                    child: Icon(Icons.arrow_upward_rounded, size: 16),
                  ),
                ),
                const SizedBox(width: 10),
                OutlinedButton(
                  key: const Key('desktop-move-to-verified-btn'),
                  onPressed: canMoveDown
                      ? () => _moveDocsToVerified(targetMoveDown, selectedDoc)
                      : null,
                  style: OutlinedButton.styleFrom(
                    foregroundColor: InvoxTheme.inkPrimary,
                    disabledForegroundColor: InvoxTheme.inkMuted,
                    side: BorderSide(
                      color: canMoveDown
                          ? InvoxTheme.border
                          : const Color(0xFFE2E8F0),
                    ),
                    backgroundColor: InvoxTheme.surface,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 4,
                    ),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                  ),
                  child: const Tooltip(
                    message: '移至已確認清單',
                    child: Icon(Icons.arrow_downward_rounded, size: 16),
                  ),
                ),
              ],
            ),
          ),
          // Bottom section: 已確認清單
          _SidebarSectionHeader(
            title: '已確認清單',
            count: visibleVerifiedDocs.length,
            badgeKey: const Key('desktop-verified-count-badge'),
            badgeBackground: const Color(0xFFF1F5F9),
            badgeForeground: InvoxTheme.inkSecondary,
            selectAllKey: const Key('desktop-select-all-verified-btn'),
            allSelected: allVerifiedChecked,
            onToggleSelectAll: verifiedDocs.isEmpty
                ? null
                : () => _toggleSelectAllInSection(verifiedDocs),
            leadingAction: Tooltip(
              message: _sidebarExpand == _SidebarExpandState.verifiedExpanded
                  ? '還原上下分割'
                  : '放大已確認清單',
              child: InkWell(
                key: const Key('desktop-expand-verified-btn'),
                onTap: () => setState(() {
                  _sidebarExpand =
                      _sidebarExpand == _SidebarExpandState.verifiedExpanded
                      ? _SidebarExpandState.split
                      : _SidebarExpandState.verifiedExpanded;
                }),
                borderRadius: BorderRadius.circular(5),
                child: Container(
                  padding: const EdgeInsets.all(3),
                  decoration: BoxDecoration(
                    color:
                        _sidebarExpand == _SidebarExpandState.verifiedExpanded
                        ? InvoxTheme.inkPrimary
                        : Colors.transparent,
                    borderRadius: BorderRadius.circular(5),
                    border: Border.all(
                      color:
                          _sidebarExpand == _SidebarExpandState.verifiedExpanded
                          ? InvoxTheme.inkPrimary
                          : InvoxTheme.border,
                    ),
                  ),
                  child: Icon(
                    _sidebarExpand == _SidebarExpandState.verifiedExpanded
                        ? Icons.close_fullscreen_rounded
                        : Icons.open_in_full_rounded,
                    size: 13,
                    color:
                        _sidebarExpand == _SidebarExpandState.verifiedExpanded
                        ? InvoxTheme.surface
                        : InvoxTheme.inkSecondary,
                  ),
                ),
              ),
            ),
          ),
          if (_sidebarExpand != _SidebarExpandState.pendingExpanded)
            Expanded(
              child: visibleVerifiedDocs.isEmpty
                  ? Center(
                      child: Text(
                        hasActiveFilter ? '無符合篩選條件的單據' : '尚無已確認單據',
                        style: const TextStyle(
                          fontSize: 11,
                          color: InvoxTheme.inkMuted,
                        ),
                      ),
                    )
                  : ReorderableListView.builder(
                      key: const Key('desktop-verified-reorder-list'),
                      scrollController: _verifiedListScrollController,
                      padding: const EdgeInsets.all(8),
                      buildDefaultDragHandles: false,
                      itemCount: visibleVerifiedDocs.length,
                      onReorderItem: (oldIndex, newIndex) {
                        if (hasActiveFilter) return;
                        _handleManualReorder(
                          verified: true,
                          oldIndex: oldIndex,
                          newIndex: newIndex,
                        );
                      },
                      itemBuilder: (context, index) {
                        final doc = visibleVerifiedDocs[index];
                        return ReorderableDragStartListener(
                          key: ValueKey('verified-drag-${doc.id}'),
                          index: index,
                          child: Padding(
                            padding: EdgeInsets.only(
                              bottom: index == visibleVerifiedDocs.length - 1
                                  ? 0
                                  : 6,
                            ),
                            child: KeyedSubtree(
                              key: _tileKeyFor(doc.id),
                              child: _SidebarDocTile(
                                document: doc,
                                selected:
                                    doc.id == selectedId ||
                                    _checkedIds.contains(doc.id),
                                scanOrder: _showScanOrder
                                    ? resolveScanOrder(doc)
                                    : null,
                                isDuplicate: false,
                                showSyncBadge: true,
                                onTap: () => _selectDocument(
                                  doc.id,
                                  sectionDocs: visibleVerifiedDocs,
                                ),
                                onSecondaryTapDown: (pos) =>
                                    _showDocumentContextMenu(
                                      doc,
                                      pos,
                                      sectionDocs: visibleVerifiedDocs,
                                    ),
                              ),
                            ),
                          ),
                        );
                      },
                    ),
            ),
        ],
      ),
    );
  }
}

class _SidebarSectionHeader extends StatelessWidget {
  const _SidebarSectionHeader({
    required this.title,
    required this.count,
    required this.badgeKey,
    required this.badgeBackground,
    required this.badgeForeground,
    this.selectAllKey,
    this.allSelected = false,
    this.onToggleSelectAll,
    this.leadingAction,
  });

  final String title;
  final int count;
  final Key badgeKey;
  final Color badgeBackground;
  final Color badgeForeground;
  final Key? selectAllKey;
  final bool allSelected;
  final VoidCallback? onToggleSelectAll;
  final Widget? leadingAction;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: Color(0xFFF1F5F9))),
      ),
      child: Row(
        children: [
          Text(
            title,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: InvoxTheme.inkPrimary,
            ),
          ),
          const Spacer(),
          if (leadingAction != null) ...[
            leadingAction!,
            const SizedBox(width: 6),
          ],
          if (onToggleSelectAll != null) ...[
            InkWell(
              key: selectAllKey,
              onTap: onToggleSelectAll,
              borderRadius: BorderRadius.circular(4),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                child: Text(
                  allSelected ? '取消' : '全選',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w500,
                    color: InvoxTheme.inkSecondary,
                  ),
                ),
              ),
            ),
            const SizedBox(width: 6),
          ],
          Container(
            key: badgeKey,
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
            decoration: BoxDecoration(
              color: badgeBackground,
              borderRadius: BorderRadius.circular(999),
            ),
            child: Text(
              '$count',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: badgeForeground,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _SidebarDocTile extends StatelessWidget {
  const _SidebarDocTile({
    required this.document,
    required this.selected,
    required this.isDuplicate,
    required this.showSyncBadge,
    required this.onTap,
    required this.onSecondaryTapDown,
    this.scanOrder,
  });

  final InvoiceDocument document;
  final bool selected;
  final bool isDuplicate;
  final bool showSyncBadge;
  final VoidCallback onTap;
  final ValueChanged<Offset> onSecondaryTapDown;
  final int? scanOrder;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onSecondaryTapDown: (details) =>
          onSecondaryTapDown(details.globalPosition),
      child: InkWell(
        key: Key('desktop-doc-tile-${document.id}'),
        onTap: onTap,
        borderRadius: BorderRadius.circular(8),
        child: Container(
        padding: const EdgeInsets.all(8),
        decoration: BoxDecoration(
          color: selected ? InvoxTheme.inkPrimary : InvoxTheme.surface,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: selected ? InvoxTheme.inkPrimary : InvoxTheme.border,
          ),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            if (scanOrder != null) ...[
              Container(
                key: Key('desktop-doc-order-${document.id}'),
                constraints: const BoxConstraints(minWidth: 20),
                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                margin: const EdgeInsets.only(right: 8),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: selected
                      ? const Color(0xFF334155)
                      : InvoxTheme.background,
                  borderRadius: BorderRadius.circular(5),
                  border: Border.all(
                    color: selected
                        ? const Color(0xFF475569)
                        : InvoxTheme.border,
                  ),
                ),
                child: Text(
                  '$scanOrder',
                  style: TextStyle(
                    fontSize: 10,
                    fontFamily: 'monospace',
                    fontWeight: FontWeight.w700,
                    color: selected
                        ? InvoxTheme.surface
                        : InvoxTheme.inkSecondary,
                  ),
                ),
              ),
            ],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                  child: Text(
                    document.invoiceNo.isNotEmpty
                        ? document.invoiceNo
                        : '未辨識號碼',
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12,
                      fontFamily: 'monospace',
                      fontWeight: FontWeight.w600,
                      color: selected
                          ? InvoxTheme.surface
                          : InvoxTheme.inkPrimary,
                    ),
                  ),
                ),
                const SizedBox(width: 4),
                if (showSyncBadge && !document.synced)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 5,
                      vertical: 1,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEF3C7),
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: const Text(
                      '待同步',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF92400E),
                      ),
                    ),
                  )
                else if (!showSyncBadge)
                  Text(
                    '\$${document.total.isNotEmpty ? document.total : '?'}',
                    style: TextStyle(
                      fontSize: 11,
                      fontFamily: 'monospace',
                      fontWeight: FontWeight.w600,
                      color: selected
                          ? const Color(0xFF6EE7B7)
                          : InvoxTheme.inkSecondary,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 4),
            Row(
              children: [
                Expanded(
                  child: Text(
                    document.sellerName.isNotEmpty
                        ? document.sellerName
                        : '待補賣方',
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 11,
                      color: selected
                          ? const Color(0xFFCBD5E1)
                          : InvoxTheme.inkSecondary,
                    ),
                  ),
                ),
                if (isDuplicate)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 5,
                      vertical: 1,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFBBF24),
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: const Text(
                      '重複',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                        color: InvoxTheme.inkPrimary,
                      ),
                    ),
                  )
                else if (showSyncBadge)
                  Text(
                    '\$${document.total.isNotEmpty ? document.total : '0'}',
                    style: TextStyle(
                      fontSize: 11,
                      fontFamily: 'monospace',
                      color: selected
                          ? const Color(0xFFCBD5E1)
                          : InvoxTheme.inkSecondary,
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
          ],
        ),
      ),
    ),
    );
  }
}

class _NewBatchDialog extends StatefulWidget {
  const _NewBatchDialog({required this.initialName});

  final String initialName;

  @override
  State<_NewBatchDialog> createState() => _NewBatchDialogState();
}

class _NewBatchDialogState extends State<_NewBatchDialog> {
  late final TextEditingController _nameController;

  @override
  void initState() {
    super.initState();
    _nameController = TextEditingController(text: widget.initialName);
  }

  @override
  void dispose() {
    _nameController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      key: const Key('desktop-new-batch-dialog'),
      backgroundColor: InvoxTheme.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      title: const Text(
        '建立新作業批次',
        style: TextStyle(
          fontSize: 15,
          fontWeight: FontWeight.w700,
          color: InvoxTheme.inkPrimary,
        ),
      ),
      content: TextField(
        key: const Key('desktop-new-batch-name-input'),
        controller: _nameController,
        autofocus: true,
        onSubmitted: (val) => Navigator.of(context).pop(val),
        decoration: InputDecoration(
          hintText: '輸入批次名稱...',
          isDense: true,
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(8),
            borderSide: const BorderSide(color: InvoxTheme.border),
          ),
        ),
      ),
      actions: [
        OutlinedButton(
          onPressed: () => Navigator.of(context).pop(),
          style: OutlinedButton.styleFrom(
            foregroundColor: InvoxTheme.inkSecondary,
            side: const BorderSide(color: InvoxTheme.border),
          ),
          child: const Text('取消'),
        ),
        FilledButton(
          key: const Key('desktop-new-batch-confirm-btn'),
          onPressed: () => Navigator.of(context).pop(_nameController.text),
          style: FilledButton.styleFrom(
            backgroundColor: InvoxTheme.inkPrimary,
            foregroundColor: InvoxTheme.surface,
          ),
          child: const Text('建立並切換'),
        ),
      ],
    );
  }
}

class _BatchManagerDialog extends StatefulWidget {
  const _BatchManagerDialog({
    required this.controller,
    required this.onSwitchBatch,
    required this.onShowStatus,
  });

  final InvoxAppController controller;
  final Future<void> Function(String batchId) onSwitchBatch;
  final ValueChanged<String> onShowStatus;

  @override
  State<_BatchManagerDialog> createState() => _BatchManagerDialogState();
}

class _BatchManagerDialogState extends State<_BatchManagerDialog> {
  final Set<String> _selectedIds = <String>{};
  final Map<String, GlobalKey> _batchItemKeys = <String, GlobalKey>{};
  bool? _dragSelectTarget;
  int? _dragStartIndex;
  Set<String> _dragInitialSelection = <String>{};
  String? _renamingBatchId;
  final TextEditingController _renameBatchController = TextEditingController();
  bool _isBusy = false;

  @override
  void dispose() {
    _renameBatchController.dispose();
    super.dispose();
  }

  void _startRenameBatch(Batch batch) {
    if (_isBusy) return;
    setState(() {
      _renamingBatchId = batch.id;
      _renameBatchController.text = batch.name;
      _renameBatchController.selection = TextSelection(
        baseOffset: 0,
        extentOffset: batch.name.length,
      );
    });
  }

  Future<void> _commitRenameBatch(Batch batch) async {
    final trimmed = _renameBatchController.text.trim();
    if (trimmed.isEmpty || trimmed == batch.name) {
      setState(() => _renamingBatchId = null);
      return;
    }
    setState(() => _isBusy = true);
    try {
      await widget.controller.renameBatch(batch.id, trimmed);
      if (mounted) {
        setState(() => _renamingBatchId = null);
        widget.onShowStatus('已更新批次名稱：$trimmed');
      }
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  void _beginBatchCheckboxDrag(List<Batch> allBatches, int index) {
    if (_isBusy || index < 0 || index >= allBatches.length) return;
    final id = allBatches[index].id;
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

  void _updateBatchCheckboxDrag(List<Batch> allBatches, double globalDy) {
    final startIdx = _dragStartIndex;
    final targetChecked = _dragSelectTarget;
    if (startIdx == null || targetChecked == null) return;
    int? hoveredIndex;
    for (var i = 0; i < allBatches.length; i++) {
      final key = _batchItemKeys[allBatches[i].id];
      final renderObj = key?.currentContext?.findRenderObject();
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
      final id = allBatches[i].id;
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

  void _endBatchCheckboxDrag() {
    _dragStartIndex = null;
    _dragSelectTarget = null;
    _dragInitialSelection = <String>{};
  }

  List<Batch> _allBatches() {
    final active = widget.controller.activeBatch;
    return <Batch>[
      ?active,
      ...widget.controller.historyBatches.where((b) => b.id != active?.id),
    ];
  }

  Future<void> _handleDeleteSelected(List<Batch> allBatches) async {
    final activeId = widget.controller.activeBatch?.id;
    final deletable = allBatches
        .where((b) => _selectedIds.contains(b.id) && b.id != activeId)
        .toList();
    if (deletable.isEmpty) {
      widget.onShowStatus('無法刪除目前作業中的批次');
      return;
    }

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        key: const Key('batch-manager-delete-confirm-dialog'),
        backgroundColor: InvoxTheme.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        title: const Text(
          '刪除歷史批次',
          style: TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w700,
            color: InvoxTheme.inkPrimary,
          ),
        ),
        content: Text(
          '確定要刪除已選取的 ${deletable.length} 個歷史批次？此操作無法復原。',
          style: const TextStyle(fontSize: 13, color: InvoxTheme.inkSecondary),
        ),
        actions: [
          OutlinedButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            key: const Key('batch-manager-delete-confirm-btn'),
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

    setState(() => _isBusy = true);
    try {
      for (final batch in deletable) {
        await widget.controller.deleteHistoryBatch(batch.id);
        _selectedIds.remove(batch.id);
      }
      if (mounted) {
        widget.onShowStatus('已刪除 ${deletable.length} 個歷史批次');
      }
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  Future<void> _handleExportPdf(List<Batch> selectedBatches) async {
    if (selectedBatches.isEmpty) return;
    final nonEmptyBatches = selectedBatches
        .where((b) => b.documents.isNotEmpty)
        .toList();
    if (nonEmptyBatches.isEmpty) {
      if (mounted) widget.onShowStatus('選取的批次沒有可匯出的發票');
      return;
    }
    setState(() => _isBusy = true);
    try {
      final Batch exportTarget;
      if (nonEmptyBatches.length == 1) {
        exportTarget = nonEmptyBatches.first;
      } else {
        final mergedDocs = <InvoiceDocument>[
          for (final batch in nonEmptyBatches) ...batch.documents,
        ];
        exportTarget = Batch(
          id: 'merged-${DateTime.now().millisecondsSinceEpoch}',
          name: 'Invox 批次合併 ${widget.controller.defaultBatchName}',
          createdAt: DateTime.now(),
          documents: mergedDocs,
        );
      }
      await widget.controller.exportBatchPdf(
        exportTarget,
        destination: ShareDestination.files,
      );
      if (mounted) {
        widget.onShowStatus(
          nonEmptyBatches.length == 1
              ? '已匯出 PDF（共 ${exportTarget.documents.length} 張發票）'
              : '已將 ${nonEmptyBatches.length} 個批次合併匯出為 1 份 PDF（共 ${exportTarget.documents.length} 張發票）',
        );
      }
    } catch (e) {
      if (mounted) widget.onShowStatus('匯出 PDF 失敗：$e');
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  Future<void> _handleExportGoogleSheet(List<Batch> selectedBatches) async {
    if (selectedBatches.isEmpty) return;
    final defaultTitle = selectedBatches.length == 1
        ? selectedBatches.first.name
        : 'Invox 批次匯出 ${widget.controller.defaultBatchName}';

    final chosenTitle = await showDialog<String>(
      context: context,
      builder: (_) => _SheetExportTitleDialog(
        initialTitle: defaultTitle,
        batchCount: selectedBatches.length,
      ),
    );
    if (chosenTitle == null || chosenTitle.isEmpty || !mounted) return;

    setState(() => _isBusy = true);
    try {
      final created = await widget.controller.exportBatchesToGoogleSheet(
        title: chosenTitle,
        batches: selectedBatches,
      );
      if (mounted) {
        widget.onShowStatus(
          '已匯出至「${created.spreadsheetTitle}」（共 ${selectedBatches.length} 個分頁）',
        );
      }
    } catch (e) {
      if (mounted) {
        widget.onShowStatus('匯出至 Google Sheet 失敗：$e');
      }
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      key: const Key('desktop-batch-manager-dialog'),
      backgroundColor: InvoxTheme.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 620, maxHeight: 540),
        child: AnimatedBuilder(
          animation: widget.controller,
          builder: (context, _) {
            final allBatches = _allBatches();
            final activeId = widget.controller.activeBatch?.id;
            final validIds = allBatches.map((b) => b.id).toSet();
            _selectedIds.removeWhere((id) => !validIds.contains(id));

            final selectedBatches = allBatches
                .where((b) => _selectedIds.contains(b.id))
                .toList();
            final allSelected =
                allBatches.isNotEmpty &&
                _selectedIds.length == allBatches.length;
            final hasDeletable = selectedBatches.any((b) => b.id != activeId);

            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Header
                Container(
                  padding: const EdgeInsets.fromLTRB(18, 14, 10, 14),
                  decoration: const BoxDecoration(
                    border: Border(
                      bottom: BorderSide(color: InvoxTheme.border),
                    ),
                  ),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.folder_copy_outlined,
                        size: 18,
                        color: InvoxTheme.inkPrimary,
                      ),
                      const SizedBox(width: 8),
                      const Text(
                        '批次管理',
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: InvoxTheme.inkPrimary,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        '共 ${allBatches.length} 個批次',
                        style: const TextStyle(
                          fontSize: 12,
                          color: InvoxTheme.inkMuted,
                        ),
                      ),
                      const Spacer(),
                      IconButton(
                        key: const Key('batch-manager-close-btn'),
                        onPressed: _isBusy
                            ? null
                            : () => Navigator.of(context).pop(),
                        icon: const Icon(
                          Icons.close,
                          size: 18,
                          color: InvoxTheme.inkSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
                // Select-all bar
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 6,
                  ),
                  color: InvoxTheme.background,
                  child: Row(
                    children: [
                      Checkbox(
                        key: const Key('batch-manager-select-all'),
                        value: allSelected,
                        onChanged: allBatches.isEmpty || _isBusy
                            ? null
                            : (checked) {
                                setState(() {
                                  if (checked == true) {
                                    _selectedIds
                                      ..clear()
                                      ..addAll(allBatches.map((b) => b.id));
                                  } else {
                                    _selectedIds.clear();
                                  }
                                });
                              },
                        activeColor: InvoxTheme.inkPrimary,
                        materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      ),
                      const SizedBox(width: 4),
                      Text(
                        _selectedIds.isEmpty
                            ? '勾選批次以進行匯出或刪除'
                            : '已選取 ${_selectedIds.length} 個批次',
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w500,
                          color: InvoxTheme.inkSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
                // Batch List
                Expanded(
                  child: allBatches.isEmpty
                      ? const Center(
                          child: Text(
                            '尚無任何作業批次',
                            style: TextStyle(
                              fontSize: 13,
                              color: InvoxTheme.inkMuted,
                            ),
                          ),
                        )
                      : ListView.separated(
                          padding: const EdgeInsets.all(12),
                          itemCount: allBatches.length,
                          separatorBuilder: (_, _) =>
                              const SizedBox(height: 8),
                          itemBuilder: (context, index) {
                            final batch = allBatches[index];
                            final isActive = batch.id == activeId;
                            final isSelected = _selectedIds.contains(batch.id);
                            final itemKey = _batchItemKeys.putIfAbsent(
                              batch.id,
                              () => GlobalKey(
                                debugLabel: 'batch-manager-row-${batch.id}',
                              ),
                            );
                            final isRenaming = _renamingBatchId == batch.id;
                            return Container(
                              key: itemKey,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 10,
                              ),
                              decoration: BoxDecoration(
                                color: isSelected
                                    ? const Color(0xFFF8FAFC)
                                    : InvoxTheme.surface,
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(
                                  color: isSelected
                                      ? InvoxTheme.inkPrimary
                                      : InvoxTheme.border,
                                ),
                              ),
                              child: Row(
                                children: [
                                  Listener(
                                    key: Key(
                                      'batch-manager-check-${batch.id}',
                                    ),
                                    behavior: HitTestBehavior.opaque,
                                    onPointerDown: (_) =>
                                        _beginBatchCheckboxDrag(
                                          allBatches,
                                          index,
                                        ),
                                    onPointerMove: (event) =>
                                        _updateBatchCheckboxDrag(
                                          allBatches,
                                          event.position.dy,
                                        ),
                                    onPointerUp: (_) =>
                                        _endBatchCheckboxDrag(),
                                    onPointerCancel: (_) =>
                                        _endBatchCheckboxDrag(),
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
                                                          'batch-manager-rename-input-${batch.id}',
                                                        ),
                                                        controller:
                                                            _renameBatchController,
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
                                                            _commitRenameBatch(
                                                              batch,
                                                            ),
                                                      ),
                                                    ),
                                                    const SizedBox(width: 4),
                                                    InkWell(
                                                      key: const Key(
                                                        'batch-manager-rename-confirm-btn',
                                                      ),
                                                      onTap: _isBusy
                                                          ? null
                                                          : () =>
                                                                _commitRenameBatch(
                                                                  batch,
                                                                ),
                                                      child: const Padding(
                                                        padding: EdgeInsets.all(
                                                          2,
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
                                                      key: const Key(
                                                        'batch-manager-rename-cancel-btn',
                                                      ),
                                                      onTap: () => setState(
                                                        () => _renamingBatchId =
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
                                                ),
                                              )
                                            else
                                              Flexible(
                                                child: InkWell(
                                                  key: Key(
                                                    'batch-manager-name-${batch.id}',
                                                  ),
                                                  onTap: _isBusy
                                                      ? null
                                                      : () => _startRenameBatch(
                                                          batch,
                                                        ),
                                                  borderRadius:
                                                      BorderRadius.circular(4),
                                                  child: Padding(
                                                    padding:
                                                        const EdgeInsets.symmetric(
                                                          vertical: 1,
                                                        ),
                                                    child: Text(
                                                      batch.name,
                                                      overflow:
                                                          TextOverflow.ellipsis,
                                                      style: const TextStyle(
                                                        fontSize: 13,
                                                        fontWeight:
                                                            FontWeight.w600,
                                                        color: InvoxTheme
                                                            .inkPrimary,
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              ),
                                              if (isActive) ...[
                                                const SizedBox(width: 6),
                                                Container(
                                                  padding:
                                                      const EdgeInsets.symmetric(
                                                        horizontal: 6,
                                                        vertical: 1,
                                                      ),
                                                  decoration: BoxDecoration(
                                                    color: InvoxTheme
                                                        .emeraldSurface,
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
                                                      fontWeight:
                                                          FontWeight.w600,
                                                      color: InvoxTheme.emerald,
                                                    ),
                                                  ),
                                                ),
                                              ],
                                            ],
                                          ),
                                          const SizedBox(height: 2),
                                          Text(
                                            '${batch.documents.length} 張發票 · 總計 NT\$ ${batch.totalAmount}',
                                            style: const TextStyle(
                                              fontSize: 11,
                                              color: InvoxTheme.inkSecondary,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    ConstrainedBox(
                                      constraints: const BoxConstraints(
                                        maxWidth: 210,
                                      ),
                                      child: batch.sheetTarget != null
                                          ? Tooltip(
                                              message:
                                                  '試算表：${batch.sheetTarget!.spreadsheetTitle}\n工作表：${batch.sheetTarget!.sheetTabName}',
                                              child: Container(
                                                key: Key(
                                                  'batch-manager-sheet-${batch.id}',
                                                ),
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                      horizontal: 8,
                                                      vertical: 4,
                                                    ),
                                                decoration: BoxDecoration(
                                                  color:
                                                      InvoxTheme.emeraldSurface,
                                                  borderRadius:
                                                      BorderRadius.circular(6),
                                                  border: Border.all(
                                                    color: InvoxTheme
                                                        .emeraldBorder,
                                                  ),
                                                ),
                                                child: Row(
                                                  mainAxisSize:
                                                      MainAxisSize.min,
                                                  children: [
                                                    const Icon(
                                                      Icons.table_chart_outlined,
                                                      size: 12,
                                                      color: InvoxTheme.emerald,
                                                    ),
                                                    const SizedBox(width: 4),
                                                    Flexible(
                                                      child: Text(
                                                        '${batch.sheetTarget!.spreadsheetTitle} / ${batch.sheetTarget!.sheetTabName}',
                                                        overflow: TextOverflow
                                                            .ellipsis,
                                                        style: const TextStyle(
                                                          fontSize: 11,
                                                          color: InvoxTheme
                                                              .inkPrimary,
                                                        ),
                                                      ),
                                                    ),
                                                  ],
                                                ),
                                              ),
                                            )
                                          : Text(
                                              '未連結試算表',
                                              key: Key(
                                                'batch-manager-sheet-${batch.id}',
                                              ),
                                              style: const TextStyle(
                                                fontSize: 11,
                                                color: InvoxTheme.inkMuted,
                                              ),
                                            ),
                                    ),
                                    if (!isActive) ...[
                                      const SizedBox(width: 8),
                                      OutlinedButton(
                                        key: Key(
                                          'batch-manager-open-${batch.id}',
                                        ),
                                        onPressed: _isBusy
                                            ? null
                                            : () async {
                                                await widget.onSwitchBatch(
                                                  batch.id,
                                                );
                                                if (context.mounted) {
                                                  Navigator.of(context).pop();
                                                }
                                              },
                                        style: OutlinedButton.styleFrom(
                                          foregroundColor:
                                              InvoxTheme.inkPrimary,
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
                                ],
                              ),
                            );
                          },
                        ),
                ),
                if (widget.controller.hasLanPeerConnected &&
                    widget.controller.peerBatches.any(
                      (p) => !allBatches.any((b) => b.id == p.id),
                    )) ...[
                  const Divider(height: 1, color: InvoxTheme.border),
                  Container(
                    width: double.infinity,
                    color: InvoxTheme.background,
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          '來自 ${widget.controller.lanPeerDeviceName.isEmpty ? '對方裝置' : widget.controller.lanPeerDeviceName} 的批次',
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: InvoxTheme.inkSecondary,
                          ),
                        ),
                        const SizedBox(height: 6),
                        ConstrainedBox(
                          constraints: const BoxConstraints(maxHeight: 130),
                          child: ListView.separated(
                            shrinkWrap: true,
                            itemCount: widget.controller.peerBatches
                                .where(
                                  (p) => !allBatches.any((b) => b.id == p.id),
                                )
                                .length,
                            separatorBuilder: (_, _) =>
                                const SizedBox(height: 6),
                            itemBuilder: (context, idx) {
                              final peerOnly = widget.controller.peerBatches
                                  .where(
                                    (p) => !allBatches.any((b) => b.id == p.id),
                                  )
                                  .toList();
                              final peer = peerOnly[idx];
                              return Container(
                                key: Key('desktop-peer-batch-${peer.id}'),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 8,
                                ),
                                decoration: BoxDecoration(
                                  color: InvoxTheme.surface,
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(
                                    color: InvoxTheme.emeraldBorder,
                                  ),
                                ),
                                child: Row(
                                  children: [
                                    const Icon(
                                      Icons.devices_outlined,
                                      size: 14,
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
                                        'desktop-open-peer-batch-${peer.id}',
                                      ),
                                      onPressed: _isBusy
                                          ? null
                                          : () async {
                                              await widget.controller
                                                  .openPeerBatch(peer.id);
                                              if (context.mounted) {
                                                widget.onShowStatus(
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
                // Footer Action Bar
                Container(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                  decoration: const BoxDecoration(
                    color: InvoxTheme.background,
                    border: Border(top: BorderSide(color: InvoxTheme.border)),
                    borderRadius: BorderRadius.vertical(
                      bottom: Radius.circular(16),
                    ),
                  ),
                  child: Row(
                    children: [
                      OutlinedButton.icon(
                        key: const Key('batch-manager-delete-btn'),
                        onPressed: !_isBusy && hasDeletable
                            ? () => _handleDeleteSelected(allBatches)
                            : null,
                        icon: const Icon(Icons.delete_outline, size: 15),
                        label: const Text(
                          '刪除',
                          style: TextStyle(fontSize: 12),
                        ),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFFDC2626),
                          side: BorderSide(
                            color: hasDeletable
                                ? const Color(0xFFFCA5A5)
                                : InvoxTheme.border,
                          ),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 8,
                          ),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                      ),
                      const Spacer(),
                      OutlinedButton.icon(
                        key: const Key('batch-manager-export-pdf-btn'),
                        onPressed: !_isBusy && selectedBatches.isNotEmpty
                            ? () => _handleExportPdf(selectedBatches)
                            : null,
                        icon: const Icon(
                          Icons.picture_as_pdf_outlined,
                          size: 15,
                        ),
                        label: const Text(
                          '匯出 PDF',
                          style: TextStyle(fontSize: 12),
                        ),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: InvoxTheme.inkPrimary,
                          side: const BorderSide(color: InvoxTheme.border),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 8,
                          ),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton.icon(
                        key: const Key('batch-manager-export-sheets-btn'),
                        onPressed: !_isBusy && selectedBatches.isNotEmpty
                            ? () => _handleExportGoogleSheet(selectedBatches)
                            : null,
                        icon: _isBusy
                            ? const SizedBox(
                                width: 13,
                                height: 13,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Colors.white,
                                ),
                              )
                            : const Icon(
                                Icons.table_chart_outlined,
                                size: 15,
                              ),
                        label: const Text(
                          '匯出至 Google Sheet',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        style: FilledButton.styleFrom(
                          backgroundColor: InvoxTheme.inkPrimary,
                          foregroundColor: InvoxTheme.surface,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 8,
                          ),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _SheetExportTitleDialog extends StatefulWidget {
  const _SheetExportTitleDialog({
    required this.initialTitle,
    required this.batchCount,
  });

  final String initialTitle;
  final int batchCount;

  @override
  State<_SheetExportTitleDialog> createState() =>
      _SheetExportTitleDialogState();
}

class _SheetExportTitleDialogState extends State<_SheetExportTitleDialog> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.initialTitle);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      key: const Key('batch-manager-sheets-name-dialog'),
      backgroundColor: InvoxTheme.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      title: const Text(
        '匯出至 Google Sheet',
        style: TextStyle(
          fontSize: 15,
          fontWeight: FontWeight.w700,
          color: InvoxTheme.inkPrimary,
        ),
      ),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            widget.batchCount == 1
                ? '將建立 1 份試算表（含 1 個分頁）。'
                : '將建立 1 份試算表，並為 ${widget.batchCount} 個批次各建立獨立分頁。',
            style: const TextStyle(
              fontSize: 12,
              color: InvoxTheme.inkSecondary,
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            key: const Key('batch-manager-sheets-title-input'),
            controller: _controller,
            autofocus: true,
            onSubmitted: (v) => Navigator.of(context).pop(v.trim()),
            decoration: InputDecoration(
              hintText: '輸入試算表檔案名稱…',
              isDense: true,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(8),
              ),
            ),
          ),
        ],
      ),
      actions: [
        OutlinedButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        FilledButton(
          key: const Key('batch-manager-sheets-confirm-btn'),
          onPressed: () => Navigator.of(context).pop(_controller.text.trim()),
          style: FilledButton.styleFrom(
            backgroundColor: InvoxTheme.inkPrimary,
            foregroundColor: InvoxTheme.surface,
          ),
          child: const Text('開始匯出'),
        ),
      ],
    );
  }
}
