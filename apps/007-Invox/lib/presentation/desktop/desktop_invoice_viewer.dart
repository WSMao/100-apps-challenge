import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/gestures.dart'
    show kPrimaryMouseButton, kSecondaryMouseButton;
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../domain/field_schema.dart';
import '../../domain/models.dart';
import '../../services/desktop_ocr_service.dart';
import '../theme/invox_theme.dart';

/// Center pane of the Desktop Workbench: displays the perspective-corrected
/// invoice photo with center-anchored zoom, drag pan, 90° rotation, fit reset,
/// source tag, and interactive Desktop OCR text selection + field assignment.
class DesktopInvoiceViewer extends StatefulWidget {
  const DesktopInvoiceViewer({
    super.key,
    required this.document,
    this.dateFormat = InvoiceDateFormat.isoDash,
    this.enabledFields = const [],
    this.onAssignField,
    this.onRotationChanged,
    this.ocrService,
    this.isAiFixing = false,
    this.onRequestAiFix,
  });

  final InvoiceDocument? document;
  final InvoiceDateFormat dateFormat;
  final List<FieldDefinition> enabledFields;
  final void Function(String fieldKey, String value)? onAssignField;
  final ValueChanged<int>? onRotationChanged;
  final DesktopOcrService? ocrService;
  final bool isAiFixing;
  final ValueChanged<AiFixMode>? onRequestAiFix;

  @override
  State<DesktopInvoiceViewer> createState() => _DesktopInvoiceViewerState();
}

class _OcrAnchor {
  const _OcrAnchor(this.blockIndex, this.charIndex);

  final int blockIndex;
  final int charIndex;

  int compareTo(_OcrAnchor other) {
    final blockCmp = blockIndex.compareTo(other.blockIndex);
    return blockCmp != 0 ? blockCmp : charIndex.compareTo(other.charIndex);
  }
}

class _DesktopInvoiceViewerState extends State<DesktopInvoiceViewer> {
  final TransformationController _transformController =
      TransformationController();
  final FocusNode _ocrKeyboardFocusNode = FocusNode(
    debugLabel: 'desktop-viewer-ocr-focus',
  );
  late final DesktopOcrService _ocrService;

  int _quarterTurns = 0;
  double _zoom = 1.0;
  Size _viewportSize = Size.zero;

  bool _ocrModeEnabled = false;
  bool _isRunningOcr = false;
  static const int _maxOcrCacheEntries = 24;
  final Map<String, List<OcrOverlayBox>> _ocrCache = {};

  void _putOcrCache(String key, List<OcrOverlayBox> blocks) {
    _ocrCache.remove(key);
    _ocrCache[key] = blocks;
    while (_ocrCache.length > _maxOcrCacheEntries) {
      _ocrCache.remove(_ocrCache.keys.first);
    }
  }

  // Right-mouse drag pan state (active in OCR mode so left-drag selects text)
  Offset? _rightDragStartGlobal;
  Offset? _rightDragLastGlobal;
  bool _rightDragged = false;
  bool _isRightPanning = false;

  // OCR selection state (normalized in sorted block reading order)
  _OcrAnchor? _selectionStart;
  _OcrAnchor? _selectionEnd;
  String? _statusToast;
  Timer? _toastTimer;

  @override
  void initState() {
    super.initState();
    _ocrService = widget.ocrService ?? const MethodChannelDesktopOcrService();
    _quarterTurns = widget.document?.rotationQuarterTurns ?? 0;
    _transformController.addListener(_syncZoomFromController);
  }

  @override
  void didUpdateWidget(covariant DesktopInvoiceViewer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.document?.id != widget.document?.id) {
      _quarterTurns = widget.document?.rotationQuarterTurns ?? 0;
      _zoom = 1.0;
      _transformController.value = Matrix4.identity();
      _clearSelection();
      if (_ocrModeEnabled && widget.document != null) {
        unawaited(_ensureOcrBlocksLoaded(widget.document!));
      }
    } else if (oldWidget.document?.rotationQuarterTurns !=
        widget.document?.rotationQuarterTurns) {
      _quarterTurns = widget.document?.rotationQuarterTurns ?? 0;
    }
  }

  @override
  void dispose() {
    _toastTimer?.cancel();
    _transformController.removeListener(_syncZoomFromController);
    _transformController.dispose();
    _ocrKeyboardFocusNode.dispose();
    super.dispose();
  }

  String _ocrCacheKey(String docId) => '$docId@$_quarterTurns';

  List<OcrOverlayBox> _resolvedOcrBlocks(InvoiceDocument? doc) {
    if (doc == null) return const [];
    final cached = _ocrCache[_ocrCacheKey(doc.id)];
    if (cached != null) return cached;
    final raw = doc.rawOcrBlocks.isNotEmpty
        ? doc.rawOcrBlocks
        : doc.ocrOverlays;
    if (raw.isEmpty) return const [];
    if (_quarterTurns == 0) return _sortReadingOrder(raw);
    return _sortReadingOrder([
      for (final b in raw) _rotateBoxClockwise(b, _quarterTurns),
    ]);
  }

  static OcrOverlayBox _rotateBoxClockwise(OcrOverlayBox b, int quarterTurns) {
    final turns = ((quarterTurns % 4) + 4) % 4;
    if (turns == 0) return b;
    double l = b.left;
    double t = b.top;
    double w = b.width;
    double h = b.height;
    for (var i = 0; i < turns; i++) {
      // 90° CW: (x, y) -> (1 - y, x)
      final nextL = (1.0 - (t + h)).clamp(0.0, 1.0);
      final nextT = l.clamp(0.0, 1.0);
      final nextW = h;
      final nextH = w;
      l = nextL;
      t = nextT;
      w = nextW;
      h = nextH;
    }
    return OcrOverlayBox(
      text: b.text,
      left: l,
      top: t,
      width: w,
      height: h,
      fieldKey: b.fieldKey,
      fieldLabel: b.fieldLabel,
    );
  }

  /// Sorts OCR blocks in strict reading order: top-to-bottom by visual line
  /// (blocks whose vertical centers overlap within 60% of the shorter line
  /// height share the same visual line) and strictly left-to-right within each line.
  static List<OcrOverlayBox> _sortReadingOrder(List<OcrOverlayBox> raw) {
    final list = raw
        .where((b) => b.text.trim().isNotEmpty && b.width > 0 && b.height > 0)
        .toList();
    list.sort((a, b) {
      final aCenterY = a.top + a.height / 2;
      final bCenterY = b.top + b.height / 2;
      final lineTolerance = math.min(a.height, b.height) * 0.6;
      if ((aCenterY - bCenterY).abs() > lineTolerance) {
        return aCenterY.compareTo(bCenterY);
      }
      return a.left.compareTo(b.left);
    });
    return list;
  }

  Future<void> _ensureOcrBlocksLoaded(InvoiceDocument doc) async {
    final cacheKey = _ocrCacheKey(doc.id);
    if (_ocrCache.containsKey(cacheKey)) return;
    if (_quarterTurns == 0 &&
        doc.rawOcrBlocks.isNotEmpty &&
        doc.rawOcrBlocks.any((b) => b.charEdges.isNotEmpty)) {
      _putOcrCache(cacheKey, _sortReadingOrder(doc.rawOcrBlocks));
      return;
    }
    if (!doc.hasLocalImage) return;
    setState(() => _isRunningOcr = true);
    try {
      final blocks = await _ocrService.recognize(
        imagePath: doc.imagePath,
        imageBytes: doc.imageBytes,
        quarterTurns: _quarterTurns,
      );
      if (!mounted) return;
      if (blocks.isNotEmpty) {
        _putOcrCache(cacheKey, _sortReadingOrder(blocks));
      }
    } finally {
      if (mounted) {
        setState(() => _isRunningOcr = false);
      }
    }
  }

  void _toggleOcrMode() {
    final doc = widget.document;
    if (doc == null) return;
    final next = !_ocrModeEnabled;
    setState(() {
      _ocrModeEnabled = next;
      if (!next) {
        _selectionStart = null;
        _selectionEnd = null;
      }
    });
    if (next) {
      unawaited(_ensureOcrBlocksLoaded(doc));
    }
  }

  void _clearSelection() {
    _selectionStart = null;
    _selectionEnd = null;
  }

  (_OcrAnchor, _OcrAnchor)? get _orderedSelection {
    final a = _selectionStart;
    final b = _selectionEnd;
    if (a == null || b == null) return null;
    if (a.compareTo(b) == 0) return null;
    return a.compareTo(b) <= 0 ? (a, b) : (b, a);
  }

  String _extractSelectedText(List<OcrOverlayBox> blocks) {
    final range = _orderedSelection;
    if (range == null || blocks.isEmpty) return '';
    final (start, end) = range;
    if (start.blockIndex < 0 ||
        end.blockIndex >= blocks.length ||
        start.blockIndex > end.blockIndex) {
      return '';
    }
    if (start.blockIndex == end.blockIndex) {
      final text = blocks[start.blockIndex].text;
      final s = start.charIndex.clamp(0, text.length);
      final e = end.charIndex.clamp(s, text.length);
      return text.substring(s, e);
    }
    final parts = <String>[];
    for (var i = start.blockIndex; i <= end.blockIndex; i++) {
      final text = blocks[i].text;
      final s = i == start.blockIndex ? start.charIndex.clamp(0, text.length) : 0;
      final e = i == end.blockIndex
          ? end.charIndex.clamp(s, text.length)
          : text.length;
      final piece = text.substring(s, e).trim();
      if (piece.isNotEmpty) parts.add(piece);
    }
    return parts.join(' ');
  }

  void _showToast(String message) {
    _toastTimer?.cancel();
    setState(() => _statusToast = message);
    _toastTimer = Timer(const Duration(milliseconds: 1400), () {
      if (mounted) {
        setState(() => _statusToast = null);
      }
    });
  }

  Future<void> _copySelectedText(List<OcrOverlayBox> blocks) async {
    final text = _extractSelectedText(blocks).trim();
    if (text.isEmpty) return;
    await Clipboard.setData(ClipboardData(text: text));
    if (mounted) {
      _showToast('已複製文字');
    }
  }

  Future<void> _showSelectionContextMenu(
    Offset globalPosition,
    List<OcrOverlayBox> blocks,
  ) async {
    final selectedText = _extractSelectedText(blocks).trim();
    if (selectedText.isEmpty) return;

    final overlay =
        Overlay.of(context).context.findRenderObject() as RenderBox?;
    if (overlay == null) return;

    final items = <PopupMenuEntry<String>>[
      const PopupMenuItem<String>(
        value: '__copy__',
        height: 34,
        child: Row(
          children: [
            Icon(Icons.copy_rounded, size: 15, color: InvoxTheme.inkPrimary),
            SizedBox(width: 8),
            Text(
              '複製文字',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
            ),
          ],
        ),
      ),
      if (widget.enabledFields.isNotEmpty && widget.onAssignField != null)
        const PopupMenuDivider(height: 8),
      if (widget.onAssignField != null)
        for (final field in widget.enabledFields)
          PopupMenuItem<String>(
            key: Key('desktop-ocr-assign-${field.key}'),
            value: field.key,
            height: 32,
            child: Row(
              children: [
                const Icon(
                  Icons.arrow_forward_rounded,
                  size: 14,
                  color: InvoxTheme.inkSecondary,
                ),
                const SizedBox(width: 8),
                Text(
                  '填入「${field.label}」',
                  style: const TextStyle(fontSize: 12),
                ),
              ],
            ),
          ),
    ];

    final chosen = await showMenu<String>(
      context: context,
      position: RelativeRect.fromRect(
        Rect.fromLTWH(globalPosition.dx, globalPosition.dy, 1, 1),
        Offset.zero & overlay.size,
      ),
      items: items,
    );
    if (chosen == null || !mounted) return;
    if (chosen == '__copy__') {
      await _copySelectedText(blocks);
      return;
    }
    widget.onAssignField?.call(chosen, selectedText);
    final label = widget.enabledFields
        .where((f) => f.key == chosen)
        .map((f) => f.label)
        .firstOrNull;
    _showToast(label != null ? '已填入「$label」' : '已填入欄位');
  }

  void _syncZoomFromController() {
    final nextZoom = _transformController.value.getMaxScaleOnAxis();
    if ((nextZoom - _zoom).abs() > 0.01 && mounted) {
      setState(() => _zoom = nextZoom);
    }
  }

  /// Zooms in/out anchored around the center of the image viewport.
  void _applyZoomDelta(double delta) {
    final current = _transformController.value;
    final currentScale = current.getMaxScaleOnAxis().clamp(0.5, 3.5);
    final target = (currentScale + delta).clamp(0.5, 3.5);
    if ((target - currentScale).abs() < 0.001) return;

    final cx = _viewportSize.width / 2;
    final cy = _viewportSize.height / 2;
    final tx = current.storage[12];
    final ty = current.storage[13];
    final scaleRatio = target / currentScale;
    final nextTx = cx - (cx - tx) * scaleRatio;
    final nextTy = cy - (cy - ty) * scaleRatio;

    final next = Matrix4.identity();
    next.storage[0] = target;
    next.storage[5] = target;
    next.storage[12] = nextTx;
    next.storage[13] = nextTy;
    _transformController.value = next;
    setState(() => _zoom = target);
  }

  void _panByDelta(Offset delta) {
    final current = _transformController.value.clone();
    current.storage[12] += delta.dx;
    current.storage[13] += delta.dy;
    _transformController.value = current;
  }

  void _rotateBy(int quarterDelta) {
    final nextTurns = ((_quarterTurns + quarterDelta) % 4 + 4) % 4;
    setState(() {
      _quarterTurns = nextTurns;
      _clearSelection();
    });
    widget.onRotationChanged?.call(nextTurns);
    if (_ocrModeEnabled && widget.document != null) {
      unawaited(_ensureOcrBlocksLoaded(widget.document!));
    }
  }

  void _resetView() {
    _transformController.value = Matrix4.identity();
    setState(() {
      _quarterTurns = 0;
      _zoom = 1.0;
      _clearSelection();
    });
    widget.onRotationChanged?.call(0);
    if (_ocrModeEnabled && widget.document != null) {
      unawaited(_ensureOcrBlocksLoaded(widget.document!));
    }
  }

  @override
  Widget build(BuildContext context) {
    final doc = widget.document;
    final blocks = _resolvedOcrBlocks(doc);

    return Focus(
      focusNode: _ocrKeyboardFocusNode,
      onKeyEvent: (_, event) {
        if (!_ocrModeEnabled || event is! KeyDownEvent) {
          return KeyEventResult.ignored;
        }
        final isMetaOrCtrl =
            HardwareKeyboard.instance.isMetaPressed ||
            HardwareKeyboard.instance.isControlPressed;
        if (isMetaOrCtrl &&
            event.logicalKey == LogicalKeyboardKey.keyC &&
            _orderedSelection != null) {
          unawaited(_copySelectedText(blocks));
          return KeyEventResult.handled;
        }
        if (event.logicalKey == LogicalKeyboardKey.escape &&
            _orderedSelection != null) {
          setState(_clearSelection);
          return KeyEventResult.handled;
        }
        return KeyEventResult.ignored;
      },
      child: Container(
        decoration: const BoxDecoration(
          color: Color(0xFFF1F5F9),
          border: Border(right: BorderSide(color: InvoxTheme.border)),
        ),
        child: Column(
          children: [
            // Viewer Toolbar
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: const BoxDecoration(
                color: InvoxTheme.surface,
                border: Border(bottom: BorderSide(color: InvoxTheme.border)),
              ),
              child: Row(
                children: [
                  if (doc != null) _SourceBadge(source: doc.recognitionSource),
                  if (doc != null) const SizedBox(width: 8),
                  // Bright-highlighted OCR recognition toggle button (placed right of source badge)
                  Tooltip(
                    message: _ocrModeEnabled
                        ? '關閉 OCR 辨識（左鍵框選文字、右鍵拖曳移動照片）'
                        : '開啟 OCR 辨識以選取照片文字',
                    child: InkWell(
                      key: const Key('desktop-ocr-toggle-btn'),
                      onTap: doc == null ? null : _toggleOcrMode,
                      borderRadius: BorderRadius.circular(6),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 140),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 5,
                        ),
                        decoration: BoxDecoration(
                          color: _ocrModeEnabled
                              ? const Color(0xFF0EA5E9)
                              : InvoxTheme.surface,
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(
                            color: _ocrModeEnabled
                                ? const Color(0xFF0284C7)
                                : InvoxTheme.border,
                          ),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (_isRunningOcr)
                              SizedBox(
                                width: 12,
                                height: 12,
                                child: CircularProgressIndicator(
                                  strokeWidth: 1.8,
                                  color: _ocrModeEnabled
                                      ? Colors.white
                                      : InvoxTheme.inkSecondary,
                                ),
                              )
                            else
                              Icon(
                                Icons.document_scanner_outlined,
                                size: 13,
                                color: _ocrModeEnabled
                                    ? Colors.white
                                    : (doc == null
                                          ? InvoxTheme.inkMuted
                                          : InvoxTheme.inkSecondary),
                              ),
                            const SizedBox(width: 4),
                            Text(
                              'OCR',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: _ocrModeEnabled
                                    ? FontWeight.w700
                                    : FontWeight.w600,
                                color: _ocrModeEnabled
                                    ? Colors.white
                                    : (doc == null
                                          ? InvoxTheme.inkMuted
                                          : InvoxTheme.inkSecondary),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  PopupMenuButton<AiFixMode>(
                    key: const Key('desktop-ai-fix-btn'),
                    enabled:
                        doc != null &&
                        !widget.isAiFixing &&
                        widget.onRequestAiFix != null,
                    tooltip: '選擇 AI 辨識方式',
                    offset: const Offset(0, 32),
                    elevation: 8,
                    color: InvoxTheme.surface,
                    surfaceTintColor: Colors.transparent,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                      side: const BorderSide(color: InvoxTheme.border),
                    ),
                    onSelected: (mode) => widget.onRequestAiFix?.call(mode),
                    itemBuilder: (_) => [
                      for (final mode in AiFixMode.values)
                        PopupMenuItem<AiFixMode>(
                          key: Key('desktop-ai-fix-mode-${mode.name}'),
                          value: mode,
                          height: 36,
                          child: Tooltip(
                            message: mode.hoverHint,
                            waitDuration: const Duration(milliseconds: 180),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  switch (mode) {
                                    AiFixMode.ocrText =>
                                      Icons.text_snippet_outlined,
                                    AiFixMode.fullImage => Icons.image_outlined,
                                    AiFixMode.autoTextThenImage =>
                                      Icons.auto_awesome_outlined,
                                  },
                                  size: 15,
                                  color: InvoxTheme.inkSecondary,
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  mode.label,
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
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 140),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 5,
                      ),
                      decoration: BoxDecoration(
                        color: widget.isAiFixing
                            ? const Color(0xFF4F46E5)
                            : InvoxTheme.surface,
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(
                          color: widget.isAiFixing
                              ? const Color(0xFF4338CA)
                              : InvoxTheme.border,
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (widget.isAiFixing)
                            const SizedBox(
                              width: 12,
                              height: 12,
                              child: CircularProgressIndicator(
                                strokeWidth: 1.8,
                                color: Colors.white,
                              ),
                            )
                          else
                            Icon(
                              Icons.auto_awesome_rounded,
                              size: 13,
                              color: doc == null
                                  ? InvoxTheme.inkMuted
                                  : InvoxTheme.inkSecondary,
                            ),
                          const SizedBox(width: 4),
                          Text(
                            widget.isAiFixing ? 'AI 辨識中…' : 'AI 辨識',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: widget.isAiFixing
                                  ? FontWeight.w700
                                  : FontWeight.w600,
                              color: widget.isAiFixing
                                  ? Colors.white
                                  : (doc == null
                                        ? InvoxTheme.inkMuted
                                        : InvoxTheme.inkSecondary),
                            ),
                          ),
                          if (!widget.isAiFixing) ...[
                            const SizedBox(width: 2),
                            Icon(
                              Icons.keyboard_arrow_down_rounded,
                              size: 13,
                              color: doc == null
                                  ? InvoxTheme.inkMuted
                                  : InvoxTheme.inkMuted,
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                  const Spacer(),
                  _ToolbarIconButton(
                    buttonKey: const Key('desktop-zoom-out-btn'),
                    tooltip: '縮小',
                    icon: Icons.remove,
                    onPressed: doc == null ? null : () => _applyZoomDelta(-0.2),
                  ),
                  const SizedBox(width: 4),
                  _ToolbarIconButton(
                    buttonKey: const Key('desktop-zoom-in-btn'),
                    tooltip: '放大',
                    icon: Icons.add,
                    onPressed: doc == null ? null : () => _applyZoomDelta(0.2),
                  ),
                  const SizedBox(width: 4),
                  _ToolbarIconButton(
                    buttonKey: const Key('desktop-rotate-left-btn'),
                    tooltip: '逆時針旋轉 90°',
                    icon: Icons.rotate_left,
                    onPressed: doc == null ? null : () => _rotateBy(-1),
                  ),
                  const SizedBox(width: 4),
                  _ToolbarIconButton(
                    buttonKey: const Key('desktop-rotate-right-btn'),
                    tooltip: '順時針旋轉 90°',
                    icon: Icons.rotate_right,
                    onPressed: doc == null ? null : () => _rotateBy(1),
                  ),
                  const SizedBox(width: 4),
                  OutlinedButton(
                    key: const Key('desktop-reset-view-btn'),
                    onPressed: doc == null ? null : _resetView,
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
                    child: const Text('復原', style: TextStyle(fontSize: 11)),
                  ),
                ],
              ),
            ),
            // Image Stage
            Expanded(
              child: doc == null
                  ? const Center(
                      child: Text(
                        '目前無選取發票',
                        style: TextStyle(
                          fontSize: 12,
                          color: InvoxTheme.inkMuted,
                        ),
                      ),
                    )
                  : LayoutBuilder(
                      builder: (context, constraints) {
                        _viewportSize = constraints.biggest;
                        return Stack(
                          fit: StackFit.expand,
                          children: [
                            Listener(
                              behavior: HitTestBehavior.translucent,
                              onPointerDown: (event) {
                                if (!_ocrModeEnabled) return;
                                if (event.buttons == kSecondaryMouseButton) {
                                  _rightDragStartGlobal = event.position;
                                  _rightDragLastGlobal = event.position;
                                  _rightDragged = false;
                                }
                              },
                              onPointerMove: (event) {
                                if (!_ocrModeEnabled) return;
                                if (_rightDragLastGlobal != null &&
                                    (event.buttons & kSecondaryMouseButton) !=
                                        0) {
                                  final delta =
                                      event.position - _rightDragLastGlobal!;
                                  if (!_rightDragged &&
                                      (event.position - _rightDragStartGlobal!)
                                              .distance >
                                          4) {
                                    _rightDragged = true;
                                    setState(() => _isRightPanning = true);
                                  }
                                  if (_rightDragged) {
                                    _panByDelta(delta);
                                  }
                                  _rightDragLastGlobal = event.position;
                                }
                              },
                              onPointerUp: (event) {
                                if (_rightDragStartGlobal != null) {
                                  final wasDragged = _rightDragged;
                                  final upPos = event.position;
                                  _rightDragStartGlobal = null;
                                  _rightDragLastGlobal = null;
                                  _rightDragged = false;
                                  if (_isRightPanning) {
                                    setState(() => _isRightPanning = false);
                                  }
                                  if (!wasDragged &&
                                      _ocrModeEnabled &&
                                      _orderedSelection != null) {
                                    unawaited(
                                      _showSelectionContextMenu(upPos, blocks),
                                    );
                                  }
                                }
                              },
                              onPointerCancel: (_) {
                                _rightDragStartGlobal = null;
                                _rightDragLastGlobal = null;
                                _rightDragged = false;
                                if (_isRightPanning) {
                                  setState(() => _isRightPanning = false);
                                }
                              },
                              child: MouseRegion(
                                cursor: _isRightPanning
                                    ? SystemMouseCursors.grabbing
                                    : (_ocrModeEnabled
                                          ? SystemMouseCursors.text
                                          : SystemMouseCursors.grab),
                                child: InteractiveViewer(
                                  key: const Key(
                                    'desktop-invoice-interactive-viewer',
                                  ),
                                  transformationController:
                                      _transformController,
                                  panEnabled: !_ocrModeEnabled,
                                  scaleEnabled: true,
                                  minScale: 0.5,
                                  maxScale: 3.5,
                                  boundaryMargin: const EdgeInsets.all(80),
                                  child: Center(
                                    child: Padding(
                                      padding: const EdgeInsets.all(20),
                                      child: _buildInvoiceVisualWithOcr(
                                        doc,
                                        blocks,
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                            if (_statusToast != null)
                              Positioned(
                                bottom: 14,
                                left: 0,
                                right: 0,
                                child: Center(
                                  child: IgnorePointer(
                                    child: Container(
                                      key: const Key('desktop-ocr-toast'),
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 12,
                                        vertical: 6,
                                      ),
                                      decoration: BoxDecoration(
                                        color: const Color(0xE60F172A),
                                        borderRadius: BorderRadius.circular(
                                          999,
                                        ),
                                      ),
                                      child: Text(
                                        _statusToast!,
                                        style: const TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w600,
                                          color: Colors.white,
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                          ],
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildInvoiceVisualWithOcr(
    InvoiceDocument doc,
    List<OcrOverlayBox> blocks,
  ) {
    final rotatedVisual = RotatedBox(
      key: const Key('desktop-invoice-rotated-box'),
      quarterTurns: _quarterTurns,
      child: _buildInvoiceVisual(doc),
    );
    if (!_ocrModeEnabled) return rotatedVisual;

    return Stack(
      children: [
        rotatedVisual,
        Positioned.fill(
          child: _DesktopOcrSelectionOverlay(
            blocks: blocks,
            selectionStart: _selectionStart,
            selectionEnd: _selectionEnd,
            onSelectionChanged: (start, end) {
              _ocrKeyboardFocusNode.requestFocus();
              setState(() {
                _selectionStart = start;
                _selectionEnd = end;
              });
            },
          ),
        ),
      ],
    );
  }

  Widget _buildInvoiceVisual(InvoiceDocument doc) {
    // Prefer on-disk Image.file with a bounded decode width (1600px) so
    // 12MP–48MP receipt photos decode to ~6–8 MB RGBA instead of 50–100 MB,
    // while remaining crisp even at 2.5x zoom.
    if (doc.imagePath != null && doc.imagePath!.isNotEmpty) {
      return ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: Image.file(
          File(doc.imagePath!),
          fit: BoxFit.contain,
          cacheWidth: 1600,
          gaplessPlayback: true,
          errorBuilder: (_, _, _) => _InvoicePaperFallback(
            document: doc,
            dateFormat: widget.dateFormat,
          ),
        ),
      );
    }
    if (doc.imageBytes != null && doc.imageBytes!.isNotEmpty) {
      return ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: Image.memory(
          doc.imageBytes!,
          fit: BoxFit.contain,
          cacheWidth: 1600,
          gaplessPlayback: true,
          errorBuilder: (_, _, _) => _InvoicePaperFallback(
            document: doc,
            dateFormat: widget.dateFormat,
          ),
        ),
      );
    }
    return _InvoicePaperFallback(
      document: doc,
      dateFormat: widget.dateFormat,
    );
  }
}

class _DesktopOcrSelectionOverlay extends StatefulWidget {
  const _DesktopOcrSelectionOverlay({
    required this.blocks,
    required this.selectionStart,
    required this.selectionEnd,
    required this.onSelectionChanged,
  });

  final List<OcrOverlayBox> blocks;
  final _OcrAnchor? selectionStart;
  final _OcrAnchor? selectionEnd;
  final void Function(_OcrAnchor? start, _OcrAnchor? end) onSelectionChanged;

  @override
  State<_DesktopOcrSelectionOverlay> createState() =>
      _DesktopOcrSelectionOverlayState();
}

class _DesktopOcrSelectionOverlayState
    extends State<_DesktopOcrSelectionOverlay> {
  _OcrAnchor? _dragAnchor;
  Offset? _dragDownPos;
  bool _draggingPrimary = false;
  int? _hoveredBlockIndex;
  int _lastTapMs = 0;
  Offset? _lastTapPos;

  Rect _blockRect(OcrOverlayBox b, Size size) {
    return Rect.fromLTWH(
      b.left * size.width,
      b.top * size.height,
      b.width * size.width,
      b.height * size.height,
    );
  }

  /// Exact X pixel position of character boundary [charIdx] (0..text.length),
  /// using Apple Vision's per-character [OcrOverlayBox.charEdges] when present.
  double _charBoundaryX(OcrOverlayBox b, int charIdx, Size size) {
    final len = b.text.length;
    final clamped = charIdx.clamp(0, len);
    if (b.charEdges.length == len + 1) {
      return b.charEdges[clamped] * size.width;
    }
    final full = _blockRect(b, size);
    if (len == 0) return full.left;
    return full.left + full.width * (clamped / len);
  }

  Rect _subRect(OcrOverlayBox b, int startChar, int endChar, Size size) {
    final full = _blockRect(b, size);
    final left = _charBoundaryX(b, startChar, size);
    final right = _charBoundaryX(b, endChar, size);
    return Rect.fromLTRB(
      math.min(left, right),
      full.top,
      math.max(left, right),
      full.bottom,
    );
  }

  int? _hitTestBlock(Offset localPos, Size size, {double pad = 5.0}) {
    for (var i = 0; i < widget.blocks.length; i++) {
      final rect = _blockRect(widget.blocks[i], size).inflate(pad);
      if (rect.contains(localPos)) return i;
    }
    return null;
  }

  int _nearestCharIndex(OcrOverlayBox b, double localX, Size size) {
    final len = b.text.length;
    if (len == 0) return 0;
    if (b.charEdges.length == len + 1) {
      var bestIdx = 0;
      var bestDist = double.infinity;
      for (var c = 0; c <= len; c++) {
        final dist = (localX - b.charEdges[c] * size.width).abs();
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = c;
        }
      }
      return bestIdx;
    }
    final rect = _blockRect(b, size);
    if (rect.width <= 0) return 0;
    final ratio = ((localX - rect.left) / rect.width).clamp(0.0, 1.0);
    return (ratio * len).round().clamp(0, len);
  }

  _OcrAnchor? _nearestAnchor(Offset localPos, Size size) {
    if (widget.blocks.isEmpty) return null;
    // Prefer a block whose vertical band contains localPos.dy for smooth line sweeping
    int? bestIdx;
    double bestScore = double.infinity;
    for (var i = 0; i < widget.blocks.length; i++) {
      final rect = _blockRect(widget.blocks[i], size);
      final clampedX = localPos.dx.clamp(rect.left, rect.right);
      final clampedY = localPos.dy.clamp(rect.top, rect.bottom);
      final dx = localPos.dx - clampedX;
      final dy = localPos.dy - clampedY;
      // Weight vertical distance slightly higher so sweeping across a line stays on that line
      final score = dx * dx + (dy * dy) * 2.5;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx == null) return null;
    final b = widget.blocks[bestIdx];
    final charIdx = _nearestCharIndex(b, localPos.dx, size);
    return _OcrAnchor(bestIdx, charIdx);
  }

  (_OcrAnchor, _OcrAnchor)? get _ordered {
    final a = widget.selectionStart;
    final b = widget.selectionEnd;
    if (a == null || b == null || a.compareTo(b) == 0) return null;
    return a.compareTo(b) <= 0 ? (a, b) : (b, a);
  }

  List<Rect> _selectionRects(Size size) {
    final range = _ordered;
    if (range == null || widget.blocks.isEmpty) return const [];
    final (start, end) = range;
    if (start.blockIndex < 0 || end.blockIndex >= widget.blocks.length) {
      return const [];
    }
    final rects = <Rect>[];
    for (var i = start.blockIndex; i <= end.blockIndex; i++) {
      final b = widget.blocks[i];
      final s = i == start.blockIndex ? start.charIndex : 0;
      final e = i == end.blockIndex ? end.charIndex : b.text.length;
      if (e > s) {
        rects.add(_subRect(b, s, e, size));
      }
    }
    return rects;
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final size = constraints.biggest;
        final selectedRects = _selectionRects(size);
        final startRect = selectedRects.isNotEmpty ? selectedRects.first : null;
        final endRect = selectedRects.isNotEmpty ? selectedRects.last : null;

        return Stack(
          clipBehavior: Clip.none,
          children: [
            // Background listener for Live-Text-style fluid cross-line sweep & double-click select
            Positioned.fill(
              child: MouseRegion(
                onHover: (event) {
                  final hit = _hitTestBlock(event.localPosition, size);
                  if (hit != _hoveredBlockIndex) {
                    setState(() => _hoveredBlockIndex = hit);
                  }
                },
                onExit: (_) {
                  if (_hoveredBlockIndex != null) {
                    setState(() => _hoveredBlockIndex = null);
                  }
                },
                child: Listener(
                  behavior: HitTestBehavior.opaque,
                  onPointerDown: (event) {
                    if (event.buttons != kPrimaryMouseButton) return;
                    final nowMs = DateTime.now().millisecondsSinceEpoch;
                    final localPos = event.localPosition;
                    final isDoubleClick =
                        _lastTapPos != null &&
                        (nowMs - _lastTapMs) <= 360 &&
                        (localPos - _lastTapPos!).distance <= 14;
                    _lastTapMs = nowMs;
                    _lastTapPos = localPos;

                    if (isDoubleClick) {
                      _draggingPrimary = false;
                      _dragAnchor = null;
                      _dragDownPos = null;
                      final hitIdx = _hitTestBlock(localPos, size, pad: 6);
                      if (hitIdx != null) {
                        widget.onSelectionChanged(
                          _OcrAnchor(hitIdx, 0),
                          _OcrAnchor(hitIdx, widget.blocks[hitIdx].text.length),
                        );
                      }
                      return;
                    }

                    final anchor = _nearestAnchor(localPos, size);
                    _draggingPrimary = anchor != null;
                    _dragAnchor = anchor;
                    _dragDownPos = localPos;
                  },
                  onPointerMove: (event) {
                    if (!_draggingPrimary ||
                        _dragAnchor == null ||
                        _dragDownPos == null) {
                      return;
                    }
                    if ((event.buttons & kPrimaryMouseButton) == 0) return;
                    if ((event.localPosition - _dragDownPos!).distance < 3) {
                      return;
                    }
                    final focus = _nearestAnchor(event.localPosition, size);
                    if (focus != null) {
                      widget.onSelectionChanged(_dragAnchor, focus);
                    }
                  },
                  onPointerUp: (event) {
                    if (!_draggingPrimary || _dragDownPos == null) return;
                    final downPos = _dragDownPos!;
                    _draggingPrimary = false;
                    _dragAnchor = null;
                    _dragDownPos = null;
                    if ((event.localPosition - downPos).distance < 4) {
                      // Single click clears selection
                      widget.onSelectionChanged(null, null);
                    }
                  },
                  onPointerCancel: (_) {
                    _draggingPrimary = false;
                    _dragAnchor = null;
                    _dragDownPos = null;
                  },
                  child: CustomPaint(
                    key: const Key('desktop-ocr-overlay-canvas'),
                    painter: _OcrOverlayPainter(
                      blocks: widget.blocks,
                      hoveredBlockIndex: _hoveredBlockIndex,
                      selectedRects: selectedRects,
                    ),
                  ),
                ),
              ),
            ),
            // Adaptive-height Start handle (前端點: height matches start text line)
            if (startRect != null && _ordered != null) ...[
              () {
                final dotSize = (startRect.height * 0.36).clamp(7.0, 12.0);
                final handleHeight = startRect.height + dotSize;
                return Positioned(
                  left: (startRect.left - 8).clamp(
                    0.0,
                    math.max(0.0, size.width - 16),
                  ),
                  top: (startRect.top - dotSize).clamp(
                    0.0,
                    math.max(0.0, size.height - handleHeight),
                  ),
                  child: _OcrDragHandle(
                    key: const Key('desktop-ocr-start-handle'),
                    lineHeight: startRect.height,
                    dotSize: dotSize,
                    isStart: true,
                    onDragGlobal: (globalPos) {
                      final box = context.findRenderObject() as RenderBox?;
                      if (box == null) return;
                      final local = box.globalToLocal(globalPos);
                      final nextStart = _nearestAnchor(local, size);
                      if (nextStart != null && _ordered != null) {
                        widget.onSelectionChanged(nextStart, _ordered!.$2);
                      }
                    },
                  ),
                );
              }(),
            ],
            // Adaptive-height End handle (後端點: height matches end text line)
            if (endRect != null && _ordered != null) ...[
              () {
                final dotSize = (endRect.height * 0.36).clamp(7.0, 12.0);
                final handleHeight = endRect.height + dotSize;
                return Positioned(
                  left: (endRect.right - 8).clamp(
                    0.0,
                    math.max(0.0, size.width - 16),
                  ),
                  top: endRect.top.clamp(
                    0.0,
                    math.max(0.0, size.height - handleHeight),
                  ),
                  child: _OcrDragHandle(
                    key: const Key('desktop-ocr-end-handle'),
                    lineHeight: endRect.height,
                    dotSize: dotSize,
                    isStart: false,
                    onDragGlobal: (globalPos) {
                      final box = context.findRenderObject() as RenderBox?;
                      if (box == null) return;
                      final local = box.globalToLocal(globalPos);
                      final nextEnd = _nearestAnchor(local, size);
                      if (nextEnd != null && _ordered != null) {
                        widget.onSelectionChanged(_ordered!.$1, nextEnd);
                      }
                    },
                  ),
                );
              }(),
            ],
          ],
        );
      },
    );
  }
}

/// Apple Photos / Live Text style vertical cursor bar + lollipop drag handle
/// whose height dynamically adapts to the selected text line's height.
class _OcrDragHandle extends StatelessWidget {
  const _OcrDragHandle({
    super.key,
    required this.lineHeight,
    required this.dotSize,
    required this.isStart,
    required this.onDragGlobal,
  });

  final double lineHeight;
  final double dotSize;
  final bool isStart;
  final ValueChanged<Offset> onDragGlobal;

  @override
  Widget build(BuildContext context) {
    final barHeight = math.max(8.0, lineHeight);
    final dot = Container(
      width: dotSize,
      height: dotSize,
      decoration: BoxDecoration(
        color: const Color(0xFF0284C7),
        shape: BoxShape.circle,
        border: Border.all(color: Colors.white, width: 1.5),
        boxShadow: const [
          BoxShadow(
            color: Color(0x330F172A),
            blurRadius: 3,
            offset: Offset(0, 1),
          ),
        ],
      ),
    );
    final bar = Container(
      width: 2.2,
      height: barHeight,
      color: const Color(0xFF0284C7),
    );

    return MouseRegion(
      cursor: SystemMouseCursors.resizeLeftRight,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onPanUpdate: (details) => onDragGlobal(details.globalPosition),
        child: SizedBox(
          width: 16,
          height: barHeight + dotSize,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: isStart ? [dot, bar] : [bar, dot],
          ),
        ),
      ),
    );
  }
}

class _OcrOverlayPainter extends CustomPainter {
  const _OcrOverlayPainter({
    required this.blocks,
    required this.hoveredBlockIndex,
    required this.selectedRects,
  });

  final List<OcrOverlayBox> blocks;
  final int? hoveredBlockIndex;
  final List<Rect> selectedRects;

  @override
  void paint(Canvas canvas, Size size) {
    // Subtle Live-Text pill outlines for detected blocks (brighter on hover)
    for (var i = 0; i < blocks.length; i++) {
      final b = blocks[i];
      final hovered = i == hoveredBlockIndex;
      final r = RRect.fromRectAndRadius(
        Rect.fromLTWH(
          b.left * size.width,
          b.top * size.height,
          b.width * size.width,
          b.height * size.height,
        ),
        const Radius.circular(3),
      );
      canvas.drawRRect(
        r,
        Paint()
          ..color = hovered ? const Color(0x260EA5E9) : const Color(0x100EA5E9)
          ..style = PaintingStyle.fill,
      );
      canvas.drawRRect(
        r,
        Paint()
          ..color = hovered ? const Color(0x990284C7) : const Color(0x440284C7)
          ..style = PaintingStyle.stroke
          ..strokeWidth = hovered ? 1.1 : 0.7,
      );
    }

    // Native-height per-line blue selection highlight (adapts to each block's font size)
    if (selectedRects.isNotEmpty) {
      final selFill = Paint()
        ..color = const Color(0x4D0EA5E9)
        ..style = PaintingStyle.fill;
      for (final r in selectedRects) {
        canvas.drawRRect(
          RRect.fromRectAndRadius(r, const Radius.circular(2.5)),
          selFill,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _OcrOverlayPainter oldDelegate) {
    return oldDelegate.blocks != blocks ||
        oldDelegate.hoveredBlockIndex != hoveredBlockIndex ||
        oldDelegate.selectedRects != selectedRects;
  }
}

class _SourceBadge extends StatelessWidget {
  const _SourceBadge({required this.source});

  final String source;

  @override
  Widget build(BuildContext context) {
    final normalized = source.trim().toLowerCase();
    final (String label, Color bg, Color fg, Color border) = switch (normalized) {
      'qr' => (
        'QR Code',
        InvoxTheme.emeraldSurface,
        InvoxTheme.emerald,
        InvoxTheme.emeraldBorder,
      ),
      'ocr' => (
        'OCR',
        const Color(0xFFEFF6FF),
        const Color(0xFF1D4ED8),
        const Color(0xFFBFDBFE),
      ),
      'manual' => (
        '手動',
        const Color(0xFFF1F5F9),
        InvoxTheme.inkSecondary,
        InvoxTheme.border,
      ),
      'ai' => (
        'AI 辨識',
        const Color(0xFFF5F3FF),
        const Color(0xFF6D28D9),
        const Color(0xFFDDD6FE),
      ),
      _ => (
        '需補填',
        const Color(0xFFFFF7ED),
        const Color(0xFFC2410C),
        const Color(0xFFFDBA74),
      ),
    };

    return Container(
      key: const Key('desktop-source-badge'),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: border),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: fg,
        ),
      ),
    );
  }
}

class _ToolbarIconButton extends StatelessWidget {
  const _ToolbarIconButton({
    required this.buttonKey,
    required this.tooltip,
    required this.icon,
    required this.onPressed,
  });

  final Key buttonKey;
  final String tooltip;
  final IconData icon;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: OutlinedButton(
        key: buttonKey,
        onPressed: onPressed,
        style: OutlinedButton.styleFrom(
          foregroundColor: InvoxTheme.inkSecondary,
          side: const BorderSide(color: InvoxTheme.border),
          padding: const EdgeInsets.all(5),
          minimumSize: const Size(28, 26),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
        ),
        child: Icon(icon, size: 14),
      ),
    );
  }
}

class _InvoicePaperFallback extends StatelessWidget {
  const _InvoicePaperFallback({
    required this.document,
    required this.dateFormat,
  });

  final InvoiceDocument document;
  final InvoiceDateFormat dateFormat;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 280,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: InvoxTheme.surface,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: InvoxTheme.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x140F172A),
            blurRadius: 12,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            document.sellerName.isNotEmpty ? document.sellerName : '電子發票證明聯',
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: InvoxTheme.inkPrimary,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            document.invoiceNo.isNotEmpty ? document.invoiceNo : '未辨識號碼',
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w700,
              fontFamily: 'monospace',
              color: InvoxTheme.inkPrimary,
            ),
          ),
          const SizedBox(height: 12),
          const Divider(height: 1, color: InvoxTheme.border),
          const SizedBox(height: 12),
          _PaperRow(
            label: '日期',
            value: dateFormat.formatString(document.date),
          ),
          _PaperRow(label: '賣方統編', value: document.sellerTaxId),
          if (document.subtotal.isNotEmpty)
            _PaperRow(label: '未稅金額', value: 'NT\$ ${document.subtotal}'),
          if (document.tax.isNotEmpty)
            _PaperRow(label: '稅額', value: 'NT\$ ${document.tax}'),
          const SizedBox(height: 6),
          _PaperRow(
            label: '總計',
            value: document.total.isNotEmpty ? 'NT\$ ${document.total}' : '—',
            emphasized: true,
          ),
          const SizedBox(height: 16),
          const Text(
            '尚無本機影像預覽',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 11, color: InvoxTheme.inkMuted),
          ),
        ],
      ),
    );
  }
}

class _PaperRow extends StatelessWidget {
  const _PaperRow({
    required this.label,
    required this.value,
    this.emphasized = false,
  });

  final String label;
  final String value;
  final bool emphasized;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            label,
            style: const TextStyle(fontSize: 11, color: InvoxTheme.inkMuted),
          ),
          Text(
            value.isNotEmpty ? value : '—',
            style: TextStyle(
              fontSize: emphasized ? 14 : 12,
              fontWeight: emphasized ? FontWeight.w700 : FontWeight.w500,
              color: InvoxTheme.inkPrimary,
            ),
          ),
        ],
      ),
    );
  }
}
