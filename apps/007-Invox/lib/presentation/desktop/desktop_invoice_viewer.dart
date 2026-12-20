import 'dart:io';

import 'package:flutter/gestures.dart' show PointerScrollEvent;
import 'package:material_ui/material_ui.dart';

import '../../domain/models.dart';
import '../theme/invox_theme.dart';

/// Center pane of the Desktop Workbench: displays the perspective-corrected
/// invoice photo with zoom, drag pan, 90° rotation, fit reset, and source tag.
class DesktopInvoiceViewer extends StatefulWidget {
  const DesktopInvoiceViewer({super.key, required this.document});

  final InvoiceDocument? document;

  @override
  State<DesktopInvoiceViewer> createState() => _DesktopInvoiceViewerState();
}

class _DesktopInvoiceViewerState extends State<DesktopInvoiceViewer> {
  final TransformationController _transformController =
      TransformationController();

  int _quarterTurns = 0;
  double _zoom = 1.0;

  @override
  void initState() {
    super.initState();
    _transformController.addListener(_syncZoomFromController);
  }

  @override
  void didUpdateWidget(covariant DesktopInvoiceViewer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.document?.id != widget.document?.id) {
      _resetView();
    }
  }

  @override
  void dispose() {
    _transformController.removeListener(_syncZoomFromController);
    _transformController.dispose();
    super.dispose();
  }

  void _syncZoomFromController() {
    final nextZoom = _transformController.value.getMaxScaleOnAxis();
    if ((nextZoom - _zoom).abs() > 0.01 && mounted) {
      setState(() => _zoom = nextZoom);
    }
  }

  void _applyZoomDelta(double delta) {
    final target = (_zoom + delta).clamp(0.5, 3.5);
    _transformController.value = Matrix4.diagonal3Values(target, target, 1.0);
    setState(() => _zoom = target);
  }

  void _rotateBy(int quarterDelta) {
    setState(() {
      _quarterTurns = (_quarterTurns + quarterDelta) % 4;
    });
  }

  void _resetView() {
    _transformController.value = Matrix4.identity();
    setState(() {
      _quarterTurns = 0;
      _zoom = 1.0;
    });
  }

  @override
  Widget build(BuildContext context) {
    final doc = widget.document;

    return Container(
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
                Text(
                  '${(_zoom * 100).round()}%',
                  key: const Key('desktop-zoom-label'),
                  style: const TextStyle(
                    fontSize: 11,
                    fontFamily: 'monospace',
                    color: InvoxTheme.inkSecondary,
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
                : Stack(
                    children: [
                      Listener(
                        onPointerSignal: (event) {
                          if (event is PointerScrollEvent) {
                            final delta = event.scrollDelta.dy < 0 ? 0.12 : -0.12;
                            _applyZoomDelta(delta);
                          }
                        },
                        child: InteractiveViewer(
                          key: const Key('desktop-invoice-interactive-viewer'),
                          transformationController: _transformController,
                          minScale: 0.5,
                          maxScale: 3.5,
                          boundaryMargin: const EdgeInsets.all(80),
                          child: Center(
                            child: Padding(
                              padding: const EdgeInsets.all(20),
                              child: RotatedBox(
                                key: const Key('desktop-invoice-rotated-box'),
                                quarterTurns: _quarterTurns,
                                child: _buildInvoiceVisual(doc),
                              ),
                            ),
                          ),
                        ),
                      ),
                      Positioned(
                        left: 12,
                        bottom: 10,
                        child: IgnorePointer(
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: InvoxTheme.surface.withValues(alpha: 0.92),
                              borderRadius: BorderRadius.circular(6),
                              border: Border.all(color: InvoxTheme.border),
                            ),
                            child: const Text(
                              '滾輪縮放 · 拖曳平移 · 梯形校正原圖',
                              style: TextStyle(
                                fontSize: 11,
                                color: InvoxTheme.inkSecondary,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildInvoiceVisual(InvoiceDocument doc) {
    if (doc.imageBytes != null && doc.imageBytes!.isNotEmpty) {
      return ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: Image.memory(
          doc.imageBytes!,
          fit: BoxFit.contain,
          errorBuilder: (_, _, _) => _InvoicePaperFallback(document: doc),
        ),
      );
    }
    if (doc.imagePath != null && doc.imagePath!.isNotEmpty) {
      final file = File(doc.imagePath!);
      if (file.existsSync()) {
        return ClipRRect(
          borderRadius: BorderRadius.circular(10),
          child: Image.file(
            file,
            fit: BoxFit.contain,
            errorBuilder: (_, _, _) => _InvoicePaperFallback(document: doc),
          ),
        );
      }
    }
    return _InvoicePaperFallback(document: doc);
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
        'AI 修正',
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
  const _InvoicePaperFallback({required this.document});

  final InvoiceDocument document;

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
          _PaperRow(label: '日期', value: document.date),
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
            style: TextStyle(
              fontSize: emphasized ? 13 : 12,
              fontWeight: emphasized ? FontWeight.w700 : FontWeight.w500,
              color: emphasized
                  ? InvoxTheme.inkPrimary
                  : InvoxTheme.inkSecondary,
            ),
          ),
          Text(
            value.isNotEmpty ? value : '—',
            style: TextStyle(
              fontSize: emphasized ? 14 : 12,
              fontFamily: 'monospace',
              fontWeight: emphasized ? FontWeight.w700 : FontWeight.w500,
              color: InvoxTheme.inkPrimary,
            ),
          ),
        ],
      ),
    );
  }
}
