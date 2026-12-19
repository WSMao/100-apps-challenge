import 'date_normalizer.dart';
import 'encoding_utils.dart';
import 'recognition_models.dart';

/// Parser for Taiwan Ministry of Finance (財政部) e-invoice dual QR codes.
///
/// Decodes the Left QR core 77-character header (invoice number, ROC date,
/// random code, hex sales/total amounts, buyer/seller tax IDs) and concatenates
/// optional Right QR (`**...`) line-item continuations.
class TaiwanQrParser {
  const TaiwanQrParser();

  static const int _minLeftHeaderLength = 77;
  static final RegExp _invoiceNoPattern = RegExp(r'^[A-Z]{2}\d{8}$');
  static final RegExp _randomCodePattern = RegExp(r'^\d{4}$');
  static final RegExp _hex8Pattern = RegExp(r'^[0-9a-fA-F]{8}$');
  static final RegExp _taxIdPattern = RegExp(r'^\d{8}$');

  /// Parses one or more QR payloads (strings and/or raw byte sequences).
  ///
  /// Returns `null` when no valid Taiwan e-invoice Left QR is present, never
  /// throwing on malformed, truncated, or non-Taiwan QR codes.
  RecognizedInvoice? parse({
    List<String> qrPayloads = const [],
    List<List<int>> qrRawBytes = const [],
  }) {
    final decodedPayloads = <String>[
      ...qrPayloads.where((p) => p.isNotEmpty),
      ...qrRawBytes
          .where((b) => b.isNotEmpty)
          .map(QrEncodingUtils.decodeBytesSafely),
    ];

    if (decodedPayloads.isEmpty) {
      return null;
    }

    String? leftPayload;
    final rightPayloads = <String>[];

    for (final raw in decodedPayloads) {
      final trimmed = raw.trim();
      if (trimmed.startsWith('**')) {
        rightPayloads.add(trimmed.substring(2));
      } else if (leftPayload == null && _looksLikeLeftHeader(trimmed)) {
        leftPayload = trimmed;
      }
    }

    if (leftPayload == null) {
      return null;
    }

    final rawInvoiceNo = leftPayload.substring(0, 10).toUpperCase();
    final rocDate = leftPayload.substring(10, 17);
    final randomCode = leftPayload.substring(17, 21);
    final salesHex = leftPayload.substring(21, 29);
    final totalHex = leftPayload.substring(29, 37);
    final rawBuyerTaxId = leftPayload.substring(37, 45);
    final rawSellerTaxId = leftPayload.substring(45, 53);

    if (!_invoiceNoPattern.hasMatch(rawInvoiceNo) ||
        !_randomCodePattern.hasMatch(randomCode) ||
        !_hex8Pattern.hasMatch(salesHex) ||
        !_hex8Pattern.hasMatch(totalHex) ||
        !_taxIdPattern.hasMatch(rawBuyerTaxId) ||
        !_taxIdPattern.hasMatch(rawSellerTaxId)) {
      return null;
    }

    final normalizedDate = DateNormalizer.normalizeRocCompact(rocDate);
    if (normalizedDate == null) {
      return null;
    }

    final salesAmount = int.tryParse(salesHex, radix: 16);
    final totalAmount = int.tryParse(totalHex, radix: 16);
    if (salesAmount == null || totalAmount == null) {
      return null;
    }

    final formattedInvoiceNo =
        '${rawInvoiceNo.substring(0, 2)}-${rawInvoiceNo.substring(2)}';
    final buyerTaxId = rawBuyerTaxId == '00000000' ? null : rawBuyerTaxId;
    final sellerTaxId = rawSellerTaxId == '00000000' ? null : rawSellerTaxId;

    // Taiwan B2C e-invoices set salesAmount to `00000000` (0).
    // Leave preTaxAmount & taxAmount null unless salesAmount > 0.
    int? preTaxAmount;
    int? taxAmount;
    if (salesAmount > 0) {
      preTaxAmount = salesAmount;
      if (totalAmount >= salesAmount) {
        taxAmount = totalAmount - salesAmount;
      }
    }

    final items = _parseItems(
      leftRemainder: leftPayload.length > _minLeftHeaderLength
          ? leftPayload.substring(_minLeftHeaderLength)
          : '',
      rightPayloads: rightPayloads,
    );

    final itemsSummary = items.isEmpty
        ? null
        : items.map((item) => item.name).where((n) => n.isNotEmpty).join('、');

    return RecognizedInvoice(
      invoiceNo: formattedInvoiceNo,
      date: normalizedDate,
      randomCode: randomCode,
      sellerTaxId: sellerTaxId,
      buyerTaxId: buyerTaxId,
      preTaxAmount: preTaxAmount,
      taxAmount: taxAmount,
      totalAmount: totalAmount,
      invoiceType: '電子發票',
      items: items,
      itemsSummary:
          (itemsSummary != null && itemsSummary.isNotEmpty) ? itemsSummary : null,
      source: RecognitionSource.qr,
    );
  }

  bool _looksLikeLeftHeader(String payload) {
    if (payload.length < _minLeftHeaderLength) {
      return false;
    }
    final prefix = payload.substring(0, 10).toUpperCase();
    return _invoiceNoPattern.hasMatch(prefix);
  }

  List<InvoiceLineItem> _parseItems({
    required String leftRemainder,
    required List<String> rightPayloads,
  }) {
    var combined = leftRemainder;
    for (final right in rightPayloads) {
      if (right.isEmpty) {
        continue;
      }
      if (combined.isEmpty) {
        combined = right;
      } else if (combined.endsWith(':') || right.startsWith(':')) {
        combined = '$combined$right';
      } else {
        combined = '$combined:$right';
      }
    }

    if (combined.isEmpty) {
      return const [];
    }

    var segments = combined.split(':');
    // Drop leading empty segment caused by leading `:` after index 77.
    if (segments.isNotEmpty && segments.first.isEmpty) {
      segments = segments.sublist(1);
    }

    // Standard Left QR metadata header before items:
    // `**********:<qrItemCount>:<totalItemCount>:<encoding>`
    var encodingFlag = 1; // Default UTF-8
    var startIndex = 0;

    if (segments.length >= 4 && segments[0].contains('*')) {
      encodingFlag = int.tryParse(segments[3].trim()) ?? 1;
      startIndex = 4;
    }

    final itemSegments = segments.sublist(startIndex);
    final items = <InvoiceLineItem>[];

    for (var i = 0; i + 2 < itemSegments.length; i += 3) {
      final rawName = itemSegments[i].trim();
      final rawQty = itemSegments[i + 1].trim();
      final rawPrice = itemSegments[i + 2].trim();

      if (rawName.isEmpty) {
        continue;
      }

      final name = encodingFlag == 2
          ? QrEncodingUtils.decodeBase64ItemName(rawName)
          : rawName;
      final quantity = num.tryParse(rawQty);
      final unitPrice = num.tryParse(rawPrice);

      items.add(
        InvoiceLineItem(
          name: name,
          quantity: quantity,
          unitPrice: unitPrice,
        ),
      );
    }

    return items;
  }
}
