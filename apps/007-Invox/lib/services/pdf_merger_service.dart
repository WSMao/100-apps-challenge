import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../domain/field_schema.dart';
import '../domain/models.dart';

/// Generates a real A4 portrait multi-page PDF archive for a [Batch].
///
/// Layout rules:
/// - 1 [InvoiceDocument] per A4 portrait page, centered and aspect-fit.
/// - When [includeHeaderSummary] is `true`, renders each enabled header field
///   on its own line with its field title (`欄位標題：欄位值`) in the configured
///   order at the top of each page.
/// - When [includeHeaderSummary] is `false`, renders only the invoice image.
class PdfMergerService {
  const PdfMergerService({this.headerFont});

  /// Optional embedded CJK/custom font for header text rendering.
  /// When omitted, automatically loads a system Unicode/CJK TTF font (e.g.
  /// macOS `Arial Unicode.ttf`) and falls back to Helvetica if unavailable.
  final pw.Font? headerFont;

  /// Loads the system CJK font on demand for a single PDF export rather than
  /// retaining the ~23 MB TTF + parsed glyph tables statically in RAM forever.
  Future<({pw.Font font, bool supportsUnicode})> _resolveFont() async {
    if (headerFont != null) {
      return (font: headerFont!, supportsUnicode: true);
    }
    final loaded = await _tryLoadSystemUnicodeFont();
    if (loaded != null) {
      return (font: loaded, supportsUnicode: true);
    }
    return (font: pw.Font.helvetica(), supportsUnicode: false);
  }

  static Future<pw.Font?> _tryLoadSystemUnicodeFont() async {
    if (Platform.environment.containsKey('FLUTTER_TEST')) {
      return null;
    }
    final candidates = <String>[
      if (Platform.isMacOS) ...[
        '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
        '/Library/Fonts/Arial Unicode.ttf',
      ],
      if (Platform.isWindows) ...[
        r'C:\Windows\Fonts\kaiu.ttf',
        r'C:\Windows\Fonts\arialuni.ttf',
      ],
      if (Platform.isLinux) ...[
        '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
        '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttf',
      ],
    ];
    for (final path in candidates) {
      try {
        final file = File(path);
        if (!file.existsSync()) continue;
        final bytes = file.readAsBytesSync();
        if (bytes.isEmpty) continue;
        return pw.Font.ttf(ByteData.sublistView(bytes));
      } catch (_) {
        // Try next candidate.
      }
    }
    return null;
  }

  static final Map<String, String> _defaultLabelsByKey = {
    for (final f in FieldSchema.defaults().fields) f.key: f.label,
  };

  /// Returns ordered `(label, value)` header rows for [doc] following
  /// [headerFieldKeys] and resolving field titles from [schema].
  List<({String label, String value})> formatHeaderEntries(
    InvoiceDocument doc, {
    InvoiceDateFormat? dateFormat,
    List<String>? headerFieldKeys,
    FieldSchema? schema,
    bool asciiFallback = false,
  }) {
    final keys = headerFieldKeys ?? AppPreferences.defaultPdfHeaderEnabledKeys;
    if (keys.isEmpty) return const [];

    final labelsByKey = <String, String>{
      ..._defaultLabelsByKey,
      if (schema != null)
        for (final f in schema.fields) f.key: f.label,
    };
    final values = doc.toFieldValueMap(dateFormat: dateFormat);
    final rows = <({String label, String value})>[];
    for (final key in keys) {
      final rawLabel = labelsByKey[key] ?? key;
      final rawVal = (values[key] ?? '').trim();
      final formattedVal = key == StandardFieldKeys.total
          ? (rawVal.isEmpty
                ? '-'
                : (rawVal.startsWith('NT\$') ? rawVal : 'NT\$ $rawVal'))
          : (rawVal.isEmpty ? '-' : rawVal);
      final label = asciiFallback ? _toAsciiSafe(rawLabel) : rawLabel;
      final value = asciiFallback ? _toAsciiSafe(formattedVal) : formattedVal;
      rows.add((label: label.isEmpty ? key : label, value: value));
    }
    return rows;
  }

  /// Formats multi-line labeled header summary text (`欄位標題：欄位值` per line).
  String formatHeaderSummary(
    InvoiceDocument doc, {
    InvoiceDateFormat? dateFormat,
    List<String>? headerFieldKeys,
    FieldSchema? schema,
  }) {
    final entries = formatHeaderEntries(
      doc,
      dateFormat: dateFormat,
      headerFieldKeys: headerFieldKeys,
      schema: schema,
    );
    return entries.map((e) => '${e.label}：${e.value}').join('\n');
  }

  Future<Uint8List> generateBatchPdf({
    required Batch batch,
    required bool includeHeaderSummary,
    InvoiceDateFormat? dateFormat,
    List<String>? headerFieldKeys,
    FieldSchema? schema,
  }) async {
    final pdf = pw.Document(
      title: _toAsciiSafe(batch.name),
      author: 'Invox',
    );
    final resolvedFont = await _resolveFont();
    final font = resolvedFont.font;
    final asciiFallback = !resolvedFont.supportsUnicode;

    if (batch.documents.isEmpty) {
      pdf.addPage(
        pw.Page(
          pageFormat: PdfPageFormat.a4,
          margin: const pw.EdgeInsets.all(24),
          build: (context) => pw.Center(
            child: pw.Text(
              'Invox Batch Archive (0 invoices)',
              style: pw.TextStyle(font: font, fontSize: 12),
            ),
          ),
        ),
      );
      return pdf.save();
    }

    for (final doc in batch.documents) {
      final imageBytes = await _resolveImageBytes(doc);
      final pw.MemoryImage? pdfImage = _tryDecodeImage(imageBytes);
      final headerEntries = includeHeaderSummary
          ? formatHeaderEntries(
              doc,
              dateFormat: dateFormat,
              headerFieldKeys: headerFieldKeys,
              schema: schema,
              asciiFallback: asciiFallback,
            )
          : const <({String label, String value})>[];

      pdf.addPage(
        pw.Page(
          pageFormat: PdfPageFormat.a4,
          margin: const pw.EdgeInsets.all(24),
          build: (context) {
            return pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.stretch,
              children: [
                if (headerEntries.isNotEmpty) ...[
                  pw.Container(
                    padding: const pw.EdgeInsets.fromLTRB(10, 8, 10, 8),
                    decoration: pw.BoxDecoration(
                      color: PdfColors.grey50,
                      borderRadius: pw.BorderRadius.circular(6),
                      border: pw.Border.all(
                        color: PdfColors.grey300,
                        width: 0.75,
                      ),
                    ),
                    child: pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.stretch,
                      children: [
                        for (var i = 0; i < headerEntries.length; i++) ...[
                          if (i > 0) pw.SizedBox(height: 3),
                          pw.Row(
                            crossAxisAlignment: pw.CrossAxisAlignment.start,
                            children: [
                              pw.SizedBox(
                                width: 76,
                                child: pw.Text(
                                  '${headerEntries[i].label}${asciiFallback ? ':' : '：'}',
                                  style: pw.TextStyle(
                                    font: font,
                                    fontSize: 9.5,
                                    color: PdfColors.grey700,
                                  ),
                                ),
                              ),
                              pw.Expanded(
                                child: pw.Text(
                                  headerEntries[i].value,
                                  style: pw.TextStyle(
                                    font: font,
                                    fontSize: 9.5,
                                    color: PdfColors.grey900,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                  pw.SizedBox(height: 12),
                ],
                pw.Expanded(
                  child: pdfImage != null
                      ? _buildOrientedImage(pdfImage, doc.rotationQuarterTurns)
                      : pw.Center(
                          child: pw.Container(
                            width: 320,
                            height: 460,
                            alignment: pw.Alignment.center,
                            decoration: pw.BoxDecoration(
                              border: pw.Border.all(
                                color: PdfColors.grey400,
                                width: 1,
                              ),
                              borderRadius: pw.BorderRadius.circular(6),
                            ),
                            child: pw.Text(
                              'Image cleared from local storage',
                              style: pw.TextStyle(
                                font: font,
                                fontSize: 10,
                                color: PdfColors.grey600,
                              ),
                            ),
                          ),
                        ),
                ),
              ],
            );
          },
        ),
      );
    }

    return pdf.save();
  }

  pw.Widget _buildOrientedImage(pw.MemoryImage pdfImage, int quarterTurns) {
    final turns = ((quarterTurns % 4) + 4) % 4;
    if (turns == 0) {
      return pw.Center(child: pw.Image(pdfImage, fit: pw.BoxFit.contain));
    }
    // PDF coordinates have +Y pointing upward, so clockwise rotation matching
    // Flutter's RotatedBox(quarterTurns: turns) uses a negative angle.
    final angle = turns == 1
        ? -math.pi / 2
        : turns == 2
        ? math.pi
        : math.pi / 2;
    return pw.LayoutBuilder(
      builder: (context, constraints) {
        final maxW = constraints?.maxWidth ?? PdfPageFormat.a4.availableWidth;
        final maxH = constraints?.maxHeight ?? PdfPageFormat.a4.availableHeight;
        final childConstraints = turns.isOdd
            ? pw.BoxConstraints(maxWidth: maxH, maxHeight: maxW)
            : pw.BoxConstraints(maxWidth: maxW, maxHeight: maxH);
        return pw.Center(
          child: pw.Transform.rotateBox(
            angle: angle,
            unconstrained: true,
            child: pw.ConstrainedBox(
              constraints: childConstraints,
              child: pw.Image(pdfImage, fit: pw.BoxFit.contain),
            ),
          ),
        );
      },
    );
  }

  pw.MemoryImage? _tryDecodeImage(Uint8List? bytes) {
    if (bytes == null || bytes.isEmpty) return null;
    try {
      return pw.MemoryImage(bytes);
    } catch (_) {
      return null;
    }
  }

  Future<Uint8List?> _resolveImageBytes(InvoiceDocument doc) async {
    if (doc.imageBytes != null && doc.imageBytes!.isNotEmpty) {
      return doc.imageBytes;
    }
    final path = doc.imagePath;
    if (path == null || path.isEmpty) return null;
    final file = File(path);
    if (!await file.exists()) return null;
    return file.readAsBytes();
  }

  static String _toAsciiSafe(String value) {
    final buffer = StringBuffer();
    for (final rune in value.runes) {
      if (rune >= 0x20 && rune <= 0x7E) {
        buffer.writeCharCode(rune);
      } else {
        buffer.write(' ');
      }
    }
    return buffer.toString().replaceAll(RegExp(r'\s+'), ' ').trim();
  }
}
