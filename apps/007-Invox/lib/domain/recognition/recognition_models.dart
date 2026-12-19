/// Normalized bounding box in image coordinates `[0.0, 1.0]`, top-left origin.
class NormalizedBoundingBox {
  const NormalizedBoundingBox({
    required this.left,
    required this.top,
    required this.width,
    required this.height,
  });

  final double left;
  final double top;
  final double width;
  final double height;

  double get right => left + width;
  double get bottom => top + height;
  double get centerY => top + height / 2;
  double get centerX => left + width / 2;

  @override
  bool operator ==(Object other) {
    return identical(this, other) ||
        (other is NormalizedBoundingBox &&
            other.left == left &&
            other.top == top &&
            other.width == width &&
            other.height == height);
  }

  @override
  int get hashCode => Object.hash(left, top, width, height);

  @override
  String toString() =>
      'NormalizedBoundingBox(left: $left, top: $top, width: $width, height: $height)';
}

/// A single text block emitted by an on-device OCR engine (e.g. Apple Vision).
class OcrTextBlock {
  const OcrTextBlock({
    required this.text,
    required this.boundingBox,
    this.confidence = 1.0,
  });

  final String text;
  final NormalizedBoundingBox boundingBox;
  final double confidence;
}

/// Canonical invoice field keys used for AR overlay coordinate mapping.
enum InvoiceFieldKey {
  invoiceNo,
  date,
  randomCode,
  sellerTaxId,
  buyerTaxId,
  sellerName,
  preTaxAmount,
  taxAmount,
  totalAmount,
  invoiceType,
  itemsSummary,
}

/// A single line item parsed from a Taiwan e-invoice QR payload.
class InvoiceLineItem {
  const InvoiceLineItem({
    required this.name,
    this.quantity,
    this.unitPrice,
  });

  final String name;
  final num? quantity;
  final num? unitPrice;

  @override
  bool operator ==(Object other) {
    return identical(this, other) ||
        (other is InvoiceLineItem &&
            other.name == name &&
            other.quantity == quantity &&
            other.unitPrice == unitPrice);
  }

  @override
  int get hashCode => Object.hash(name, quantity, unitPrice);

  @override
  String toString() =>
      'InvoiceLineItem(name: $name, quantity: $quantity, unitPrice: $unitPrice)';
}

/// Which recognition engine produced the final invoice fields.
enum RecognitionSource {
  qr,
  qrWithOcr,
  ocr,
  external,
  none,
}

/// User-selected or automatic recognition mode (ADR-0005).
enum RecognitionMode {
  auto,
  qrOnly,
  ocrOnly,
}

/// Input payload handed into [RecognitionPipeline] or a [RecognitionProvider].
class RecognitionInput {
  const RecognitionInput({
    this.qrPayloads = const [],
    this.qrRawBytes = const [],
    this.ocrBlocks = const [],
    this.mode = RecognitionMode.auto,
    this.enableFivePercentTaxFallback = false,
  });

  final List<String> qrPayloads;
  final List<List<int>> qrRawBytes;
  final List<OcrTextBlock> ocrBlocks;
  final RecognitionMode mode;
  final bool enableFivePercentTaxFallback;
}

/// Standardized invoice fields extracted by the recognition engine.
class RecognizedInvoice {
  const RecognizedInvoice({
    this.invoiceNo,
    this.date,
    this.randomCode,
    this.sellerTaxId,
    this.buyerTaxId,
    this.sellerName,
    this.preTaxAmount,
    this.taxAmount,
    this.totalAmount,
    this.invoiceType,
    this.items = const [],
    this.itemsSummary,
    this.source = RecognitionSource.none,
    this.fieldBoxes = const {},
    this.isTaxReverseCalculated = false,
    this.warnings = const [],
  });

  final String? invoiceNo;
  final String? date;
  final String? randomCode;
  final String? sellerTaxId;
  final String? buyerTaxId;
  final String? sellerName;
  final int? preTaxAmount;
  final int? taxAmount;
  final int? totalAmount;
  final String? invoiceType;
  final List<InvoiceLineItem> items;
  final String? itemsSummary;
  final RecognitionSource source;
  final Map<InvoiceFieldKey, NormalizedBoundingBox> fieldBoxes;
  final bool isTaxReverseCalculated;
  final List<String> warnings;

  bool get hasAnyField =>
      (invoiceNo != null && invoiceNo!.isNotEmpty) ||
      (date != null && date!.isNotEmpty) ||
      (sellerTaxId != null && sellerTaxId!.isNotEmpty) ||
      (buyerTaxId != null && buyerTaxId!.isNotEmpty) ||
      (sellerName != null && sellerName!.isNotEmpty) ||
      preTaxAmount != null ||
      taxAmount != null ||
      totalAmount != null;

  RecognizedInvoice copyWith({
    String? invoiceNo,
    String? date,
    String? randomCode,
    String? sellerTaxId,
    String? buyerTaxId,
    String? sellerName,
    int? preTaxAmount,
    int? taxAmount,
    int? totalAmount,
    String? invoiceType,
    List<InvoiceLineItem>? items,
    String? itemsSummary,
    RecognitionSource? source,
    Map<InvoiceFieldKey, NormalizedBoundingBox>? fieldBoxes,
    bool? isTaxReverseCalculated,
    List<String>? warnings,
  }) {
    return RecognizedInvoice(
      invoiceNo: invoiceNo ?? this.invoiceNo,
      date: date ?? this.date,
      randomCode: randomCode ?? this.randomCode,
      sellerTaxId: sellerTaxId ?? this.sellerTaxId,
      buyerTaxId: buyerTaxId ?? this.buyerTaxId,
      sellerName: sellerName ?? this.sellerName,
      preTaxAmount: preTaxAmount ?? this.preTaxAmount,
      taxAmount: taxAmount ?? this.taxAmount,
      totalAmount: totalAmount ?? this.totalAmount,
      invoiceType: invoiceType ?? this.invoiceType,
      items: items ?? this.items,
      itemsSummary: itemsSummary ?? this.itemsSummary,
      source: source ?? this.source,
      fieldBoxes: fieldBoxes ?? this.fieldBoxes,
      isTaxReverseCalculated:
          isTaxReverseCalculated ?? this.isTaxReverseCalculated,
      warnings: warnings ?? this.warnings,
    );
  }
}
