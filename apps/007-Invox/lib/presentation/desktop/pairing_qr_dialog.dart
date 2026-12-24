import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:qr/qr.dart';

import '../../services/lan_sync_service.dart';
import '../theme/invox_theme.dart';

/// Opens the LAN Phone Pairing QR Code dialog.
Future<void> showPairingQrDialog(
  BuildContext context, {
  required LanPairingServer server,
}) {
  return showDialog<void>(
    context: context,
    builder: (_) => PairingQrDialog(server: server),
  );
}

class PairingQrDialog extends StatefulWidget {
  const PairingQrDialog({super.key, required this.server});

  final LanPairingServer server;

  @override
  State<PairingQrDialog> createState() => _PairingQrDialogState();
}

class _PairingQrDialogState extends State<PairingQrDialog> {
  String? _startError;
  bool _wasConnectedOnOpen = false;
  Timer? _autoCloseTimer;

  @override
  void initState() {
    super.initState();
    _wasConnectedOnOpen = widget.server.isClientConnected;
    widget.server.addListener(_onServerChanged);
    _ensureServerRunning();
  }

  @override
  void dispose() {
    _autoCloseTimer?.cancel();
    widget.server.removeListener(_onServerChanged);
    super.dispose();
  }

  void _onServerChanged() {
    if (!mounted) return;
    final connected = widget.server.isClientConnected;
    if (connected && !_wasConnectedOnOpen && _autoCloseTimer == null) {
      _autoCloseTimer = Timer(const Duration(milliseconds: 400), () {
        if (mounted) {
          Navigator.of(context).pop();
        }
      });
    } else if (!connected) {
      _wasConnectedOnOpen = false;
      _autoCloseTimer?.cancel();
      _autoCloseTimer = null;
    }
  }

  Future<void> _ensureServerRunning() async {
    if (widget.server.isRunning) {
      unawaited(widget.server.refreshHostIp());
      return;
    }
    try {
      await widget.server.start();
      if (mounted) setState(() => _startError = null);
    } catch (e) {
      if (mounted) {
        setState(() => _startError = '無法啟動區網配對服務：$e');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.server,
      builder: (context, _) {
        final info = widget.server.pairingInfo;
        final connected = widget.server.isClientConnected;
        final qrPayload = info?.toQrPayloadJson();

        return Dialog(
          key: const Key('desktop-pairing-dialog'),
          backgroundColor: InvoxTheme.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 400),
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        '手機配對',
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: InvoxTheme.inkPrimary,
                        ),
                      ),
                      IconButton(
                        key: const Key('pairing-dialog-close-btn'),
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
                  const SizedBox(height: 12),
                  if (connected) ...[
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 12,
                      ),
                      decoration: BoxDecoration(
                        color: InvoxTheme.emeraldSurface,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: InvoxTheme.emeraldBorder),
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
                              '${widget.server.connectedClientName} 已連線',
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                color: InvoxTheme.emerald,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    FilledButton(
                      key: const Key('pairing-disconnect-btn'),
                      onPressed: () async {
                        await widget.server.disconnectClient();
                      },
                      style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFFDC2626),
                        foregroundColor: InvoxTheme.surface,
                        padding: const EdgeInsets.symmetric(vertical: 11),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                      child: const Text(
                        '中斷目前手機連線',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ] else ...[
                    const Text(
                      '請在 iPhone「作業」頁掃描下方配對碼',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 12,
                        color: InvoxTheme.inkSecondary,
                      ),
                    ),
                    const SizedBox(height: 16),
                    if (_startError != null)
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF2F2),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFFFECACA)),
                        ),
                        child: Text(
                          _startError!,
                          style: const TextStyle(
                            fontSize: 12,
                            color: Color(0xFFDC2626),
                          ),
                        ),
                      )
                    else if (qrPayload != null)
                      Center(
                        child: Container(
                          key: const Key('pairing-qr-code-box'),
                          width: 196,
                          height: 196,
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: InvoxTheme.surface,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: InvoxTheme.inkPrimary,
                              width: 2,
                            ),
                          ),
                          child: CustomPaint(
                            painter: _QrCodePainter(data: qrPayload),
                          ),
                        ),
                      )
                    else
                      const SizedBox(
                        height: 196,
                        child: Center(
                          child: CircularProgressIndicator(strokeWidth: 2),
                        ),
                      ),
                    const SizedBox(height: 16),
                    OutlinedButton.icon(
                      key: const Key('pairing-regenerate-token-btn'),
                      onPressed: info == null
                          ? null
                          : () => widget.server.regenerateToken(),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: InvoxTheme.inkPrimary,
                        side: const BorderSide(color: InvoxTheme.border),
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                      icon: const Icon(Icons.refresh, size: 15),
                      label: const Text(
                        '重新產生配對碼',
                        style: TextStyle(fontSize: 12),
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

class _QrCodePainter extends CustomPainter {
  _QrCodePainter({required this.data});

  final String data;

  @override
  void paint(Canvas canvas, Size size) {
    final qrCode = QrCode.fromData(
      data: data,
      errorCorrectLevel: QrErrorCorrectLevel.M,
    );
    final qrImage = QrImage(qrCode);
    final count = qrImage.moduleCount;
    if (count <= 0) return;

    final moduleSize = size.shortestSide / count;
    final offsetX = (size.width - moduleSize * count) / 2;
    final offsetY = (size.height - moduleSize * count) / 2;

    final darkPaint = Paint()..color = InvoxTheme.inkPrimary;
    for (var y = 0; y < count; y++) {
      for (var x = 0; x < count; x++) {
        if (qrImage.isDark(y, x)) {
          canvas.drawRect(
            Rect.fromLTWH(
              offsetX + x * moduleSize,
              offsetY + y * moduleSize,
              moduleSize + 0.2,
              moduleSize + 0.2,
            ),
            darkPaint,
          );
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _QrCodePainter oldDelegate) =>
      oldDelegate.data != data;
}
