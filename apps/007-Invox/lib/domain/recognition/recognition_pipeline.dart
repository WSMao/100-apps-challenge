import 'ocr_keyword_extractor.dart';
import 'recognition_models.dart';
import 'taiwan_qr_parser.dart';

/// Extensible recognition provider contract (ADR-0002).
///
/// Phase 1 ships with [OnDeviceRecognitionProvider] (dual QR + native OCR).
/// Phase 2 can register desktop OCR or BYOK AI adapters without changing
/// callers.
abstract interface class RecognitionProvider {
  String get id;

  Future<RecognizedInvoice?> recognize(RecognitionInput input);
}

/// Zero-cost on-device Taiwan invoice recognition provider (ADR-0002).
class OnDeviceRecognitionProvider implements RecognitionProvider {
  const OnDeviceRecognitionProvider({
    this.qrParser = const TaiwanQrParser(),
    this.ocrExtractor = const OcrKeywordExtractor(),
  });

  final TaiwanQrParser qrParser;
  final OcrKeywordExtractor ocrExtractor;

  @override
  String get id => 'on-device-taiwan-invoice';

  @override
  Future<RecognizedInvoice?> recognize(RecognitionInput input) async {
    if (input.mode == RecognitionMode.ocrOnly) {
      final ocrResult = ocrExtractor.extract(input.ocrBlocks);
      return ocrResult.hasAnyField ? ocrResult : null;
    }

    final qrResult = qrParser.parse(
      qrPayloads: input.qrPayloads,
      qrRawBytes: input.qrRawBytes,
    );

    if (input.mode == RecognitionMode.qrOnly) {
      return qrResult;
    }

    // RecognitionMode.auto:
    // 1. Prefer dual QR when valid, supplementing sellerName (and box) from OCR.
    if (qrResult != null) {
      if (input.ocrBlocks.isEmpty) {
        return qrResult;
      }
      final ocrResult = ocrExtractor.extract(input.ocrBlocks);
      return _supplementQrWithOcr(qrResult, ocrResult);
    }

    // 2. Fallback to OCR keyword rules when QR is missing or invalid.
    final ocrResult = ocrExtractor.extract(input.ocrBlocks);
    return ocrResult.hasAnyField ? ocrResult : null;
  }

  RecognizedInvoice _supplementQrWithOcr(
    RecognizedInvoice qr,
    RecognizedInvoice ocr,
  ) {
    final supplementedSeller =
        (qr.sellerName == null || qr.sellerName!.isEmpty) &&
            ocr.sellerName != null &&
            ocr.sellerName!.isNotEmpty;

    if (!supplementedSeller) {
      return qr;
    }

    final mergedBoxes = Map<InvoiceFieldKey, NormalizedBoundingBox>.from(
      qr.fieldBoxes,
    );
    final sellerBox = ocr.fieldBoxes[InvoiceFieldKey.sellerName];
    if (sellerBox != null) {
      mergedBoxes[InvoiceFieldKey.sellerName] = sellerBox;
    }

    return qr.copyWith(
      sellerName: ocr.sellerName,
      source: RecognitionSource.qrWithOcr,
      fieldBoxes: Map.unmodifiable(mergedBoxes),
    );
  }
}

/// Unified coordinator for on-device recognition, optional 5% reverse tax
/// calculation, and Phase 2 fallback [RecognitionProvider]s.
class RecognitionPipeline {
  const RecognitionPipeline({
    this.primaryProvider = const OnDeviceRecognitionProvider(),
    this.fallbackProviders = const [],
  });

  final RecognitionProvider primaryProvider;
  final List<RecognitionProvider> fallbackProviders;

  Future<RecognizedInvoice> recognize(RecognitionInput input) async {
    RecognizedInvoice? result = await primaryProvider.recognize(input);

    if ((result == null || !result.hasAnyField) &&
        input.mode == RecognitionMode.auto) {
      for (final provider in fallbackProviders) {
        final candidate = await provider.recognize(input);
        if (candidate != null && candidate.hasAnyField) {
          result = candidate;
          break;
        }
      }
    }

    final resolved = result ?? const RecognizedInvoice(source: RecognitionSource.none);
    return _applyOptionalFivePercentTaxFallback(
      resolved,
      enabled: input.enableFivePercentTaxFallback,
    );
  }

  RecognizedInvoice _applyOptionalFivePercentTaxFallback(
    RecognizedInvoice invoice, {
    required bool enabled,
  }) {
    if (!enabled) {
      return invoice;
    }
    final total = invoice.totalAmount;
    if (total == null || total <= 0) {
      return invoice;
    }
    // Never overwrite explicitly extracted pre-tax and tax values.
    if (invoice.preTaxAmount != null && invoice.taxAmount != null) {
      return invoice;
    }

    final preTax = (total / 1.05).round();
    final tax = total - preTax;
    return invoice.copyWith(
      preTaxAmount: preTax,
      taxAmount: tax,
      isTaxReverseCalculated: true,
    );
  }
}
