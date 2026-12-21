import 'dart:io';
import 'dart:typed_data';

import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../domain/field_schema.dart';
import '../domain/models.dart';

/// Generates a real A4 portrait multi-page PDF archive for a [Batch].
///
/// Layout rules:
/// - 1 [InvoiceDocument] per A4 portrait page, centered and aspect-fit.
/// - When [includeHeaderSummary] is `true`, renders a single-line header summary
///   (`date | invoiceNo | sellerTaxId | total`) at the top of each page.
/// - When [includeHeaderSummary] is `false`, renders only the invoice image.
class PdfMergerService {
  const PdfMergerService({this.headerFont});

  /// Optional embedded CJK/custom font for header text rendering.
  /// When omitted, falls back to PDF standard Helvetica with ASCII-safe text.
  final pw.Font? headerFont;

  /// Formats the single-line header summary for an [InvoiceDocument] following
  /// the enabled [headerFieldKeys] order.
  String formatHeaderSummary(
    InvoiceDocument doc, {
    InvoiceDateFormat? dateFormat,
    List<String>? headerFieldKeys,
  }) {
    final keys = headerFieldKeys ?? AppPreferences.defaultPdfHeaderEnabledKeys;
    if (keys.isEmpty) return '';
    final values = doc.toFieldValueMap(dateFormat: dateFormat);
    final parts = <String>[];
    for (final key in keys) {
      final raw = (values[key] ?? '').trim();
      if (key == StandardFieldKeys.total) {
        parts.add(raw.startsWith('NT\$') ? raw : 'NT\$ $raw');
      } else if (key == StandardFieldKeys.sellerTaxId ||
          key == StandardFieldKeys.buyerTaxId) {
        parts.add(raw.isEmpty ? '-' : raw);
      } else {
        parts.add(raw.isEmpty ? '-' : raw);
      }
    }
    final rawLine = parts.join(' | ');
    return headerFont != null ? rawLine : _toAsciiSafe(rawLine);
  }

  Future<Uint8List> generateBatchPdf({
    required Batch batch,
    required bool includeHeaderSummary,
    InvoiceDateFormat? dateFormat,
    List<String>? headerFieldKeys,
  }) async {
    final pdf = pw.Document(
      title: _toAsciiSafe(batch.name),
      author: 'Invox',
    );
    final font = headerFont ?? pw.Font.helvetica();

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

      pdf.addPage(
        pw.Page(
          pageFormat: PdfPageFormat.a4,
          margin: const pw.EdgeInsets.all(24),
          build: (context) {
            return pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.stretch,
              children: [
                if (includeHeaderSummary &&
                    (headerFieldKeys == null ||
                        headerFieldKeys.isNotEmpty)) ...[
                  pw.Container(
                    padding: const pw.EdgeInsets.only(bottom: 8),
                    decoration: const pw.BoxDecoration(
                      border: pw.Border(
                        bottom: pw.BorderSide(
                          color: PdfColors.grey300,
                          width: 0.75,
                        ),
                      ),
                    ),
                    child: pw.Text(
                      formatHeaderSummary(
                        doc,
                        dateFormat: dateFormat,
                        headerFieldKeys: headerFieldKeys,
                      ),
                      maxLines: 1,
                      style: pw.TextStyle(
                        font: font,
                        fontSize: 10,
                        color: PdfColors.grey800,
                      ),
                    ),
                  ),
                  pw.SizedBox(height: 12),
                ],
                pw.Expanded(
                  child: pw.Center(
                    child: pdfImage != null
                        ? pw.Image(pdfImage, fit: pw.BoxFit.contain)
                        : pw.Container(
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
