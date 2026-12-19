import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import '../../domain/recognition/recognition.dart';
import '../../services/native_scanner_bridge.dart';
import '../theme/invox_theme.dart';

enum _ScannerDisplayMode { qr, ocr }

/// Fullscreen iOS live camera AR scanner screen (ADR-0005, Issue #350).
///
/// Strictly aligned to `apps/007-Invox/docs/design/invox-wireframe-prototype.html`:
/// - Top bar: `← 返回` + `QR Code` / `OCR` toggle capsule.
/// - Viewfinder: live camera feed with emerald (or red on QR fail) frame,
///   top-right eye icon toggling translucent green overlays in both QR and OCR
///   modes, translucent green QR summary panel, coordinate-aligned OCR text
///   boxes, and red `無法辨識 QR Code` badge when manual QR mode fails.
/// - Bottom bar: minimalist `修正` and `確認` buttons with no extra helper text
///   when recognition succeeds.
class LiveScannerScreen extends StatefulWidget {
  const LiveScannerScreen({
    super.key,
    required this.bridge,
    this.pipeline = const RecognitionPipeline(),
    this.enableFivePercentTaxFallback = false,
    required this.onConfirm,
    required this.onEdit,
    this.onClose,
    this.cameraPreviewBuilder,
  });

  final NativeScannerBridge bridge;
  final RecognitionPipeline pipeline;
  final bool enableFivePercentTaxFallback;
  final FutureOr<void> Function(
    RecognizedInvoice invoice,
    Uint8List? flattenedJpeg,
  ) onConfirm;
  final FutureOr<void> Function(
    RecognizedInvoice invoice,
    Uint8List? flattenedJpeg,
  ) onEdit;
  final VoidCallback? onClose;
  final WidgetBuilder? cameraPreviewBuilder;

  @override
  State<LiveScannerScreen> createState() => _LiveScannerScreenState();
}

class _LiveScannerScreenState extends State<LiveScannerScreen> {
  static const Color _cameraBackdrop = Color(0xFF1E293B);
  static const Color _emeraldActive = Color(0xFF10B981);
  static const Color _emeraldBorder = Color(0xE634D399);
  static const Color _emeraldOverlayBg = Color(0xCC10B981);
  static const Color _emeraldOcrBg = Color(0xBF10B981);
  static const Color _emeraldOverlayStroke = Color(0xFFA7F3D0);
  static const Color _redBorder = Color(0xE6F87171);
  static const Color _redBadgeBg = Color(0xE6DC2626);
  static const Color _redBadgeStroke = Color(0xFFFCA5A5);

  StreamSubscription<ScannerFrame>? _frameSub;
  ScannerFrame? _latestFrame;
  ScannedDocumentCapture? _capturedDocument;
  RecognizedInvoice _recognized = const RecognizedInvoice();
  RecognitionMode? _manualMode;
  _ScannerDisplayMode _displayMode = _ScannerDisplayMode.qr;
  bool _overlayVisible = true;
  bool _isCapturing = false;
  bool _isLaunchingScanner = false;
  int _recognitionEpoch = 0;

  bool get _isQrFailed {
    if (_displayMode != _ScannerDisplayMode.qr) {
      return false;
    }
    if (_manualMode == RecognitionMode.qrOnly) {
      return !_recognized.hasAnyField;
    }
    return false;
  }

  bool get _canConfirm =>
      !_isCapturing &&
      !_isLaunchingScanner &&
      !_isQrFailed &&
      _recognized.hasAnyField;

  @override
  void initState() {
    super.initState();
    if (widget.bridge.usesDocumentScanner) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        unawaited(_launchDocumentScanner(closeOnCancel: true));
      });
    } else {
      _frameSub = widget.bridge.frames().listen(_handleFrame);
      unawaited(widget.bridge.start());
    }
  }

  @override
  void dispose() {
    _frameSub?.cancel();
    if (!widget.bridge.usesDocumentScanner) {
      unawaited(widget.bridge.stop());
    }
    super.dispose();
  }

  Future<void> _launchDocumentScanner({required bool closeOnCancel}) async {
    if (_isLaunchingScanner) return;
    setState(() => _isLaunchingScanner = true);
    try {
      final capture = await widget.bridge.scanDocument();
      if (!mounted) return;
      if (capture == null) {
        if (closeOnCancel && _capturedDocument == null) {
          _handleClose();
        }
        return;
      }
      setState(() {
        _capturedDocument = capture;
        _manualMode = null;
      });
      await _handleFrame(capture.frame);
    } finally {
      if (mounted) {
        setState(() => _isLaunchingScanner = false);
      }
    }
  }

  Future<void> _handleFrame(ScannerFrame frame) async {
    _latestFrame = frame;
    await _runRecognition(frame);
  }

  Future<void> _runRecognition(ScannerFrame frame) async {
    final epoch = ++_recognitionEpoch;
    final effectiveMode = _manualMode ?? RecognitionMode.auto;
    final result = await widget.pipeline.recognize(
      RecognitionInput(
        qrPayloads: frame.qrPayloads,
        qrRawBytes: frame.qrRawBytes,
        ocrBlocks: frame.ocrBlocks,
        mode: effectiveMode,
        enableFivePercentTaxFallback: widget.enableFivePercentTaxFallback,
      ),
    );
    if (!mounted || epoch != _recognitionEpoch) {
      return;
    }

    setState(() {
      _recognized = result;
      if (_manualMode == RecognitionMode.qrOnly) {
        _displayMode = _ScannerDisplayMode.qr;
      } else if (_manualMode == RecognitionMode.ocrOnly) {
        _displayMode = _ScannerDisplayMode.ocr;
      } else if (result.source == RecognitionSource.qr ||
          result.source == RecognitionSource.qrWithOcr) {
        _displayMode = _ScannerDisplayMode.qr;
      } else if (result.source == RecognitionSource.ocr) {
        _displayMode = _ScannerDisplayMode.ocr;
      }
    });
  }

  Future<void> _selectMode(_ScannerDisplayMode mode) async {
    setState(() {
      _displayMode = mode;
      _manualMode = mode == _ScannerDisplayMode.qr
          ? RecognitionMode.qrOnly
          : RecognitionMode.ocrOnly;
    });

    final frame = _latestFrame;
    if (frame != null) {
      await _runRecognition(frame);
    } else if (mode == _ScannerDisplayMode.qr) {
      setState(() {
        _recognized = const RecognizedInvoice(source: RecognitionSource.none);
      });
    }
  }

  void _toggleOverlayVisible() {
    setState(() {
      _overlayVisible = !_overlayVisible;
    });
  }

  void _handleClose() {
    if (widget.onClose != null) {
      widget.onClose!();
      return;
    }
    Navigator.of(context).maybePop();
  }

  Future<void> _handleEdit() async {
    if (_isCapturing) return;
    setState(() => _isCapturing = true);
    try {
      final jpeg =
          _capturedDocument?.jpegBytes ??
          await widget.bridge.captureFlattenedJpeg();
      if (!mounted) return;
      await widget.onEdit(_recognized, jpeg);
    } finally {
      if (mounted) {
        setState(() => _isCapturing = false);
      }
    }
  }

  Future<void> _handleConfirm() async {
    if (!_canConfirm) return;
    setState(() => _isCapturing = true);
    try {
      final jpeg =
          _capturedDocument?.jpegBytes ??
          await widget.bridge.captureFlattenedJpeg();
      if (!mounted) return;
      await widget.onConfirm(_recognized, jpeg);
    } finally {
      if (mounted) {
        setState(() => _isCapturing = false);
      }
    }
  }

  Widget _buildCameraPreview(BuildContext context) {
    if (widget.bridge.usesDocumentScanner) {
      return const ColoredBox(color: _cameraBackdrop);
    }
    if (widget.cameraPreviewBuilder != null) {
      return widget.cameraPreviewBuilder!(context);
    }
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.iOS) {
      return const UiKitView(
        viewType: MethodChannelNativeScannerBridge.previewViewType,
      );
    }
    return const ColoredBox(color: _cameraBackdrop);
  }

  @override
  Widget build(BuildContext context) {
    final isQr = _displayMode == _ScannerDisplayMode.qr;
    final qrFailed = _isQrFailed;

    return Scaffold(
      backgroundColor: _cameraBackdrop,
      body: Stack(
        fit: StackFit.expand,
        children: [
          Positioned.fill(child: _buildCameraPreview(context)),
          SafeArea(
            child: Column(
              children: [
                _buildTopBar(isQr: isQr),
                Expanded(
                  child: Center(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 8,
                      ),
                      child: InteractiveViewer(
                        minScale: 1.0,
                        maxScale: 4.0,
                        child: AspectRatio(
                          aspectRatio: _capturedDocument?.aspectRatio ?? 0.68,
                          child: _buildViewfinder(
                            isQr: isQr,
                            qrFailed: qrFailed,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                _buildBottomBar(qrFailed: qrFailed),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildTopBar({required bool isQr}) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xB3000000), Colors.transparent],
        ),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              InkWell(
                key: const Key('scanner-back-btn'),
                onTap: _handleClose,
                borderRadius: BorderRadius.circular(999),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 6,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0x80000000),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: const Text(
                    '← 返回',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
              ),
              if (widget.bridge.usesDocumentScanner) ...[
                const SizedBox(width: 6),
                InkWell(
                  key: const Key('scanner-retake-btn'),
                  onTap: () => _launchDocumentScanner(closeOnCancel: false),
                  borderRadius: BorderRadius.circular(999),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0x80000000),
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: const Text(
                      '重掃',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
          Container(
            padding: const EdgeInsets.all(2),
            decoration: BoxDecoration(
              color: const Color(0x8C000000),
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: const Color(0x26FFFFFF)),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                _ModeSegmentButton(
                  key: const Key('scanner-mode-qr-btn'),
                  label: 'QR Code',
                  selected: isQr,
                  onTap: () => _selectMode(_ScannerDisplayMode.qr),
                ),
                _ModeSegmentButton(
                  key: const Key('scanner-mode-ocr-btn'),
                  label: 'OCR',
                  selected: !isQr,
                  onTap: () => _selectMode(_ScannerDisplayMode.ocr),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildViewfinder({
    required bool isQr,
    required bool qrFailed,
  }) {
    return Container(
      padding: const EdgeInsets.all(6),
      decoration: BoxDecoration(
        color: const Color(0x0DFFFFFF),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: qrFailed ? _redBorder : _emeraldBorder,
          width: 2,
        ),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: Stack(
          key: const Key('scanner-invoice-viewport'),
          fit: StackFit.expand,
          children: [
            if (_capturedDocument != null &&
                _capturedDocument!.jpegBytes.isNotEmpty)
              Positioned.fill(
                child: Image.memory(
                  _capturedDocument!.jpegBytes,
                  key: const Key('scanner-captured-image'),
                  fit: BoxFit.fill,
                  gaplessPlayback: true,
                ),
              ),
            // Coordinate-aligned OCR overlay boxes
            if (!isQr && _overlayVisible && _recognized.hasAnyField)
              _buildOcrCoordinateOverlays(),

            // QR mode translucent green summary panel
            if (isQr && !qrFailed && _overlayVisible && _recognized.hasAnyField)
              Positioned(
                left: 12,
                right: 12,
                top: 48,
                child: _buildQrSummaryPanel(),
              ),

            // QR failure center red badge
            if (qrFailed)
              Positioned.fill(
                child: ColoredBox(
                  color: const Color(0x40000000),
                  child: Center(
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: _redBadgeBg,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: _redBadgeStroke),
                      ),
                      child: const Text(
                        '無法辨識 QR Code',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                ),
              ),

            // Top-right eye icon toggle button on invoice
            Positioned(
              top: 10,
              right: 10,
              child: Tooltip(
                message: '隱藏/顯示辨識結果',
                child: InkWell(
                  key: const Key('scanner-eye-toggle-btn'),
                  onTap: _toggleOverlayVisible,
                  borderRadius: BorderRadius.circular(999),
                  child: Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: const Color(0xBF0F172A),
                      shape: BoxShape.circle,
                      border: Border.all(color: const Color(0x40FFFFFF)),
                    ),
                    child: Icon(
                      _overlayVisible
                          ? Icons.visibility_outlined
                          : Icons.visibility_off_outlined,
                      size: 16,
                      color: _overlayVisible
                          ? Colors.white
                          : const Color(0xFFCBD5E1),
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

  Widget _buildQrSummaryPanel() {
    final dateAndTax = <String>[
      if (_recognized.date != null && _recognized.date!.isNotEmpty)
        _recognized.date!,
      if (_recognized.sellerTaxId != null &&
          _recognized.sellerTaxId!.isNotEmpty)
        '統編 ${_recognized.sellerTaxId!}',
    ].join(' · ');

    final sellerAndTotal = <String>[
      if (_recognized.sellerName != null && _recognized.sellerName!.isNotEmpty)
        _recognized.sellerName!,
      if (_recognized.totalAmount != null) 'NT\$ ${_recognized.totalAmount}',
    ].join(' · ');

    return Container(
      key: const Key('scanner-qr-overlay'),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: _emeraldOverlayBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: _emeraldOverlayStroke),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          const Text(
            'QR Code 辨識結果',
            style: TextStyle(
              color: Color(0xFFD1FAE5),
              fontSize: 10,
              fontWeight: FontWeight.w600,
              letterSpacing: 0.4,
            ),
          ),
          if (_recognized.invoiceNo != null &&
              _recognized.invoiceNo!.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              _recognized.invoiceNo!,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 13,
                fontWeight: FontWeight.w700,
                fontFamily: 'monospace',
              ),
            ),
          ],
          if (dateAndTax.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(
              dateAndTax,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 11,
              ),
            ),
          ],
          if (sellerAndTotal.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(
              sellerAndTotal,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildOcrCoordinateOverlays() {
    return LayoutBuilder(
      key: const Key('scanner-ocr-overlay'),
      builder: (context, constraints) {
        final width = constraints.maxWidth;
        final height = constraints.maxHeight;
        final children = <Widget>[];

        for (final entry in _recognized.fieldBoxes.entries) {
          final label = _formattedFieldValue(entry.key);
          if (label == null || label.isEmpty) {
            continue;
          }
          final box = entry.value;
          final left = (box.left * width).clamp(0.0, width);
          final top = (box.top * height).clamp(0.0, height);
          final availWidth = (width - left).clamp(0.0, width);
          final availHeight = (height - top).clamp(0.0, height);
          final minWidth = availWidth < 24.0 ? availWidth : 24.0;
          final minHeight = availHeight < 18.0 ? availHeight : 18.0;
          final boxWidth = (box.width * width).clamp(minWidth, availWidth);
          final boxHeight = (box.height * height).clamp(minHeight, availHeight);

          children.add(
            Positioned(
              key: Key('ocr-overlay-${entry.key.name}'),
              left: left,
              top: top,
              width: boxWidth,
              height: boxHeight,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                decoration: BoxDecoration(
                  color: _emeraldOcrBg,
                  borderRadius: BorderRadius.circular(4),
                  border: Border.all(color: _emeraldOverlayStroke),
                ),
                alignment: Alignment.centerLeft,
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: Text(
                    label,
                    maxLines: 1,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
            ),
          );
        }

        return Stack(children: children);
      },
    );
  }

  String? _formattedFieldValue(InvoiceFieldKey key) {
    return switch (key) {
      InvoiceFieldKey.invoiceNo => _recognized.invoiceNo,
      InvoiceFieldKey.date => _recognized.date,
      InvoiceFieldKey.randomCode => _recognized.randomCode,
      InvoiceFieldKey.sellerTaxId => _recognized.sellerTaxId != null
          ? '賣方 ${_recognized.sellerTaxId}'
          : null,
      InvoiceFieldKey.buyerTaxId => _recognized.buyerTaxId != null
          ? '買方 ${_recognized.buyerTaxId}'
          : null,
      InvoiceFieldKey.sellerName => _recognized.sellerName,
      InvoiceFieldKey.preTaxAmount => _recognized.preTaxAmount != null
          ? 'NT\$ ${_recognized.preTaxAmount}'
          : null,
      InvoiceFieldKey.taxAmount => _recognized.taxAmount != null
          ? 'NT\$ ${_recognized.taxAmount}'
          : null,
      InvoiceFieldKey.totalAmount => _recognized.totalAmount != null
          ? 'NT\$ ${_recognized.totalAmount}'
          : null,
      InvoiceFieldKey.invoiceType => _recognized.invoiceType,
      InvoiceFieldKey.itemsSummary => _recognized.itemsSummary,
    };
  }

  Widget _buildBottomBar({required bool qrFailed}) {
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 14),
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.bottomCenter,
          end: Alignment.topCenter,
          colors: [
            Color(0xD9000000),
            Color(0xA6000000),
            Colors.transparent,
          ],
        ),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (qrFailed) ...[
            const Text(
              '此發票無 QR Code，請切換至【OCR】或點擊【修正】手填',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: Color(0xFFFCA5A5),
                fontSize: 11,
                fontWeight: FontWeight.w500,
              ),
            ),
            const SizedBox(height: 8),
          ],
          Row(
            children: [
              Expanded(
                child: FilledButton(
                  key: const Key('scanner-edit-btn'),
                  onPressed: _isCapturing ? null : _handleEdit,
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xF2FFFFFF),
                    foregroundColor: InvoxTheme.inkPrimary,
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  child: const Text(
                    '修正',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: FilledButton(
                  key: const Key('scanner-confirm-btn'),
                  onPressed: _canConfirm ? _handleConfirm : null,
                  style: FilledButton.styleFrom(
                    backgroundColor: _emeraldActive,
                    foregroundColor: Colors.white,
                    disabledBackgroundColor: const Color(0xFF475569),
                    disabledForegroundColor: const Color(0xFFCBD5E1),
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  child: const Text(
                    '確認',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ModeSegmentButton extends StatelessWidget {
  const _ModeSegmentButton({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(999),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: selected ? const Color(0xFF10B981) : Colors.transparent,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: selected ? Colors.white : const Color(0xFFCBD5E1),
            fontSize: 11,
            fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
          ),
        ),
      ),
    );
  }
}
