import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/services/pdf_merger_service.dart';

/// Minimal valid 1x1 solid PNG image bytes for real PDF image embedding tests.
final Uint8List _samplePngBytes = Uint8List.fromList([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, // PNG signature
  0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, // IHDR chunk
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, // 1x1
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xDE, // 8-bit RGB + CRC
  0x00, 0x00, 0x00, 0x0C, 0x49, 0x44, 0x41, 0x54, // IDAT chunk
  0x08, 0xD7, 0x63, 0xF8, 0xCF, 0xC0, 0x00, 0x00,
  0x03, 0x01, 0x01, 0x00, 0x18, 0xDD, 0x8D, 0xB0,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, // IEND chunk
  0xAE, 0x42, 0x60, 0x82,
]);

/// Extracts raw decompressed PDF page content streams in order.
List<String> _extractPdfStreams(Uint8List pdfBytes) {
  final raw = latin1.decode(pdfBytes);
  final streams = <String>[];
  int searchStart = 0;
  while (true) {
    final streamIdx = raw.indexOf('stream\n', searchStart);
    if (streamIdx == -1) break;
    final dataStart = streamIdx + 'stream\n'.length;
    final endIdx = raw.indexOf('\nendstream', dataStart);
    if (endIdx == -1) break;
    searchStart = endIdx + '\nendstream'.length;

    final slice = pdfBytes.sublist(dataStart, endIdx);
    try {
      final inflated = zlib.decode(slice);
      streams.add(latin1.decode(inflated, allowInvalid: true));
    } catch (_) {
      // Non-zlib stream (e.g. raw image data) — skip
    }
  }
  return streams;
}

/// Extracts visible text rendered via PDF `[(...)]TJ` operators from
/// FlateDecode-decompressed page content streams.
String _extractPdfTextContent(Uint8List pdfBytes) {
  final tokens = <String>[];
  final tjPattern = RegExp(r'\[\(([^)]*)\)\]TJ');
  for (final text in _extractPdfStreams(pdfBytes)) {
    for (final m in tjPattern.allMatches(text)) {
      tokens.add(m.group(1)!);
    }
  }
  return tokens.join(' ');
}

int _countPdfPages(Uint8List pdfBytes) {
  final raw = latin1.decode(pdfBytes);
  // Matches page objects `/Type /Page` but not `/Type /Pages`.
  return RegExp(r'/Type\s*/Page(?![sA-Za-z])').allMatches(raw).length;
}

void main() {
  group('PdfMergerService (real A4 PDF generation)', () {
    final batch = Batch(
      id: 'batch-1',
      name: '2026-12-19 報帳',
      createdAt: DateTime(2026, 12, 19),
      documents: [
        InvoiceDocument(
          id: 'doc-1',
          invoiceNo: 'AB-12345678',
          date: '2026-12-19',
          sellerName: '統一超商',
          sellerTaxId: '22555003',
          total: '165',
          imageBytes: _samplePngBytes,
        ),
        InvoiceDocument(
          id: 'doc-2',
          invoiceNo: 'CD-87654321',
          date: '2026-12-18',
          sellerName: '台灣高鐵',
          sellerTaxId: '16446274',
          total: '1490',
          imageBytes: _samplePngBytes,
        ),
      ],
    );

    test(
      'generates valid A4 portrait multi-page PDF with 1 page per invoice and header summary when enabled',
      () async {
        final service = PdfMergerService();
        final bytes = await service.generateBatchPdf(
          batch: batch,
          includeHeaderSummary: true,
        );

        final header = latin1.decode(bytes.sublist(0, 5));
        final tail = latin1.decode(bytes.sublist(bytes.length - 16));
        expect(header, '%PDF-');
        expect(tail, contains('%%EOF'));

        // Exact page count = 2 invoices
        expect(_countPdfPages(bytes), 2);

        // A4 portrait MediaBox (~595.28 x 841.89 pt)
        final raw = latin1.decode(bytes);
        expect(
          raw,
          matches(RegExp(r'/MediaBox\s*\[\s*0\s+0\s+595\.2\d*\s+841\.8\d*\s*\]')),
        );

        // Header summary line appears in decompressed PDF page streams
        final content = _extractPdfTextContent(bytes);
        expect(content, contains('date: 2026-12-19'));
        expect(content, contains('invoiceNo: AB-12345678'));
        expect(content, contains('sellerTaxId: 22555003'));
        expect(content, contains('total: NT\$ 165'));
        expect(content, contains('invoiceNo: CD-87654321'));
        expect(content, contains('total: NT\$ 1490'));
      },
    );

    test(
      'omits header summary text when includeHeaderSummary is false while preserving page count',
      () async {
        final service = PdfMergerService();
        final bytes = await service.generateBatchPdf(
          batch: batch,
          includeHeaderSummary: false,
        );

        expect(latin1.decode(bytes.sublist(0, 5)), '%PDF-');
        expect(_countPdfPages(bytes), 2);

        final content = _extractPdfTextContent(bytes);
        expect(content, isNot(contains('AB-12345678')));
        expect(content, isNot(contains('CD-87654321')));
      },
    );

    test(
      'generates valid PDF even when a document image was cleared or batch is empty',
      () async {
        final service = PdfMergerService();
        final noImageBatch = Batch(
          id: 'batch-no-img',
          name: '2026-12-19',
          createdAt: DateTime(2026, 12, 19),
          documents: const [
            InvoiceDocument(
              id: 'doc-cleared',
              invoiceNo: 'EF-11223344',
              date: '2026-12-19',
              sellerName: '全聯',
              sellerTaxId: '16740494',
              total: '320',
            ),
          ],
        );

        final clearedBytes = await service.generateBatchPdf(
          batch: noImageBatch,
          includeHeaderSummary: true,
        );
        expect(latin1.decode(clearedBytes.sublist(0, 5)), '%PDF-');
        expect(_countPdfPages(clearedBytes), 1);
        final clearedContent = _extractPdfTextContent(clearedBytes);
        expect(clearedContent, contains('date: 2026-12-19'));
        expect(clearedContent, contains('invoiceNo: EF-11223344'));
        expect(clearedContent, contains('total: NT\$ 320'));

        final emptyBatch = Batch(
          id: 'batch-empty',
          name: '2026-12-19',
          createdAt: DateTime(2026, 12, 19),
        );
        final emptyBytes = await service.generateBatchPdf(
          batch: emptyBatch,
          includeHeaderSummary: false,
        );
        expect(latin1.decode(emptyBytes.sublist(0, 5)), '%PDF-');
        expect(_countPdfPages(emptyBytes), 1);
      },
    );

    test(
      'applies saved rotationQuarterTurns (90°/180°/270° clockwise) to exported PDF pages',
      () async {
        final service = PdfMergerService();
        final rotatedBatch = Batch(
          id: 'batch-rotated',
          name: 'Rotated Batch',
          createdAt: DateTime(2026, 12, 22),
          documents: [
            for (var turns = 0; turns < 4; turns++)
              InvoiceDocument(
                id: 'doc-rot-$turns',
                invoiceNo: 'RT-0000000$turns',
                date: '2026-12-22',
                sellerName: '測試商店',
                total: '100',
                imageBytes: _samplePngBytes,
                rotationQuarterTurns: turns,
              ),
          ],
        );

        final bytes = await service.generateBatchPdf(
          batch: rotatedBatch,
          includeHeaderSummary: false,
        );

        expect(latin1.decode(bytes.sublist(0, 5)), '%PDF-');
        expect(_countPdfPages(bytes), 4);

        final streams = _extractPdfStreams(bytes);
        // Filter to page drawing streams (contain `/x` image Do operator)
        final pageStreams = streams.where((s) => s.contains(' Do')).toList();
        expect(pageStreams.length, 4);

        // 0°: no rotation cm (0 -1 1 0 / -1 0 0 -1 / 0 1 -1 0)
        expect(
          pageStreams[0],
          isNot(matches(RegExp(r'0 -1 1 0|-1 0 0 -1|0 1 -1 0'))),
        );
        // 90° clockwise (-pi/2 in PDF coords): cos=0, sin=-1 -> `0 -1 1 0 ... cm`
        expect(
          pageStreams[1],
          matches(RegExp(r'-?0 -1 1 -?0 [0-9.\-]+ [0-9.\-]+ cm')),
        );
        // 180°: cos=-1, sin=0 -> `-1 0 0 -1 ... cm`
        expect(
          pageStreams[2],
          matches(RegExp(r'-1 -?0 -?0 -1 [0-9.\-]+ [0-9.\-]+ cm')),
        );
        // 270° clockwise (+pi/2 in PDF coords): cos=0, sin=1 -> `0 1 -1 0 ... cm`
        expect(
          pageStreams[3],
          matches(RegExp(r'-?0 1 -1 -?0 [0-9.\-]+ [0-9.\-]+ cm')),
        );
      },
    );
  });
}
