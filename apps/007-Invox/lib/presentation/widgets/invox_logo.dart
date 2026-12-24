import 'package:material_ui/material_ui.dart';

/// Vector brand widgets implementing the approved 007-Invox logo design
/// (`docs/design/LOGO.md`: Aperture Viewfinder 'o' · Invox · Obsidian Dark).
class InvoxAppIconBadge extends StatelessWidget {
  const InvoxAppIconBadge({super.key, this.size = 72});

  final double size;

  @override
  Widget build(BuildContext context) {
    final radius = size * 0.225;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(radius),
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xFF1E293B), Color(0xFF0F172A)],
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x330F172A),
            blurRadius: 16,
            offset: Offset(0, 6),
          ),
        ],
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Positioned.fill(
            child: DecoratedBox(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(radius),
                gradient: const LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.center,
                  colors: [Color(0x24FFFFFF), Color(0x00FFFFFF)],
                ),
              ),
            ),
          ),
          Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Padding(
                padding: EdgeInsets.symmetric(horizontal: size * 0.10),
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: InvoxWordmark(
                    fontSize: size * 0.265,
                    darkBackground: true,
                  ),
                ),
              ),
              SizedBox(height: size * 0.08),
              Container(
                width: size * 0.40,
                height: (size * 0.030).clamp(2.2, 4.2),
                decoration: BoxDecoration(
                  color: const Color(0xD934D399),
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Horizontal `Invox` wordmark with the Aperture Viewfinder `o` motif.
class InvoxWordmark extends StatelessWidget {
  const InvoxWordmark({
    super.key,
    this.fontSize = 32,
    this.darkBackground = false,
  });

  final double fontSize;
  final bool darkBackground;

  @override
  Widget build(BuildContext context) {
    final fg = darkBackground ? Colors.white : const Color(0xFF0F172A);
    final accent = darkBackground
        ? const Color(0xFF34D399)
        : const Color(0xFF10B981);
    final oSize = fontSize * 0.62;
    final style = TextStyle(
      color: fg,
      fontSize: fontSize,
      fontWeight: FontWeight.w800,
      letterSpacing: -fontSize * 0.02,
      height: 1.0,
    );

    return Row(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Text('Inv', style: style),
        SizedBox(width: fontSize * 0.05),
        Padding(
          padding: EdgeInsets.only(top: fontSize * 0.14),
          child: SizedBox(
            width: oSize,
            height: oSize,
            child: CustomPaint(
              painter: _ApertureOPainter(strokeColor: fg, dotColor: accent),
            ),
          ),
        ),
        SizedBox(width: fontSize * 0.05),
        Text('x', style: style),
      ],
    );
  }
}

class _ApertureOPainter extends CustomPainter {
  const _ApertureOPainter({
    required this.strokeColor,
    required this.dotColor,
  });

  final Color strokeColor;
  final Color dotColor;

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.shortestSide;
    final strokeW = (s * 0.19).clamp(1.6, 8.5);
    final arm = s * 0.34;
    final r = s * 0.14;

    final paint = Paint()
      ..color = strokeColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeW
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    // Top-left corner
    canvas.drawPath(
      Path()
        ..moveTo(0, arm)
        ..lineTo(0, r)
        ..quadraticBezierTo(0, 0, r, 0)
        ..lineTo(arm, 0),
      paint,
    );
    // Top-right corner
    canvas.drawPath(
      Path()
        ..moveTo(s - arm, 0)
        ..lineTo(s - r, 0)
        ..quadraticBezierTo(s, 0, s, r)
        ..lineTo(s, arm),
      paint,
    );
    // Bottom-left corner
    canvas.drawPath(
      Path()
        ..moveTo(0, s - arm)
        ..lineTo(0, s - r)
        ..quadraticBezierTo(0, s, r, s)
        ..lineTo(arm, s),
      paint,
    );
    // Bottom-right corner
    canvas.drawPath(
      Path()
        ..moveTo(s - arm, s)
        ..lineTo(s - r, s)
        ..quadraticBezierTo(s, s, s, s - r)
        ..lineTo(s, s - arm),
      paint,
    );

    // Emerald center focus dot
    canvas.drawCircle(
      Offset(s / 2, s / 2),
      s * 0.17,
      Paint()..color = dotColor,
    );
  }

  @override
  bool shouldRepaint(covariant _ApertureOPainter oldDelegate) =>
      oldDelegate.strokeColor != strokeColor ||
      oldDelegate.dotColor != dotColor;
}
