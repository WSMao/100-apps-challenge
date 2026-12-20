import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform;
import 'package:flutter/rendering.dart' show SelectedContent;
import 'package:flutter/services.dart'
    show MethodCall, MethodChannel, StandardMessageCodec;
import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../../domain/field_schema.dart';
import '../../domain/models.dart';
import '../widgets/invoice_edit_sheet.dart';

enum _ReviewLayer { overlay, image }

/// Fullscreen invoice verification & correction screen strictly aligned to
/// `apps/007-Invox/docs/design/invox-mobile-v3-wireframe.html`.
class InvoiceReviewScreen extends StatefulWidget {
  const InvoiceReviewScreen({
    super.key,
    required this.controller,
    required this.initialIndex,
    this.defaultPickerDate,
  });

  final InvoxAppController controller;
  final int initialIndex;
  final DateTime? defaultPickerDate;

  @override
  State<InvoiceReviewScreen> createState() => _InvoiceReviewScreenState();
}

class _InvoiceReviewScreenState extends State<InvoiceReviewScreen> {
  static const Color _backdropColor = Color(0xFF0F172A);
  static const Color _stageColor = Color(0xFF1E293B);
  static const Color _emeraldSolid = Color(0xFF059669);
  static const Color _emeraldBright = Color(0xFF10B981);
  static const Color _violetSolid = Color(0xFF7C3AED);

  late int _currentIndex;
  bool _overlayVisible = true;
  Offset _overlayOffset = Offset.zero;
  _ReviewLayer _topLayer = _ReviewLayer.overlay;

  // Image transform state (pan, pinch zoom, 90° / gesture rotation)
  double _imgScale = 1.0;
  Offset _imgPan = Offset.zero;
  double _imgRotationRad = 0.0;

  // Gesture baseline snapshots
  double _scaleStart = 1.0;
  double _rotationStart = 0.0;
  Offset _panStart = Offset.zero;
  Offset _focalStart = Offset.zero;

  // Interactive OCR Live-Text selection mode
  bool _ocrSelectMode = false;
  String _selectedOcrText = '';
  int _selectionAreaEpoch = 0;
  MethodChannel? _liveTextChannel;
  bool _assignDialogOpen = false;

  // 2-level Fix menu state (Fan: AI + Manual; Vertical stack above AI: Image + OCR Text)
  bool _fanMenuOpen = false;
  bool _aiSubMenuOpen = false;
  String? _hoveredMenuAction;
  bool _holdingFixButton = false;
  bool _draggedDuringFixHold = false;
  bool _fanWasOpenOnDown = false;
  Offset _fixPressOrigin = Offset.zero;

  final GlobalKey _aiOptionKey = GlobalKey();
  final GlobalKey _manualOptionKey = GlobalKey();
  final GlobalKey _aiImgOptionKey = GlobalKey();
  final GlobalKey _aiOcrOptionKey = GlobalKey();

  // Centered 1-second boundary HUD
  String? _centerHudMessage;
  Timer? _centerHudTimer;

  @override
  void initState() {
    super.initState();
    final docs = _documents;
    _currentIndex = docs.isEmpty
        ? 0
        : widget.initialIndex.clamp(0, docs.length - 1);
    widget.controller.addListener(_onControllerChanged);
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onControllerChanged);
    _liveTextChannel?.setMethodCallHandler(null);
    _centerHudTimer?.cancel();
    super.dispose();
  }

  List<InvoiceDocument> get _documents =>
      widget.controller.activeBatch?.documents ?? const [];

  InvoiceDocument? get _currentDoc {
    final docs = _documents;
    if (docs.isEmpty) return null;
    final idx = _currentIndex.clamp(0, docs.length - 1);
    return docs[idx];
  }

  void _onControllerChanged() {
    if (!mounted) return;
    final docs = _documents;
    if (docs.isEmpty) {
      Navigator.of(context).pop();
      return;
    }
    if (_currentIndex >= docs.length) {
      _currentIndex = docs.length - 1;
    }
    setState(() {});
  }

  void _resetAllTransforms() {
    _imgScale = 1.0;
    _imgPan = Offset.zero;
    _imgRotationRad = 0.0;
    _overlayVisible = true;
    _overlayOffset = Offset.zero;
    _topLayer = _ReviewLayer.overlay;
    _fanMenuOpen = false;
    _aiSubMenuOpen = false;
    _hoveredMenuAction = null;
    _ocrSelectMode = false;
    _selectedOcrText = '';
    _selectionAreaEpoch++;
    _liveTextChannel?.setMethodCallHandler(null);
    _liveTextChannel = null;
  }

  void _resetImageFit() {
    if (_ocrSelectMode && _liveTextChannel != null) {
      unawaited(_liveTextChannel!.invokeMethod<void>('resetFit'));
      return;
    }
    setState(() {
      _imgScale = 1.0;
      _imgPan = Offset.zero;
      _imgRotationRad = 0.0;
    });
  }

  void _rotateImage90() {
    if (_ocrSelectMode && _liveTextChannel != null) {
      unawaited(_liveTextChannel!.invokeMethod<void>('rotate90'));
      return;
    }
    setState(() {
      _imgRotationRad = (_imgRotationRad + math.pi / 2) % (math.pi * 2);
    });
  }

  void _closeFixMenus() {
    if (!_fanMenuOpen && !_aiSubMenuOpen && _hoveredMenuAction == null) return;
    setState(() {
      _fanMenuOpen = false;
      _aiSubMenuOpen = false;
      _hoveredMenuAction = null;
    });
  }

  void _showCenterHud(String message) {
    _centerHudTimer?.cancel();
    setState(() => _centerHudMessage = message);
    _centerHudTimer = Timer(const Duration(seconds: 1), () {
      if (mounted) {
        setState(() => _centerHudMessage = null);
      }
    });
  }

  void _stepReview(int delta) {
    final docs = _documents;
    if (docs.isEmpty) return;
    final next = _currentIndex + delta;
    if (next < 0) {
      _showCenterHud('已是第一筆資料');
      return;
    }
    if (next >= docs.length) {
      _showCenterHud('沒有下一筆資料');
      return;
    }
    setState(() {
      _currentIndex = next;
      _resetAllTransforms();
    });
  }

  void _toggleOverlayVisibility() {
    setState(() {
      if (_overlayVisible && _topLayer == _ReviewLayer.image) {
        // Overlay was covered behind the photo: bring it back to top first!
        _topLayer = _ReviewLayer.overlay;
        return;
      }
      _overlayVisible = !_overlayVisible;
      if (_overlayVisible) {
        _overlayOffset = Offset.zero;
        _topLayer = _ReviewLayer.overlay;
      }
    });
  }

  void _toggleOcrSelectMode() {
    final doc = _currentDoc;
    if (doc == null) return;
    final useNativeLiveText = defaultTargetPlatform == TargetPlatform.iOS;
    if (!_ocrSelectMode && !useNativeLiveText && _selectableOcrBlocks(doc).isEmpty) {
      _showCenterHud('此發票無可選取的 OCR 文字');
      return;
    }
    if (!_ocrSelectMode && useNativeLiveText && !doc.hasLocalImage) {
      _showCenterHud('此發票無本機圖片可供 OCR 選字');
      return;
    }
    _closeFixMenus();
    setState(() {
      _ocrSelectMode = !_ocrSelectMode;
      _selectedOcrText = '';
      _selectionAreaEpoch++;
      if (!_ocrSelectMode) {
        _liveTextChannel?.setMethodCallHandler(null);
        _liveTextChannel = null;
      }
    });
  }

  void _onLiveTextPlatformViewCreated(int viewId) {
    _liveTextChannel?.setMethodCallHandler(null);
    final channel = MethodChannel('com.invox.livetext/methods/$viewId');
    channel.setMethodCallHandler(_handleLiveTextChannelCall);
    _liveTextChannel = channel;
  }

  Future<void> _handleLiveTextChannelCall(MethodCall call) async {
    if (!mounted) return;
    switch (call.method) {
      case 'onSelectionChanged':
        final args = call.arguments as Map<Object?, Object?>?;
        final text = (args?['selectedText'] as String?)?.trim() ?? '';
        if (text != _selectedOcrText) {
          setState(() => _selectedOcrText = text);
        }
      case 'onSelectedTextTapped':
        final args = call.arguments as Map<Object?, Object?>?;
        final text = (args?['selectedText'] as String?)?.trim() ?? '';
        if (text.isNotEmpty) {
          setState(() => _selectedOcrText = text);
          unawaited(_showCenteredFieldAssignDialog(text));
        }
    }
  }

  Future<void> _showCenteredFieldAssignDialog(String selectedText) async {
    if (_assignDialogOpen || !mounted) return;
    final trimmed = selectedText.trim();
    if (trimmed.isEmpty) return;

    final enabledFields = widget.controller.fieldSchema.fields
        .where((f) => f.enabled)
        .toList(growable: false);
    if (enabledFields.isEmpty) return;

    _assignDialogOpen = true;
    try {
      final chosen = await showDialog<FieldDefinition>(
        context: context,
        barrierDismissible: true,
        builder: (ctx) => Dialog(
          key: const Key('review-ocr-assign-dialog'),
          backgroundColor: const Color(0xFF0F172A),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(18),
            side: const BorderSide(color: Color(0xFF38BDF8), width: 1.2),
          ),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 320, maxHeight: 440),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 14),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    '指派選取文字至欄位',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                      color: Colors.white,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFF1E293B),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      trimmed,
                      textAlign: TextAlign.center,
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF38BDF8),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Flexible(
                    child: SingleChildScrollView(
                      child: Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        alignment: WrapAlignment.center,
                        children: [
                          for (final field in enabledFields)
                            FilledButton(
                              key: Key('review-assign-field-${field.key}'),
                              onPressed: () => Navigator.of(ctx).pop(field),
                              style: FilledButton.styleFrom(
                                backgroundColor: const Color(0xFF1E293B),
                                foregroundColor: Colors.white,
                                side: const BorderSide(
                                  color: Color(0xFF475569),
                                ),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 14,
                                  vertical: 10,
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(10),
                                ),
                              ),
                              child: Text(
                                field.label,
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                ),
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
      );

      if (chosen != null && mounted) {
        await _assignSelectedTextToField(chosen, overrideText: trimmed);
      }
    } finally {
      _assignDialogOpen = false;
    }
  }

  List<OcrOverlayBox> _selectableOcrBlocks(InvoiceDocument doc) {
    if (doc.rawOcrBlocks.isNotEmpty) return doc.rawOcrBlocks;
    return doc.ocrOverlays;
  }

  List<OcrOverlayBox> _visibleMatchedOcrOverlays(InvoiceDocument doc) {
    final enabledKeys = widget.controller.fieldSchema.fields
        .where((f) => f.enabled)
        .map((f) => f.key)
        .toSet();
    return doc.ocrOverlays
        .where(
          (b) =>
              b.fieldKey != null &&
              enabledKeys.contains(b.fieldKey) &&
              b.text.trim().isNotEmpty,
        )
        .toList(growable: false);
  }

  Future<void> _assignSelectedTextToField(
    FieldDefinition field, {
    String? overrideText,
  }) async {
    final doc = _currentDoc;
    final text = (overrideText ?? _selectedOcrText).trim();
    if (doc == null || text.isEmpty) return;
    await widget.controller.assignFieldValue(
      doc.id,
      fieldKey: field.key,
      value: text,
    );
    if (!mounted) return;
    unawaited(_liveTextChannel?.invokeMethod<void>('clearSelection'));
    setState(() {
      _selectedOcrText = '';
      _selectionAreaEpoch++;
    });
    _showCenterHud('已指派至「${field.label}」');
  }

  Future<void> _toggleApprove() async {
    final doc = _currentDoc;
    if (doc == null) return;
    _closeFixMenus();
    await widget.controller.setDocumentVerified(doc.id, !doc.verified);
  }

  Future<void> _executeMenuAction(String action) async {
    final doc = _currentDoc;
    if (doc == null) return;

    if (action == 'ai') {
      setState(() {
        _fanMenuOpen = true;
        _aiSubMenuOpen = !_aiSubMenuOpen;
        _hoveredMenuAction = null;
      });
      return;
    }

    _closeFixMenus();

    if (action == 'ai-ocr') {
      _showCenterHud('已送出 AI 修正（OCR 文字）');
      unawaited(
        widget.controller.requestAsyncAiFix(doc.id, mode: AiFixMode.ocrText),
      );
      return;
    }

    if (action == 'ai-img') {
      _showCenterHud('已送出 AI 修正（圖片辨識）');
      unawaited(
        widget.controller.requestAsyncAiFix(doc.id, mode: AiFixMode.fullImage),
      );
      return;
    }

    if (action == 'manual') {
      final edited = await showInvoiceEditSheet(
        context,
        title: '修正辨識資料',
        document: doc,
        schema: widget.controller.fieldSchema,
        existingDocuments: _documents,
        isExistingDocument: true,
        defaultPickerDate: widget.defaultPickerDate,
      );
      if (edited == null || !mounted) return;
      await widget.controller.saveInvoiceDocument(
        edited.copyWith(recognitionSource: 'manual'),
      );
    }
  }

  String? _hitTestMenuAction(Offset globalPos) {
    bool hitsKey(GlobalKey key) {
      final ctx = key.currentContext;
      if (ctx == null) return false;
      final box = ctx.findRenderObject() as RenderBox?;
      if (box == null || !box.hasSize) return false;
      final topLeft = box.localToGlobal(Offset.zero);
      final rect = Rect.fromLTWH(
        topLeft.dx - 10,
        topLeft.dy - 10,
        box.size.width + 20,
        box.size.height + 20,
      );
      return rect.contains(globalPos);
    }

    if (_aiSubMenuOpen) {
      if (hitsKey(_aiImgOptionKey)) return 'ai-img';
      if (hitsKey(_aiOcrOptionKey)) return 'ai-ocr';
    }
    if (_fanMenuOpen) {
      if (hitsKey(_aiOptionKey)) return 'ai';
      if (hitsKey(_manualOptionKey)) return 'manual';
    }
    return null;
  }

  void _onFixPointerDown(PointerDownEvent event) {
    _holdingFixButton = true;
    _draggedDuringFixHold = false;
    _fanWasOpenOnDown = _fanMenuOpen;
    _fixPressOrigin = event.position;
    if (!_fanMenuOpen) {
      setState(() => _fanMenuOpen = true);
    }
  }

  void _onFixPointerMove(PointerMoveEvent event) {
    if (!_holdingFixButton) return;
    if ((event.position - _fixPressOrigin).distance > 12) {
      _draggedDuringFixHold = true;
    }
    final hit = _hitTestMenuAction(event.position);
    if (hit == 'ai' && !_aiSubMenuOpen) {
      setState(() {
        _aiSubMenuOpen = true;
        _hoveredMenuAction = hit;
      });
      return;
    }
    if (hit != _hoveredMenuAction) {
      setState(() => _hoveredMenuAction = hit);
    }
  }

  void _onFixPointerUp(PointerUpEvent event) {
    if (!_holdingFixButton) return;
    _holdingFixButton = false;
    if (_draggedDuringFixHold) {
      final chosen = _hoveredMenuAction;
      if (chosen == 'ai') {
        setState(() {
          _aiSubMenuOpen = true;
          _hoveredMenuAction = null;
        });
      } else if (chosen != null) {
        unawaited(_executeMenuAction(chosen));
      } else {
        _closeFixMenus();
      }
    } else if (_fanWasOpenOnDown) {
      _closeFixMenus();
    }
  }

  Widget _buildImageContent(InvoiceDocument doc) {
    final bytes = doc.imageBytes;
    if (bytes != null && bytes.isNotEmpty) {
      return Image.memory(
        bytes,
        fit: BoxFit.contain,
        gaplessPlayback: true,
        errorBuilder: (_, _, _) => _buildFallbackPaperCard(doc),
      );
    }
    final path = doc.imagePath;
    if (path != null && path.isNotEmpty) {
      final file = File(path);
      if (file.existsSync()) {
        return Image.file(
          file,
          fit: BoxFit.contain,
          gaplessPlayback: true,
          errorBuilder: (_, _, _) => _buildFallbackPaperCard(doc),
        );
      }
    }
    return _buildFallbackPaperCard(doc);
  }

  Widget _buildFallbackPaperCard(InvoiceDocument doc) {
    return Container(
      width: 240,
      height: 340,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(8),
        boxShadow: const [
          BoxShadow(
            color: Color(0x55000000),
            blurRadius: 18,
            offset: Offset(0, 8),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            doc.sellerName.isEmpty ? '發票影像預覽' : doc.sellerName,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: Color(0xFF0F172A),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            doc.invoiceNo.isEmpty ? '（未辨識號碼）' : doc.invoiceNo,
            style: const TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w800,
              color: Color(0xFF0F172A),
            ),
          ),
          const SizedBox(height: 4),
          Text(
            doc.date,
            style: const TextStyle(fontSize: 11, color: Color(0xFF64748B)),
          ),
          const Spacer(),
          Text(
            '總計 \$${doc.total.isEmpty ? '—' : doc.total}',
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w700,
              color: Color(0xFF0F172A),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildNativeLiveTextLayer(InvoiceDocument doc) {
    final creationParams = <String, Object?>{
      if (doc.imageBytes != null && doc.imageBytes!.isNotEmpty)
        'bytes': doc.imageBytes,
      if (doc.imagePath != null && doc.imagePath!.isNotEmpty)
        'path': doc.imagePath,
    };

    return Positioned.fill(
      child: UiKitView(
        key: ValueKey('review-native-livetext-${doc.id}'),
        viewType: 'com.invox.livetext/view',
        creationParams: creationParams,
        creationParamsCodec: const StandardMessageCodec(),
        onPlatformViewCreated: _onLiveTextPlatformViewCreated,
      ),
    );
  }

  Widget _buildImageLayer(InvoiceDocument doc) {
    // On real iOS devices in OCR Select Mode, render native VisionKit Live Text
    // directly on the raw zoomable/pannable UIImage (no overlaid pre-OCR boxes).
    if (_ocrSelectMode && defaultTargetPlatform == TargetPlatform.iOS) {
      return _buildNativeLiveTextLayer(doc);
    }

    final transformedPhoto = Center(
      child: Transform(
        alignment: Alignment.center,
        transform: Matrix4.identity()
          ..translateByDouble(_imgPan.dx, _imgPan.dy, 0, 1)
          ..scaleByDouble(_imgScale, _imgScale, 1, 1)
          ..rotateZ(_imgRotationRad),
        child: AspectRatio(
          aspectRatio: doc.imageAspectRatio.clamp(0.35, 1.8),
          child: Stack(
            fit: StackFit.expand,
            children: [
              _buildImageContent(doc),
              if (_ocrSelectMode) _buildNonIosOcrSelectionFallback(doc),
            ],
          ),
        ),
      ),
    );

    return Positioned.fill(
      child: GestureDetector(
        key: const Key('review-image-gesture-layer'),
        behavior: HitTestBehavior.translucent,
        onTap: () {
          _closeFixMenus();
          if (!_ocrSelectMode && _topLayer != _ReviewLayer.image) {
            setState(() => _topLayer = _ReviewLayer.image);
          }
        },
        onScaleStart: (details) {
          _closeFixMenus();
          if (!_ocrSelectMode && _topLayer != _ReviewLayer.image) {
            setState(() => _topLayer = _ReviewLayer.image);
          }
          _scaleStart = _imgScale;
          _rotationStart = _imgRotationRad;
          _panStart = _imgPan;
          _focalStart = details.focalPoint;
        },
        onScaleUpdate: (details) {
          setState(() {
            if (details.pointerCount >= 2) {
              _imgScale = (_scaleStart * details.scale).clamp(0.8, 4.0);
              _imgRotationRad = _rotationStart + details.rotation;
            }
            final delta = details.focalPoint - _focalStart;
            _imgPan = _panStart + delta;
          });
        },
        child: transformedPhoto,
      ),
    );
  }

  /// Non-iOS / test fallback: keeps the raw photo clean and opens the single
  /// centered field-assignment dialog when selected text is tapped.
  Widget _buildNonIosOcrSelectionFallback(InvoiceDocument doc) {
    final blocks = _selectableOcrBlocks(doc);
    return LayoutBuilder(
      builder: (context, constraints) {
        return SelectionArea(
          key: ValueKey('review-ocr-selection-area-$_selectionAreaEpoch'),
          onSelectionChanged: (SelectedContent? content) {
            final next = content?.plainText.trim() ?? '';
            if (next != _selectedOcrText) {
              setState(() => _selectedOcrText = next);
            }
          },
          // Suppress duplicate floating toolbar — only use the single centered menu!
          contextMenuBuilder: (_, _) => const SizedBox.shrink(),
          child: Stack(
            key: const Key('review-ocr-selectable-layer'),
            children: [
              for (var i = 0; i < blocks.length; i++)
                Positioned(
                  left: (blocks[i].left * constraints.maxWidth).clamp(
                    0.0,
                    math.max(0.0, constraints.maxWidth - 28),
                  ),
                  top: (blocks[i].top * constraints.maxHeight).clamp(
                    0.0,
                    math.max(0.0, constraints.maxHeight - 20),
                  ),
                  child: GestureDetector(
                    key: Key('review-ocr-select-block-$i'),
                    behavior: HitTestBehavior.translucent,
                    onTap: () {
                      final text = _selectedOcrText.isNotEmpty
                          ? _selectedOcrText
                          : blocks[i].text.trim();
                      if (text.isNotEmpty) {
                        unawaited(_showCenteredFieldAssignDialog(text));
                      }
                    },
                    child: Text(
                      blocks[i].text,
                      style: const TextStyle(
                        fontSize: 11,
                        color: Colors.transparent,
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

  Widget _buildInitialOcrFixedLayer(
    InvoiceDocument doc,
    List<OcrOverlayBox> matchedBoxes,
  ) {
    return Positioned.fill(
      child: Center(
        child: AspectRatio(
          aspectRatio: doc.imageAspectRatio.clamp(0.35, 1.8),
          child: LayoutBuilder(
            builder: (context, constraints) {
              return Stack(
                key: const Key('review-ocr-fixed-layer'),
                children: [
                  for (var i = 0; i < matchedBoxes.length; i++)
                    Positioned(
                      left: (matchedBoxes[i].left * constraints.maxWidth).clamp(
                        0.0,
                        math.max(0.0, constraints.maxWidth - 24),
                      ),
                      top: (matchedBoxes[i].top * constraints.maxHeight).clamp(
                        0.0,
                        math.max(0.0, constraints.maxHeight - 18),
                      ),
                      child: GestureDetector(
                        key: Key('review-ocr-badge-${matchedBoxes[i].fieldKey ?? i}'),
                        behavior: HitTestBehavior.opaque,
                        onTap: () {
                          _closeFixMenus();
                          if (_topLayer != _ReviewLayer.overlay) {
                            setState(() => _topLayer = _ReviewLayer.overlay);
                          }
                        },
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: _emeraldSolid,
                            borderRadius: BorderRadius.circular(5),
                            border: Border.all(
                              color: const Color(0xFF6EE7B7),
                              width: 0.9,
                            ),
                            boxShadow: const [
                              BoxShadow(
                                color: Color(0x44000000),
                                blurRadius: 6,
                                offset: Offset(0, 2),
                              ),
                            ],
                          ),
                          child: Text(
                            matchedBoxes[i].fieldLabel != null &&
                                    matchedBoxes[i].fieldLabel!.isNotEmpty
                                ? '${matchedBoxes[i].fieldLabel} ${matchedBoxes[i].text}'
                                : matchedBoxes[i].text,
                            style: const TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w700,
                              color: Colors.white,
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
      ),
    );
  }

  Widget _buildDraggableInfoCardLayer(InvoiceDocument doc, bool aiFixing) {
    final sourceLabel = aiFixing
        ? 'AI 修正中…'
        : switch (doc.recognitionSource) {
            'qr' => 'QR Code',
            'ai' => 'AI 修正結果',
            'manual' => '已手動修正',
            _ => 'OCR 辨識',
          };

    final cardColor = aiFixing ? _violetSolid : _emeraldSolid;
    final borderColor = aiFixing
        ? const Color(0xFFC4B5FD)
        : const Color(0xFF34D399);

    return Positioned(
      left: 16 + _overlayOffset.dx,
      right: 16 - _overlayOffset.dx,
      top: 16 + _overlayOffset.dy,
      child: GestureDetector(
        key: const Key('review-draggable-card'),
        onTap: () {
          _closeFixMenus();
          if (_topLayer != _ReviewLayer.overlay) {
            setState(() => _topLayer = _ReviewLayer.overlay);
          }
        },
        onPanStart: (_) {
          _closeFixMenus();
          if (_topLayer != _ReviewLayer.overlay) {
            setState(() => _topLayer = _ReviewLayer.overlay);
          }
        },
        onPanUpdate: (details) {
          setState(() {
            _overlayOffset = Offset(
              (_overlayOffset.dx + details.delta.dx).clamp(-120.0, 120.0),
              (_overlayOffset.dy + details.delta.dy).clamp(-12.0, 380.0),
            );
          });
        },
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: cardColor,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: borderColor, width: 1.2),
            boxShadow: const [
              BoxShadow(
                color: Color(0x55000000),
                blurRadius: 16,
                offset: Offset(0, 6),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(
                  color: const Color(0x33000000),
                  borderRadius: BorderRadius.circular(4),
                ),
                child: Text(
                  sourceLabel,
                  style: const TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                    color: Colors.white,
                  ),
                ),
              ),
              const SizedBox(height: 6),
              Text(
                doc.sellerName.isEmpty ? '（未辨識賣方）' : doc.sellerName,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: Colors.white,
                ),
              ),
              const SizedBox(height: 4),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      '號碼：${doc.invoiceNo.isEmpty ? '—' : doc.invoiceNo}',
                      style: const TextStyle(
                        fontSize: 11,
                        color: Colors.white,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                  Expanded(
                    child: Text(
                      '日期：${doc.date.isEmpty ? '—' : doc.date}',
                      style: const TextStyle(
                        fontSize: 11,
                        color: Colors.white,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 2),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      '統編：${doc.sellerTaxId.isEmpty ? '—' : doc.sellerTaxId}',
                      style: const TextStyle(
                        fontSize: 11,
                        color: Colors.white,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                  Expanded(
                    child: Text(
                      '品項：${doc.itemSummary.isEmpty ? '—' : doc.itemSummary}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 11,
                        color: Colors.white,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Container(
                padding: const EdgeInsets.only(top: 6),
                decoration: const BoxDecoration(
                  border: Border(top: BorderSide(color: Color(0x40FFFFFF))),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      '未稅 ${doc.subtotal.isEmpty ? '—' : doc.subtotal} / 稅 ${doc.tax.isEmpty ? '—' : doc.tax}',
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: Colors.white,
                      ),
                    ),
                    Text(
                      '總計 \$${doc.total.isEmpty ? '—' : doc.total}',
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: Colors.white,
                      ),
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

  Widget _buildFloatingActionRow(InvoiceDocument doc, bool aiFixing) {
    return Positioned(
      left: 0,
      right: 0,
      bottom: 24,
      child: SafeArea(
        top: false,
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            // Left: Round 【修正】 button + 2-option fan (AI / 手動) + vertical AI sub-menu
            SizedBox(
              width: 140,
              height: 220,
              child: Stack(
                clipBehavior: Clip.none,
                alignment: Alignment.bottomCenter,
                children: [
                  if (_fanMenuOpen) ...[
                    // Vertical stack directly above AI: 圖片辨識 (top) + OCR 文字 (bottom)
                    if (_aiSubMenuOpen)
                      Positioned(
                        left: -8,
                        bottom: 126,
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            _AiSubPill(
                              key: _aiImgOptionKey,
                              buttonKey: const Key('review-ai-img'),
                              icon: Icons.image_outlined,
                              label: '圖片辨識',
                              highlighted: _hoveredMenuAction == 'ai-img',
                              onTap: () => _executeMenuAction('ai-img'),
                            ),
                            const SizedBox(height: 8),
                            _AiSubPill(
                              key: _aiOcrOptionKey,
                              buttonKey: const Key('review-ai-ocr'),
                              icon: Icons.subject_rounded,
                              label: 'OCR 文字',
                              highlighted: _hoveredMenuAction == 'ai-ocr',
                              onTap: () => _executeMenuAction('ai-ocr'),
                            ),
                          ],
                        ),
                      ),
                    // Fan Option 1 (Left above Fix): AI
                    Positioned(
                      left: 10,
                      bottom: 68,
                      child: _FanCircleOption(
                        key: _aiOptionKey,
                        buttonKey: const Key('review-fan-ai'),
                        icon: Icons.auto_awesome,
                        label: 'AI',
                        activeColor: _violetSolid,
                        borderColor: const Color(0xFFA78BFA),
                        highlighted:
                            _hoveredMenuAction == 'ai' || _aiSubMenuOpen,
                        onTap: () => _executeMenuAction('ai'),
                      ),
                    ),
                    // Fan Option 2 (Right above Fix): 手動
                    Positioned(
                      right: 10,
                      bottom: 68,
                      child: _FanCircleOption(
                        key: _manualOptionKey,
                        buttonKey: const Key('review-fan-manual'),
                        icon: Icons.edit_outlined,
                        label: '手動',
                        activeColor: _emeraldBright,
                        borderColor: const Color(0xFF94A3B8),
                        highlighted: _hoveredMenuAction == 'manual',
                        onTap: () => _executeMenuAction('manual'),
                      ),
                    ),
                  ],
                  // Round 【修正】 button (64x64)
                  Listener(
                    onPointerDown: _onFixPointerDown,
                    onPointerMove: _onFixPointerMove,
                    onPointerUp: _onFixPointerUp,
                    child: Container(
                      key: const Key('review-fix-btn'),
                      width: 64,
                      height: 64,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: aiFixing
                            ? _violetSolid
                            : (_fanMenuOpen
                                  ? Colors.white
                                  : const Color(0xD90F172A)),
                        border: Border.all(
                          color: aiFixing
                              ? const Color(0xFFC4B5FD)
                              : (_fanMenuOpen
                                    ? Colors.white
                                    : const Color(0xB394A3B8)),
                          width: 2,
                        ),
                        boxShadow: const [
                          BoxShadow(
                            color: Color(0x66000000),
                            blurRadius: 14,
                            offset: Offset(0, 6),
                          ),
                        ],
                      ),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(
                            Icons.edit_outlined,
                            size: 20,
                            color: _fanMenuOpen && !aiFixing
                                ? const Color(0xFF0F172A)
                                : Colors.white,
                          ),
                          const SizedBox(height: 2),
                          Text(
                            aiFixing ? 'AI中' : '修正',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: _fanMenuOpen && !aiFixing
                                  ? const Color(0xFF0F172A)
                                  : Colors.white,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 28),
            // Right: Round Toggle 【核可 / 未核可】 button (64x64, same size as Fix)
            SizedBox(
              width: 140,
              height: 64,
              child: Center(
                child: GestureDetector(
                  key: const Key('review-approve-btn'),
                  onTap: _toggleApprove,
                  child: Container(
                    width: 64,
                    height: 64,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: doc.verified
                          ? _emeraldBright
                          : const Color(0xBF1E293B),
                      border: Border.all(
                        color: doc.verified
                            ? const Color(0xFFA7F3D0)
                            : const Color(0xFF94A3B8),
                        width: 2,
                      ),
                      boxShadow: [
                        BoxShadow(
                          color: doc.verified
                              ? const Color(0x8010B981)
                              : const Color(0x55000000),
                          blurRadius: 16,
                          offset: const Offset(0, 6),
                        ),
                      ],
                    ),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        if (doc.verified) ...[
                          const Icon(
                            Icons.check_rounded,
                            size: 20,
                            color: Colors.white,
                          ),
                          const SizedBox(height: 1),
                        ],
                        Text(
                          doc.verified ? '核可' : '未核可',
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: doc.verified
                                ? Colors.white
                                : const Color(0xFFE2E8F0),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final docs = _documents;
    final doc = _currentDoc;
    if (doc == null) {
      return const Scaffold(backgroundColor: _backdropColor);
    }

    final aiFixing = widget.controller.isAiFixing(doc.id);
    final matchedOcrBoxes = _visibleMatchedOcrOverlays(doc);
    final isInitialOcrOverlay = doc.recognitionSource == 'ocr' && !aiFixing;

    final imageLayer = _buildImageLayer(doc);
    final overlayLayer = (!_ocrSelectMode && _overlayVisible)
        ? (isInitialOcrOverlay
              ? (matchedOcrBoxes.isNotEmpty
                    ? _buildInitialOcrFixedLayer(doc, matchedOcrBoxes)
                    : null)
              : _buildDraggableInfoCardLayer(doc, aiFixing))
        : null;

    return PopScope(
      canPop: false,
      child: Scaffold(
        backgroundColor: _backdropColor,
        body: Column(
          children: [
            // Top Bar: 【✕ 退出】 | 【1 / N】 | 【Eye Toggle】
            SafeArea(
              bottom: false,
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                decoration: const BoxDecoration(
                  color: _backdropColor,
                  border: Border(
                    bottom: BorderSide(color: Color(0xFF1E293B)),
                  ),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    TextButton.icon(
                      key: const Key('review-exit-btn'),
                      onPressed: () => Navigator.of(context).pop(),
                      style: TextButton.styleFrom(
                        backgroundColor: const Color(0xFF1E293B),
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 6,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                      icon: const Icon(Icons.close, size: 15),
                      label: const Text(
                        '退出',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    Text(
                      '${_currentIndex + 1} / ${docs.length}',
                      key: const Key('review-index-label'),
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFFCBD5E1),
                      ),
                    ),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        TextButton.icon(
                          key: const Key('review-ocr-select-btn'),
                          onPressed: _toggleOcrSelectMode,
                          style: TextButton.styleFrom(
                            backgroundColor: _ocrSelectMode
                                ? const Color(0xFF2563EB)
                                : const Color(0xFF1E293B),
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 6,
                            ),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10),
                            ),
                          ),
                          icon: const Icon(
                            Icons.document_scanner_outlined,
                            size: 15,
                          ),
                          label: Text(
                            _ocrSelectMode ? 'OCR 選字中' : 'OCR 選字',
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        IconButton(
                          key: const Key('review-eye-toggle-btn'),
                          tooltip: _overlayVisible ? '隱藏辨識疊層' : '顯示辨識疊層',
                          onPressed: _toggleOverlayVisibility,
                          style: IconButton.styleFrom(
                            backgroundColor:
                                (_overlayVisible &&
                                    _topLayer == _ReviewLayer.overlay)
                                ? _emeraldBright
                                : const Color(0xFF1E293B),
                            foregroundColor:
                                (_overlayVisible &&
                                    _topLayer == _ReviewLayer.overlay)
                                ? Colors.white
                                : const Color(0xFFCBD5E1),
                          ),
                          icon: Icon(
                            _overlayVisible
                                ? Icons.visibility_outlined
                                : Icons.visibility_off_outlined,
                            size: 18,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),

            // Full-Height Interactive Stage
            Expanded(
              child: Container(
                color: _stageColor,
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    // Dynamic z-index: last tapped/dragged layer renders on top!
                    if (_topLayer == _ReviewLayer.overlay) ...[
                      imageLayer,
                      ?overlayLayer,
                    ] else ...[
                      ?overlayLayer,
                      imageLayer,
                    ],

                    // Top-Right: Fit-to-Screen & Rotate 90° Icon Buttons
                    Positioned(
                      right: 10,
                      top: 12,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          _StageCircleIconButton(
                            key: const Key('review-fit-btn'),
                            tooltip: '畫面歸位（Fit）',
                            icon: Icons.fit_screen_outlined,
                            size: 36,
                            onPressed: _resetImageFit,
                          ),
                          const SizedBox(height: 8),
                          _StageCircleIconButton(
                            key: const Key('review-rotate-btn'),
                            tooltip: '旋轉圖片 90°',
                            icon: Icons.rotate_right_rounded,
                            size: 36,
                            onPressed: _rotateImage90,
                          ),
                        ],
                      ),
                    ),

                    // Right-Center: Larger, Spaced Prev / Next Buttons
                    Positioned(
                      right: 10,
                      top: 0,
                      bottom: 0,
                      child: Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            _StageCircleIconButton(
                              key: const Key('review-prev-btn'),
                              tooltip: '上一筆',
                              icon: Icons.keyboard_arrow_up_rounded,
                              size: 40,
                              iconSize: 22,
                              onPressed: () => _stepReview(-1),
                            ),
                            const SizedBox(height: 16),
                            _StageCircleIconButton(
                              key: const Key('review-next-btn'),
                              tooltip: '下一筆',
                              icon: Icons.keyboard_arrow_down_rounded,
                              size: 40,
                              iconSize: 22,
                              onPressed: () => _stepReview(1),
                            ),
                          ],
                        ),
                      ),
                    ),

                    // Floating Symmetrical Bottom Row: 【修正】 & 【核可 / 未核可】
                    _buildFloatingActionRow(doc, aiFixing),

                    // Centered 1-Second Boundary HUD
                    if (_centerHudMessage != null)
                      Positioned.fill(
                        child: IgnorePointer(
                          child: Center(
                            child: Container(
                              key: const Key('review-center-hud'),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 20,
                                vertical: 12,
                              ),
                              decoration: BoxDecoration(
                                color: const Color(0xCC000000),
                                borderRadius: BorderRadius.circular(16),
                                boxShadow: const [
                                  BoxShadow(
                                    color: Color(0x66000000),
                                    blurRadius: 16,
                                  ),
                                ],
                              ),
                              child: Text(
                                _centerHudMessage!,
                                style: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: Colors.white,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _StageCircleIconButton extends StatelessWidget {
  const _StageCircleIconButton({
    super.key,
    required this.tooltip,
    required this.icon,
    required this.onPressed,
    this.size = 36,
    this.iconSize = 18,
  });

  final String tooltip;
  final IconData icon;
  final VoidCallback onPressed;
  final double size;
  final double iconSize;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: Material(
        color: const Color(0x99000000),
        shape: CircleBorder(
          side: BorderSide(color: Colors.white.withValues(alpha: 0.2)),
        ),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onPressed,
          child: SizedBox(
            width: size,
            height: size,
            child: Icon(icon, size: iconSize, color: Colors.white),
          ),
        ),
      ),
    );
  }
}

class _FanCircleOption extends StatelessWidget {
  const _FanCircleOption({
    super.key,
    required this.buttonKey,
    required this.icon,
    required this.label,
    required this.activeColor,
    required this.borderColor,
    required this.highlighted,
    required this.onTap,
  });

  final Key buttonKey;
  final IconData icon;
  final String label;
  final Color activeColor;
  final Color borderColor;
  final bool highlighted;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      key: buttonKey,
      onTap: onTap,
      child: AnimatedScale(
        scale: highlighted ? 1.15 : 1.0,
        duration: const Duration(milliseconds: 100),
        child: Container(
          width: 48,
          height: 48,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: highlighted ? activeColor : const Color(0xF00F172A),
            border: Border.all(
              color: highlighted ? Colors.white : borderColor,
              width: 1.5,
            ),
            boxShadow: const [
              BoxShadow(
                color: Color(0x66000000),
                blurRadius: 10,
                offset: Offset(0, 4),
              ),
            ],
          ),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 16, color: Colors.white),
              const SizedBox(height: 1),
              Text(
                label,
                style: const TextStyle(
                  fontSize: 9,
                  fontWeight: FontWeight.w700,
                  color: Colors.white,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AiSubPill extends StatelessWidget {
  const _AiSubPill({
    super.key,
    required this.buttonKey,
    required this.icon,
    required this.label,
    required this.highlighted,
    required this.onTap,
  });

  final Key buttonKey;
  final IconData icon;
  final String label;
  final bool highlighted;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      key: buttonKey,
      onTap: onTap,
      child: AnimatedScale(
        scale: highlighted ? 1.08 : 1.0,
        duration: const Duration(milliseconds: 100),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: highlighted
                ? const Color(0xFF7C3AED)
                : const Color(0xF00F172A),
            borderRadius: BorderRadius.circular(999),
            border: Border.all(
              color: highlighted ? Colors.white : const Color(0xFFC4B5FD),
              width: 1.2,
            ),
            boxShadow: const [
              BoxShadow(
                color: Color(0x66000000),
                blurRadius: 12,
                offset: Offset(0, 4),
              ),
            ],
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 14, color: Colors.white),
              const SizedBox(width: 6),
              Text(
                label,
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  color: Colors.white,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
